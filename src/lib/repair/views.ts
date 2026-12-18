import type mongoose from "mongoose";
import { STATUS_LABELS } from "@/config/repair";
import type { IServiceJob, IQuote } from "@/models/serviceJob";
import type { IJobEvent } from "@/models/jobEvent";
import type { ActionName } from "@/lib/repair/schemas";
import type { RepairActor } from "@/lib/repair/rules";
import { clientStepIndex, hasFindings, hoursSince, isOverdue, needsFollowUp, nextStep, physicalIntakeAge } from "@/lib/repair/flow";

/**
 * Serializers: the ONLY place job data is shaped for a response. Each audience has an explicit allowlist,
 * so a field added to the model later is invisible until someone deliberately adds it here.
 */

export type JobDoc = IServiceJob & { _id: mongoose.Types.ObjectId };
export type EventDoc = Pick<IJobEvent, "at" | "kind" | "byName" | "byRole" | "byPhone" | "text" | "publicLabel" | "fromStatus" | "toStatus">;

const flowOf = (job: IServiceJob) => ({
    status: job.status, assignedMaster: job.assignedMaster ?? null, cancelled: !!job.cancellation,
    hasDiagnosis: hasFindings(job.diagnosis), hasWriteup: !!job.repairWriteup,
});
const intakeAgeOf = (job: IServiceJob, now: Date) => physicalIntakeAge({
    status: job.status, cancelled: !!job.cancellation, receivedAt: job.receivedAt, closedAt: job.closedAt,
}, now);

export const statusLabelOf = (job: Pick<IServiceJob, "status" | "cancellation">): string =>
    job.cancellation ? (job.cancellation.kind === "declined" ? "Кошторис відхилено" : "Скасовано") : STATUS_LABELS[job.status];

/** What a client may see of a quote. Never who issued it. */
export function publicQuote(q: IQuote | null) {
    if (!q) return null;
    return {
        version: q.version,
        lines: q.lines.map((l) => ({ kind: l.kind, label: l.label, quantity: l.quantity, unitKop: l.unitKop })),
        discountPercent: q.discountPercent,
        subtotalKop: q.subtotalKop,
        discountKop: q.discountKop,
        totalKop: q.totalKop,
        clientNote: q.clientNote,
        validUntil: q.validUntil,
        approved: q.approvedVersion === q.version,
    };
}

const publicTimeline = (events: readonly EventDoc[]) => events.filter((e) => e.publicLabel).map((e) => ({ at: e.at, label: e.publicLabel as string }));
const finalWriteupTotal = (job: JobDoc) =>
    job.repairWriteup && (job.status === "ready" || job.status === "paid" || job.status === "closed") ? job.repairWriteup.totalKop : undefined;

/** Client-safe view: used by the logged-in client portal AND the public tracking page. */
export function clientView(job: JobDoc, events: readonly EventDoc[], actions: readonly ActionName[]) {
    return {
        ...(job.status === "ready" && !job.cancellation && job.repairWriteup ? { payableKop: job.repairWriteup.totalKop } : {}),
        id: job._id.toString(),
        number: job.number,
        status: job.status,
        statusLabel: statusLabelOf(job),
        cancelled: job.cancellation ? { kind: job.cancellation.kind, at: job.cancellation.at } : null,
        urgency: job.urgency,
        device: job.device,
        description: job.description,
        faultCategory: job.faultCategory ?? "",
        step: clientStepIndex(job.status),
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        quote: publicQuote(job.quote),
        timeline: publicTimeline(events),
        actions: actions.filter((a) => a === "approve_quote" || a === "decline_quote"),
    };
}

/** Public tracking page: the client view keyed by the secret token. No ids, no phone, no staff names, nothing internal. */
export function trackView(job: JobDoc, events: readonly EventDoc[], actions: readonly ActionName[]) {
    const view: Partial<ReturnType<typeof clientView>> = clientView(job, events, actions);
    delete view.id;
    return view as Omit<ReturnType<typeof clientView>, "id">;
}

/** Staff view. Contact details are available to front staff and the technician assigned to this repair. */
export function staffView(job: JobDoc, events: readonly EventDoc[], actor: RepairActor, actions: readonly ActionName[], now = new Date()) {
    const showClientPhone = actor.scopes.includes("front-jobs") || (actor.scopes.includes("workshop-queue") && job.assignedMaster === actor.phone);
    return {
        id: job._id.toString(),
        number: job.number,
        status: job.status,
        statusLabel: statusLabelOf(job),
        source: job.source,
        clientName: job.clientName,
        ...(showClientPhone ? { clientPhone: job.clientPhone } : {}),
        description: job.description,
        device: job.device,
        urgency: job.urgency,
        faultCategory: job.faultCategory ?? "",
        accessories: job.accessories ?? [],
        missingAccessories: job.missingAccessories ?? [],
        next: nextStep(flowOf(job)),
        assignedMaster: job.assignedMaster,
        assignedMasterName: job.assignedMasterName,
        diagnosis: job.diagnosis,
        proposedLines: job.proposedLines,
        quote: job.quote,
        repairWriteup: job.repairWriteup ?? null,
        version: job.version,
        intakeNote: job.intakeNote ?? "",
        partNote: job.partNote ?? "",
        labourMinutes: job.labourMinutes ?? null,
        workNote: job.workNote ?? "",
        qaRejectReason: job.qaRejectReason ?? "",
        cancellation: job.cancellation,
        slaDueAt: job.slaDueAt ?? null,
        receivedAt: job.receivedAt ?? null,
        benchStartedAt: job.benchStartedAt ?? null,
        repairStartedAt: job.repairStartedAt ?? null,
        intakeAge: intakeAgeOf(job, now),
        readyAt: job.readyAt ?? null,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        timeline: events.map((e) => ({ at: e.at, kind: e.kind, byName: e.byName, byRole: e.byRole, from: e.fromStatus, to: e.toStatus, text: e.text, public: !!e.publicLabel })),
        actions,
    };
}

export function listItem(job: JobDoc, actor: RepairActor, now: Date) {
    const front = actor.scopes.includes("front-jobs");
    const staff = front || actor.scopes.includes("workshop-queue") || actor.scopes.includes("director-review");
    const aging = { status: job.status, urgency: job.urgency, updatedAt: job.updatedAt, slaDueAt: job.slaDueAt ?? null, cancelled: !!job.cancellation };
    const next = nextStep(flowOf(job));
    return {
        id: job._id.toString(),
        number: job.number,
        status: job.status,
        statusLabel: statusLabelOf(job),
        cancelled: !!job.cancellation,
        urgency: job.urgency,
        device: job.device,
        clientName: job.clientName,
        ...(front ? { clientPhone: job.clientPhone } : {}),
        // staff names are never shown to clients
        ...(staff ? { assignedMasterName: job.assignedMasterName, receivedAt: job.receivedAt ?? null, intakeAge: intakeAgeOf(job, now) } : {}),
        totalKop: finalWriteupTotal(job) ?? job.quote?.totalKop ?? null,
        overdue: isOverdue(aging, now),
        followUp: needsFollowUp(aging, now),
        next,
        idleHours: Math.round(hoursSince(job.updatedAt, now) * 10) / 10,
        slaDueAt: job.slaDueAt ?? null,
        faultCategory: job.faultCategory ?? "",
        step: clientStepIndex(job.status),
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
    };
}

