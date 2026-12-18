import { PUBLIC_EVENT_LABELS, QUOTE_VALIDITY_DAYS, STAFF_APPROVAL_CHANNELS, STATUS_LABELS, type ApprovalChannel, type RepairStatus, type Urgency } from "@/config/repair";
import { addWorkingDays } from "@/lib/working-days";
import { computeQuote } from "@/lib/repair/quote";
import { formatKop, percentOfKop } from "@/shared/money";
import type { RepairWriteup } from "@/models/serviceJob";
import { normalizeBrand, normalizeSerial } from "@/lib/repair/flow";
import type { ActionInput, ActionName } from "@/lib/repair/schemas";

/**
 * The repair state machine as PURE functions: no DB, no clock, no I/O. The service layer loads a job, calls
 * `evaluateAction`, and applies the returned plan atomically. Every rule about who may do what, from which status,
 * lives in the RULES table below — the API and the UI both ask this module, so they cannot disagree.
 */

export interface RepairActor {
    phone: string;
    name: string;
    role: string;
    /** Page scopes granted by the actor's role (never a role name check, except the explicit admin bypass). */
    scopes: readonly string[];
    /** "token": a client acting through the secret tracking link; the link IS the credential. */
    via?: "session" | "token";
}

export interface JobState {
    status: RepairStatus;
    urgency: Urgency;
    assignedMaster: string | null;
    clientPhone: string;
    cancelled: boolean;
    hasDiagnosis: boolean;
    benchStartedAt?: Date | null;
    quote: { version: number; validUntil: Date; approvedVersion?: number; totalKop?: number; discountPercent?: number } | null;
    repairWriteup?: Pick<RepairWriteup, "from" | "approvedAt">;
    repairStartedAt?: Date;
    version?: number;
}

export interface EvalContext {
    now: Date;
    /** For `assign`: the service verified the target user is an active holder of the workshop scope. */
    master?: { phone: string; name: string } | null;
}

export type ErrorCode = "cancelled" | "forbidden" | "wrong_status" | "not_assigned" | "already_assigned" | "stale_quote" | "quote_expired" | "invalid_master" | "channel_required" | "not_cancelled" | "stale_writeup" | "consent_required" | "bench_already_started" | "findings_already_recorded";

export interface Failure {
    ok: false;
    status: 400 | 403 | 409;
    code: ErrorCode;
    message: string;
}

export interface Plan {
    to: RepairStatus;
    set: Record<string, unknown>;
    unset: string[];
    event: { kind: ActionName; text: string; publicLabel: string | null; data: Record<string, unknown> };
}

interface Rule {
    scopes: readonly string[];
    from: readonly RepairStatus[];
    /** "master": must be the assigned master (admin bypasses). "client": see approval handling. */
    owner?: "master" | "client";
    adminOnly?: boolean;
}

const BEFORE_PAID: readonly RepairStatus[] = ["pool", "received", "diagnosing", "quoted", "approved", "in_repair", "waiting_parts", "qa", "ready"];
const ALL: readonly RepairStatus[] = [...BEFORE_PAID, "paid", "closed"];

export const RULES: Record<ActionName, Rule> = {
    register: { scopes: ["front-jobs"], from: ["pool"] },
    claim: { scopes: ["workshop-queue"], from: ["received"] },
    start_work: { scopes: ["workshop-queue"], from: ["diagnosing"], owner: "master" },
    assign: { scopes: ["front-jobs"], from: ["received", "diagnosing"] },
    start_bench: { scopes: ["workshop-queue"], from: ["diagnosing"] },
    submit_findings: { scopes: ["workshop-queue"], from: ["diagnosing"], owner: "master" },
    issue_quote: { scopes: ["front-jobs"], from: ["diagnosing", "quoted"] },
    approve_quote: { scopes: ["my-orders", "front-jobs"], from: ["quoted"], owner: "client" },
    decline_quote: { scopes: ["my-orders", "front-jobs"], from: ["quoted"], owner: "client" },
    start_repair: { scopes: ["workshop-queue"], from: ["approved"], owner: "master" },
    request_part: { scopes: ["workshop-queue"], from: ["in_repair"], owner: "master" },
    parts_arrived: { scopes: ["front-jobs"], from: ["waiting_parts"] },
    submit_qa: { scopes: ["workshop-queue"], from: ["in_repair"], owner: "master" },
    qa_reject: { scopes: ["director-review"], from: ["qa"] },
    qa_accept: { scopes: ["director-review"], from: ["qa"] },
    submit_writeup: { scopes: ["workshop-queue"], from: ["diagnosing", "in_repair"], owner: "master" },
    revise_writeup: { scopes: ["director-review"], from: ["qa"] },
    approve_writeup: { scopes: ["director-review"], from: ["qa"] },
    reject_writeup: { scopes: ["director-review"], from: ["qa"] },
    mark_paid: { scopes: ["books"], from: ["ready"] },
    close: { scopes: ["front-jobs"], from: ["paid"] },
    cancel: { scopes: ["front-jobs"], from: BEFORE_PAID },
    undo_cancel: { scopes: ["front-jobs"], from: ALL, adminOnly: true },
};

