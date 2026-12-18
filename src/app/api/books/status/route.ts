import { jsonResponse } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { connectToDatabase } from "@/lib/mongodb";
import { normalizePhone } from "@/lib/phone";
import { handleError } from "@/lib/repair/http";
import ServiceJob from "@/models/serviceJob";

export async function GET(request: Request) {
    try {
        const access = await requireAccess(request, { scopes: ["books"], area: "jobs", adminBypass: true });
        if (!access.ok) return access.response;
        const phone = normalizePhone(new URL(request.url).searchParams.get("phone") ?? "");
        if (!phone) return jsonResponse({ message: "Вкажіть повний номер телефону." }, 400);
        await connectToDatabase();
        const jobs = await ServiceJob.find({ clientPhone: phone }, "number device.brand device.model status cancellation.kind updatedAt")
            .sort({ createdAt: -1, _id: -1 }).limit(26).lean();
        return jsonResponse({ truncated: jobs.length > 25, items: jobs.slice(0, 25).map((job) => ({
            number: job.number, device: job.device, status: job.status, cancelled: !!job.cancellation, updatedAt: job.updatedAt,
        })) });
    } catch (error) {
        return handleError(error);
    }
}
