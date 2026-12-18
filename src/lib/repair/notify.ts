import type mongoose from "mongoose";
import type { ActionName } from "@/lib/repair/schemas";
import { createNotifications, phonesWithScope, type NewNotification } from "@/lib/notifications";
import { notifyText } from "@/config/message-templates";
import { PAGE_BY_SLUG } from "@/config/access";
import User from "@/models/user";

interface JobForNotify {
    _id: mongoose.Types.ObjectId;
    number: string;
    clientName: string;
    clientPhone: string;
    assignedMaster: string | null;
    quote?: { issuedBy?: string } | null;
}

/** Who hears about which transition. The actor never notifies themselves. Best-effort: never throws. */
export async function notifyForEvent(job: JobForNotify, kind: ActionName | "created", actorPhone: string): Promise<void> {
    try {
        const front = () => phonesWithScope("front-jobs");
        const clientUser = async () => ((await User.exists({ phoneNumber: job.clientPhone })) ? [job.clientPhone] : []);
        const master = () => (job.assignedMaster ? [job.assignedMaster] : []);
        const issuer = () => (job.quote?.issuedBy ? [job.quote.issuedBy] : []);
        const staffLink = `/dashboard/front`;
        let recipients: string[] = [];
        let message = "";
        let link = staffLink;

        switch (kind) {
            case "created": recipients = await front(); message = notifyText.newRequest(job.number, job.clientName); break;
            case "assign": recipients = master(); message = notifyText.assigned(job.number); link = "/dashboard/workshop"; break;
            case "submit_findings": recipients = await front(); message = notifyText.findingsReady(job.number); break;
            case "issue_quote": recipients = await clientUser(); message = notifyText.quoteReady(job.number); link = "/dashboard/orders"; break;
            case "approve_quote": recipients = [...master(), ...issuer()]; message = notifyText.quoteApproved(job.number); break;
            case "decline_quote": recipients = [...master(), ...issuer()]; message = notifyText.quoteDeclined(job.number); break;
            case "request_part": recipients = await front(); message = notifyText.partRequested(job.number); break;
            case "submit_qa":
            case "submit_writeup": recipients = await phonesWithScope("director-review"); message = notifyText.qaRequested(job.number); link = PAGE_BY_SLUG["director-review"].paths[0]; break;
            case "reject_writeup":
            case "qa_reject": recipients = master(); message = notifyText.qaRejected(job.number); link = "/dashboard/workshop"; break;
            case "approve_writeup": recipients = master(); message = `${job.number}: роботи й запчастини погоджено. Можна почати ремонт.`; link = "/dashboard/workshop"; break;
            case "qa_accept": recipients = await clientUser(); message = notifyText.ready(job.number); link = "/dashboard/orders"; break;
            case "cancel": recipients = [...master(), ...(await clientUser())]; message = notifyText.cancelled(job.number); break;
            default: return;
        }

        const items: NewNotification[] = recipients.filter((p) => p !== actorPhone).map((userPhone) => ({ userPhone, type: kind, message, jobId: job._id, number: job.number, linkPath: link }));
        await createNotifications(items);
    } catch (error) {
        console.error("[repair notify] failed:", error);
    }
}