export const ACTION_NAMES = Object.keys(RULES) as ActionName[];

const isAdmin = (actor: RepairActor) => actor.role === "admin";
const hasScope = (actor: RepairActor, scopes: readonly string[]) => scopes.some((s) => actor.scopes.includes(s));
const fail = (status: Failure["status"], code: ErrorCode, message: string): Failure => ({ ok: false, status, code, message });

/** True when the actor is the client of this job: via its tracking link, or logged in with the job's phone. */
export function isClientOf(job: Pick<JobState, "clientPhone">, actor: RepairActor): boolean {
    return actor.via === "token" || (actor.scopes.includes("my-orders") && actor.phone === job.clientPhone);
}

/** Everything that does not depend on the payload: cancellation, scope, ownership, status. */
function checkAccess(job: JobState, name: ActionName, actor: RepairActor): Failure | null {
    const rule = RULES[name];
    if (job.cancelled && name !== "undo_cancel") return fail(409, "cancelled", "Заявку скасовано.");
    // Accounting and custody each require their own persisted transaction.
    if (name === "mark_paid" || name === "close") return fail(403, "forbidden", "Скористайтеся розділом фінансів та видачі.");
    const directorReview = name === "revise_writeup" || name === "approve_writeup" || name === "reject_writeup";
    if ((!hasScope(actor, rule.scopes) && !(directorReview && isAdmin(actor))) || (rule.adminOnly && !isAdmin(actor))) return fail(403, "forbidden", "Недостатньо прав для цієї дії.");
    if (name === "start_bench") {
        if (actor.via === "token") return fail(403, "forbidden", "Недостатньо прав для цієї дії.");
        // Even an administrator can only attest to their own work.
        if (actor.phone !== job.assignedMaster) return fail(403, "not_assigned", "Ця заявка не закріплена за вами.");
    }
    if (rule.owner === "master" && !isAdmin(actor) && actor.phone !== job.assignedMaster) return fail(403, "not_assigned", "Ця заявка закріплена за іншим майстром.");
    if (rule.owner === "client" && !isClientOf(job, actor) && !hasScope(actor, ["front-jobs"])) return fail(403, "forbidden", "Недостатньо прав для цієї дії.");
    if (!rule.from.includes(job.status)) return fail(409, "wrong_status", `Дія недоступна для статусу «${STATUS_LABELS[job.status]}».`);
    if (name === "start_bench") {
        if (job.benchStartedAt != null) return fail(409, "bench_already_started", "Початок діагностики вже зафіксовано.");
        if (job.hasDiagnosis) return fail(409, "findings_already_recorded", "Результати діагностики вже зафіксовано.");
    }
    if (directorReview && (!job.repairWriteup || job.repairWriteup.approvedAt)) return fail(409, "wrong_status", "Немає переліку робіт і деталей, що очікує затвердження.");
    if (job.repairWriteup && (name === "issue_quote" || (!job.repairWriteup.approvedAt && (name === "qa_accept" || name === "qa_reject" || name === "submit_qa")))) {
        return fail(409, "wrong_status", "Для цієї заявки потрібна перевірка звіту про ремонт.");
    }
    if ((name === "submit_writeup" || name === "start_work") && !job.assignedMaster) return fail(403, "not_assigned", "Спочатку призначте майстра.");
    if (name === "start_work" && job.repairStartedAt) return fail(409, "wrong_status", "Майстер уже почав роботу.");
    return null;
}

/** Actions the actor could attempt right now (payload-independent). Drives the UI's buttons and nothing else. */
export function availableActions(job: JobState, actor: RepairActor): ActionName[] {
    return ACTION_NAMES.filter((name) => {
        if (name === "undo_cancel") return job.cancelled && checkAccess(job, name, actor) === null;
        if (name === "claim" && job.assignedMaster) return false;
        if (name === "approve_quote" || name === "decline_quote") return job.quote !== null && checkAccess(job, name, actor) === null;
        return checkAccess(job, name, actor) === null;
    });
}

