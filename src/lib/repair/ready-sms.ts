import mongoose, { Schema } from "mongoose";
import ServiceJob from "@/models/serviceJob";
import { connectToDatabase } from "@/lib/mongodb";
import { sendSMS } from "@/lib/sms";
import { formatKop } from "@/shared/money";
import { RepairError } from "@/lib/repair/service";

interface Attempt {
    _id: string;
    at: Date;
    by: string;
    status: "sending" | "submitted" | "mock" | "failed";
    attempts: number;
}
const schema = new Schema<Attempt>({
    _id: { type: String, required: true },
    at: { type: Date, required: true },
    by: { type: String, required: true },
    status: { type: String, required: true },
    attempts: { type: Number, required: true },
});
const ReadyAttempt = (mongoose.models.ReadySmsAttempt as mongoose.Model<Attempt>) || mongoose.model<Attempt>("ReadySmsAttempt", schema);

export async function readySms(jobId: string, sendBy?: string) {
    if (!mongoose.isObjectIdOrHexString(jobId)) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    await connectToDatabase();
    const job = await ServiceJob.findById(jobId).select("number status readyAt clientPhone cancellation repairWriteup.totalKop quote.totalKop quote.version quote.approvedVersion").lean();
    if (!job || job.cancellation || !["ready", "paid", "closed"].includes(job.status)) {
        throw new RepairError(404, "not_found", "Заявку для повідомлення не знайдено.");
    }
    const key = `${job._id}:${job.readyAt?.getTime() ?? 0}`;
    const payable = job.repairWriteup?.totalKop ?? (job.quote?.version === job.quote?.approvedVersion ? job.quote?.totalKop : undefined);
    const canSend = job.status === "ready" && payable != null;
    if (sendBy) {
        if (!canSend) throw new RepairError(409, "not_ready", "Надсилання доступне лише до розрахунку та після затвердження суми.");
        const at = new Date();
        const previous = await ReadyAttempt.findOneAndUpdate(
            { _id: key, status: "failed" }, { $set: { at, by: sendBy, status: "sending" }, $inc: { attempts: 1 } }, { new: true },
        ).lean();
        if (!previous) {
            try {
                await ReadyAttempt.create({ _id: key, at, by: sendBy, status: "sending", attempts: 1 });
            } catch (error) {
                if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) throw error;
                throw new RepairError(409, "sms_already_attempted", "SMS уже передано або надсилається. Для уточнення зателефонуйте клієнту.");
            }
        }
        let status: Attempt["status"];
        try {
            const result = await sendSMS(job.clientPhone, `Saeco Service: ремонт ${job.number} завершено. До сплати ${formatKop(payable)}. Зверніться до сервісу для видачі апарата.`);
            status = result.provider === "mock" ? "mock" : "submitted";
        } catch {
            status = "failed";
        }
        await ReadyAttempt.updateOne({ _id: key }, { $set: { status } });
    }
    const attempt = await ReadyAttempt.findById(key).lean();
    return { status: attempt?.status ?? "unsent", at: attempt?.at ?? null, attempts: attempt?.attempts ?? 0, canSend };
}
