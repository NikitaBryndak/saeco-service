import { CLIENT_STEPS, KNOWN_BRANDS, QUOTE_FOLLOW_UP_HOURS, type Ball, type RepairStatus, type Urgency } from "@/config/repair";
import { BRAND_ALIASES_EXPORT } from "@/lib/repair/brand-aliases";

/**
 * Pure helpers that answer "whose move is it?" — the single definition used by the board filters, the statistics,
 * the UI hints and the tests. The Mongo filters in `service.ts` mirror `ballWith`; a test runs both over every
 * status combination so they cannot drift apart.
 */

export interface FlowJob {
    status: RepairStatus;
    assignedMaster: string | null;
    cancelled: boolean;
    hasDiagnosis: boolean;
}

/** Who has to act next on this job. */
export function ballWith(job: FlowJob): Ball {
    if (job.cancelled) return "none";
    switch (job.status) {
        case "pool": return "manager"; // register the device
        case "received": return "workshop"; // a master has to take it (or the manager assigns one)
        case "diagnosing": return job.hasDiagnosis ? "manager" : "workshop"; // findings in → manager prices it
        case "quoted": return "client";
        case "approved": return "workshop";
        case "in_repair": return "workshop";
        case "waiting_parts": return "manager";
        case "qa": return "manager";
        case "ready": return "client"; // collect the machine
        case "paid": return "manager"; // hand it over
        case "closed": return "none";
    }
}

/** One short imperative/status line for the card and the drawer. */
export function nextStep(job: FlowJob): { ball: Ball; label: string } {
    const ball = ballWith(job);
    if (job.cancelled) return { ball, label: "Скасовано" };
    const labels: Record<RepairStatus, string> = {
        pool: "Прийняти пристрій",
        received: job.assignedMaster ? "Очікує майстра" : "Потрібен майстер",
        diagnosing: job.hasDiagnosis ? "Скласти кошторис" : "Діагностика",
        quoted: "Очікуємо рішення клієнта",
        approved: "Почати ремонт",
        in_repair: "Ремонт",
        waiting_parts: "Очікуємо запчастину",
        qa: "Перевірка якості",
        ready: "Чекає на видачу",
        paid: "Видати клієнту",
        closed: "Завершено",
    };
    return { ball, label: labels[job.status] };
}

/** Index (0-based) of the client-facing step a status belongs to. */
export function clientStepIndex(status: RepairStatus): number {
    switch (status) {
        case "pool": case "received": return 0;
        case "diagnosing": return 1;
        case "quoted": case "approved": return 2;
        case "in_repair": case "waiting_parts": case "qa": return 3;
        default: return 4;
    }
}
export const CLIENT_STEP_COUNT = CLIENT_STEPS.length;

export interface AgingJob { status: RepairStatus; urgency: Urgency; updatedAt: Date; slaDueAt?: Date | null; cancelled: boolean }

/** Hours since the job last changed (never negative). */
export const hoursSince = (date: Date, now: Date): number => Math.max(0, (now.getTime() - date.getTime()) / 3_600_000);

/** A quote the client has been sitting on for longer than the follow-up window. */
export function needsFollowUp(job: AgingJob, now: Date): boolean {
    return !job.cancelled && job.status === "quoted" && hoursSince(job.updatedAt, now) >= QUOTE_FOLLOW_UP_HOURS;
}

/** Missed SLA: only live jobs that have not reached "ready" yet. */
export function isOverdue(job: AgingJob, now: Date): boolean {
    return !job.cancelled && !!job.slaDueAt && job.slaDueAt.getTime() < now.getTime() && !["ready", "paid", "closed"].includes(job.status);
}

const norm = (s: string) => s.toLowerCase().replace(/[\s'’`´"-]+/g, "");
const CANONICAL = new Map<string, string>(KNOWN_BRANDS.map((b) => [norm(b), b]));
CANONICAL.set("delonghi", "DeLonghi");
for (const [alias, brand] of Object.entries(BRAND_ALIASES_EXPORT)) CANONICAL.set(norm(alias), brand);

/** "de'longhi " → "DeLonghi", "SAECO" → "Saeco"; unknown brands keep the user's spelling with a trimmed, single-spaced form. */
export function normalizeBrand(input: string): string {
    const cleaned = input.trim().replace(/\s+/g, " ");
    if (!cleaned) return "";
    return CANONICAL.get(norm(cleaned)) ?? cleaned;
}

/** Serial numbers are compared exactly (device history), so store them trimmed, single-spaced and upper-case. */
export function normalizeSerial(input: string): string {
    return input.trim().replace(/\s+/g, " ").toUpperCase();
}