export function evaluateAction(job: JobState, input: ActionInput, actor: RepairActor, ctx: EvalContext): { ok: true; plan: Plan } | Failure {
    const denied = checkAccess(job, input.action, actor);
    if (denied) return denied;
    const { now } = ctx;
    const by = { phone: actor.phone, name: actor.name };
    const plan = (to: RepairStatus, kind: ActionName, text: string, extra: Partial<Pick<Plan, "set" | "unset">> & { data?: Record<string, unknown>; publicLabel?: string | null } = {}): { ok: true; plan: Plan } => ({
        ok: true,
        plan: {
            to,
            set: extra.set ?? {},
            unset: extra.unset ?? [],
            event: { kind, text, publicLabel: extra.publicLabel === undefined ? (PUBLIC_EVENT_LABELS[kind] ?? null) : extra.publicLabel, data: extra.data ?? {} },
        },
    });

    switch (input.action) {
        case "register": {
            const urgency = input.urgency ?? job.urgency;
            return plan("received", "register", "Пристрій прийнято в сервіс", {
                set: {
                    device: { ...input.device, brand: normalizeBrand(input.device.brand), serial: normalizeSerial(input.device.serial) },
                    urgency, receivedAt: now, receivedBy: by.phone,
                    ...(urgency === "urgent" ? { slaDueAt: addWorkingDays(now, 1) } : {}),
                    ...(input.note ? { intakeNote: input.note } : {}),
                    ...(input.faultCategory ? { faultCategory: input.faultCategory } : {}),
                    ...(input.accessories ? { accessories: input.accessories } : {}),
                },
                unset: urgency === "urgent" ? [] : ["slaDueAt"],
            });
        }
        case "claim": {
            if (job.assignedMaster) return fail(409, "already_assigned", "Заявку вже взяв інший майстер.");
            return plan("diagnosing", "claim", `${actor.name} взяв заявку в роботу`, { set: { assignedMaster: actor.phone, assignedMasterName: actor.name, repairStartedAt: now } });
        }
        case "assign": {
            if (!ctx.master) return fail(400, "invalid_master", "Майстра не знайдено або він не має доступу до майстерні.");
            const reassign = job.status === "diagnosing";
            return plan("diagnosing", "assign", `Призначено майстра ${ctx.master.name}`, {
                set: { assignedMaster: ctx.master.phone, assignedMasterName: ctx.master.name },
                unset: job.assignedMaster !== ctx.master.phone && job.repairStartedAt ? ["repairStartedAt"] : [],
                data: { masterPhone: ctx.master.phone },
                publicLabel: reassign ? null : PUBLIC_EVENT_LABELS.assign,
            });
        }
        case "start_bench":
            return plan("diagnosing", "start_bench", "Зафіксовано початок діагностики", { set: { benchStartedAt: now }, publicLabel: null });
        case "start_work":
            return plan("diagnosing", "start_work", "Майстер почав роботу", { set: { repairStartedAt: now } });
        case "submit_findings":
            return plan("diagnosing", "submit_findings", "Майстер зафіксував результати діагностики", {
                set: { diagnosis: input.diagnosis, ...(input.proposedLines ? { proposedLines: input.proposedLines } : {}) },
            });
        case "issue_quote": {
            const totals = computeQuote(input.lines);
            const version = (job.quote?.version ?? 0) + 1;
            const validUntil = new Date(now.getTime() + (input.validDays ?? QUOTE_VALIDITY_DAYS) * 86_400_000);
            return plan("quoted", "issue_quote", `Кошторис v${version}: ${formatKop(totals.totalKop)}`, {
                set: {
                    quote: { version, lines: input.lines, discountPercent: 0, ...totals, clientNote: input.clientNote ?? "", issuedAt: now, issuedBy: by.phone, issuedByName: by.name, validUntil },
                },
                data: { version, totalKop: totals.totalKop },
            });
        }
        case "approve_quote":
        case "decline_quote": {
            if (!job.quote) return fail(409, "wrong_status", "Кошторис ще не складено.");
            if (input.version !== job.quote.version) return fail(409, "stale_quote", "Кошторис було оновлено. Перегляньте актуальну версію.");
            const client = isClientOf(job, actor);
            let channel: ApprovalChannel;
            if (client) channel = actor.via === "token" ? "track_link" : "portal";
            else if (input.channel && STAFF_APPROVAL_CHANNELS.includes(input.channel)) channel = input.channel;
            else return fail(400, "channel_required", "Вкажіть, як клієнт повідомив рішення (телефон або особисто).");
            const who = client ? "Клієнт" : `Менеджер ${actor.name} зі слів клієнта`;
            if (input.action === "decline_quote") {
                return plan(job.status, "decline_quote", `${who}: кошторис v${input.version} відхилено${input.reason ? ` — ${input.reason}` : ""}`, {
                    set: { cancellation: { kind: "declined", reason: input.reason ?? "", at: now, by: by.phone || "track_link", byName: client ? "Клієнт" : by.name, channel } },
                    data: { version: input.version, channel },
                });
            }
            if (job.quote.validUntil.getTime() < now.getTime()) return fail(409, "quote_expired", "Термін дії кошторису минув. Потрібен новий кошторис.");
            return plan("approved", "approve_quote", `${who}: кошторис v${input.version} погоджено`, {
                set: { "quote.approvedVersion": input.version, "quote.approvedAt": now, "quote.approvedBy": by.phone || "track_link", "quote.approvalChannel": channel },
                data: { version: input.version, channel },
            });
        }
        case "start_repair":
            return plan("in_repair", "start_repair", "Ремонт розпочато", { set: { repairStartedAt: now } });
        case "request_part":
            return plan("waiting_parts", "request_part", `Потрібна запчастина: ${input.note}`, { set: { partNote: input.note }, data: { note: input.note } });
        case "parts_arrived":
            return plan("in_repair", "parts_arrived", input.note ? `Запчастину отримано: ${input.note}` : "Запчастину отримано", { unset: ["partNote"] });
        case "submit_qa":
            return plan("qa", "submit_qa", "Ремонт завершено, передано на перевірку", {
                set: { ...(input.labourMinutes !== undefined ? { labourMinutes: input.labourMinutes } : {}), ...(input.workNote !== undefined ? { workNote: input.workNote } : {}) },
                data: input.labourMinutes !== undefined ? { labourMinutes: input.labourMinutes } : {},
            });
        case "qa_reject":
            return plan("in_repair", "qa_reject", `Повернено на доопрацювання: ${input.reason}`, { set: { qaRejectReason: input.reason }, data: { reason: input.reason } });
        case "qa_accept":
            return plan("ready", "qa_accept", "Перевірку пройдено, готово до видачі", { set: { readyAt: now }, unset: ["qaRejectReason"] });
        case "submit_writeup":
        case "revise_writeup":
        case "approve_writeup": {
            if ("jobVersion" in input && input.jobVersion !== job.version) return fail(409, "stale_writeup", "Звіт оновлено. Перегляньте актуальні дані й повторіть дію.");
            const approvedQuote = job.quote && job.quote.approvedVersion === job.quote.version ? job.quote : null;
            const subtotal = input.lines.reduce((sum, line) => sum + line.qty * line.unitPriceKop, 0);
            const discountKop = percentOfKop(subtotal, approvedQuote?.discountPercent ?? 0);
            const totalKop = subtotal - discountKop;
            const approving = input.action === "approve_writeup";
            const previousTotalKop = approvedQuote?.totalKop;
            const needsConsent = approving && previousTotalKop !== undefined && totalKop > previousTotalKop;
            if (needsConsent && !input.consentChannel) {
                return fail(400, "consent_required", "Нова сума перевищує погоджений кошторис. Спочатку отримайте згоду клієнта.");
            }
            const consent = needsConsent ? { consentChannel: input.consentChannel } : {};
            const repairWriteup: RepairWriteup = { from: job.status === "in_repair" ? "in_repair" : job.repairWriteup?.from ?? "diagnosing", lines: input.lines, totalKop, discountKop, ...consent, ...(approving ? { approvedAt: now } : {}) };
            const text = approving ? "Роботи й запчастини погоджено. Майстер може почати ремонт." : input.action === "submit_writeup" ? "Майстер подав перелік робіт і запчастин на погодження" : "Директор виправив позиції";
            return plan(approving ? "approved" : "qa", input.action, text, {
                set: { repairWriteup, ...(input.workNote !== undefined ? { workNote: input.workNote } : {}) },
                unset: ["qaRejectReason"],
                data: { totalKop, ...(needsConsent ? { previousTotalKop } : {}), ...consent },
                publicLabel: approving ? "Роботи й запчастини погоджено" : null,
            });
        }
        case "reject_writeup":
            if (input.jobVersion !== job.version) return fail(409, "stale_writeup", "Звіт оновлено. Перегляньте актуальні дані й повторіть дію.");
            return plan(job.repairWriteup!.from, input.action, `Повернено на доопрацювання: ${input.reason}`, { set: { qaRejectReason: input.reason }, data: { reason: input.reason } });
        case "mark_paid":
        case "close":
            return fail(403, "forbidden", "Скористайтеся розділом фінансів та видачі.");
        case "cancel":
            return plan(job.status, "cancel", `Заявку скасовано: ${input.reason}`, { set: { cancellation: { kind: "manager", reason: input.reason, at: now, by: by.phone, byName: by.name } }, data: { reason: input.reason } });
        case "undo_cancel": {
            if (!job.cancelled) return fail(409, "not_cancelled", "Заявку не скасовано.");
            return plan(job.status, "undo_cancel", "Скасування відмінено адміністратором", { unset: ["cancellation"] });
        }
    }
}
