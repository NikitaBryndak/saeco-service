import { QUOTE_FOLLOW_UP_HOURS, type Ball } from "@/config/repair";
import type { RepairActor } from "@/lib/repair/rules";

/**
 * MongoDB filters that mirror `ballWith` in flow.ts (whose move is it?) and the other board focuses.
 * tests/lib/repair-filters.test.ts runs these filters and the pure function over the same data so they cannot drift.
 */

const NOT_CANCELLED = { cancellation: null };
const NO_DIAGNOSIS = { $in: [null, ""] };

export const BALL_FILTERS: Record<Exclude<Ball, "none">, Record<string, unknown>> = {
    manager: {
        ...NOT_CANCELLED,
        $or: [{ status: "pool" }, { status: "diagnosing", diagnosis: { $nin: [null, ""] }, repairWriteup: null }, { status: "waiting_parts" }, { status: "qa" }, { status: "paid" }],
    },
    workshop: {
        ...NOT_CANCELLED,
        $or: [{ status: "received" }, { status: "diagnosing", diagnosis: NO_DIAGNOSIS }, { status: "diagnosing", repairWriteup: { $ne: null } }, { status: "approved" }, { status: "in_repair" }],
    },
    client: { ...NOT_CANCELLED, status: { $in: ["quoted", "ready"] } },
};

/**
 * The ball filter as the given person experiences it. A master who is not also a manager only "has the ball" on jobs
 * assigned to THEM: unclaimed jobs in the open queue are not their move yet, they are available work (focus "unassigned").
 */
export function ballFilterFor(ball: Exclude<Ball, "none">, actor: RepairActor): Record<string, unknown> {
    if (ball === "workshop" && !actor.scopes.includes("front-jobs")) return { ...BALL_FILTERS.workshop, assignedMaster: actor.phone };
    return BALL_FILTERS[ball];
}

export const FOCUSES = ["action", "urgent", "overdue", "unassigned", "followup", "working", "review", "pickup"] as const;
export type Focus = (typeof FOCUSES)[number];
export const SORTS = ["updated", "oldest", "urgent", "intake"] as const;
export type Sort = (typeof SORTS)[number];

const LIVE = { ...NOT_CANCELLED, status: { $nin: ["closed"] } };

/** Filter for a board focus. Returns null when the focus does not apply to this actor (nothing to show). */
export function focusFilter(focus: Focus, actor: RepairActor, now: Date): Record<string, unknown> | null {
    switch (focus) {
        case "action": {
            const clauses: Record<string, unknown>[] = [];
            if (actor.scopes.includes("front-jobs")) clauses.push(BALL_FILTERS.manager);
            if (actor.scopes.includes("workshop-queue")) clauses.push(ballFilterFor("workshop", actor));
            // A pure client's "needs me" is the quote to decide and the machine to collect; staff acting as clients are not a case.
            if (clauses.length === 0 && actor.scopes.includes("my-orders")) clauses.push(ballFilterFor("client", actor));
            return clauses.length ? { $or: clauses } : null;
        }
        case "urgent": return { ...LIVE, urgency: "urgent" };
        case "overdue": return { ...NOT_CANCELLED, slaDueAt: { $lt: now }, status: { $nin: ["ready", "paid", "closed"] } };
        case "unassigned": return { ...NOT_CANCELLED, status: "received", assignedMaster: null };
        case "working": return { ...NOT_CANCELLED, status: { $in: ["diagnosing", "quoted", "approved", "in_repair", "waiting_parts"] } };
        case "review": return actor.scopes.includes("director-review") || actor.role === "admin" ? { ...NOT_CANCELLED, status: "qa" } : null;
        case "pickup": return { ...NOT_CANCELLED, status: { $in: ["ready", "paid"] } };
        case "followup": return { ...NOT_CANCELLED, status: "quoted", updatedAt: { $lte: new Date(now.getTime() - QUOTE_FOLLOW_UP_HOURS * 3_600_000) } };
    }
}

/** Mongo sort spec. NOTE: "urgent" sorts urgency descending as strings — "urgent" > "normal" — then longest-waiting first. */
export function sortSpec(sort: Sort): Record<string, 1 | -1> {
    switch (sort) {
        case "oldest": return { updatedAt: 1, _id: 1 };
        case "intake": return { receivedAt: 1, createdAt: 1, _id: 1 };
        case "urgent": return { urgency: -1, updatedAt: 1, _id: 1 };
        default: return { updatedAt: -1, _id: -1 };
    }
}
