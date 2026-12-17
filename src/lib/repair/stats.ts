import { connectToDatabase } from "@/lib/mongodb";
import ServiceJob from "@/models/serviceJob";
import User from "@/models/user";
import { phonesWithScope } from "@/lib/notifications";
import { MASTER_ACTIVE_STATUSES, MASTER_WIP_LIMIT, REPAIR_STATUSES, type RepairStatus } from "@/config/repair";
import { BALL_FILTERS, ballFilterFor, focusFilter } from "@/lib/repair/filters";
import { countActiveFor, visibilityFilter, RepairError } from "@/lib/repair/service";
import type { RepairActor } from "@/lib/repair/rules";

const DAY = 86_400_000;

export interface JobStats {
    byStatus: Record<RepairStatus, number>;
    cancelled: number;
    ball: { manager: number; workshop: number; client: number };
    unassigned: number;
    urgent: number;
    overdue: number;
    followUp: number;
    /** Sum of quote totals of jobs between "quoted" and "ready" (money in the pipeline), kopiyky. */
    pipelineKop: number;
    createdLast7d: number;
    readyLast7d: number;
    /** Average hours from request to "ready" over the last 30 days; null when nothing finished. */
    avgHoursToReady: number | null;
    /** Hours the longest-waiting job in each ball has been idle. */
    oldestHours: { manager: number | null; workshop: number | null };
    /** The caller's own bench: jobs they hold and the self-service limit. Null for people who cannot take workshop jobs. */
    mine: { active: number; limit: number } | null;
}

const count = (filter: Record<string, unknown>) => [{ $match: filter }, { $count: "n" }];
const PIPELINE = ["quoted", "approved", "in_repair", "waiting_parts", "qa", "ready"];

/** One aggregation, scoped to what the actor may see (a master's numbers are about their own bench and the open queue). */
export async function jobStats(actor: RepairActor, now = new Date()): Promise<JobStats> {
    if (!actor.scopes.includes("front-jobs") && !actor.scopes.includes("workshop-queue")) throw new RepairError(403, "forbidden", "Недостатньо прав для цієї дії.");
    const visible = visibilityFilter(actor);
    if (!visible) throw new RepairError(403, "forbidden", "Недостатньо прав для цієї дії.");
    await connectToDatabase();

    const urgentF = focusFilter("urgent", actor, now)!;
    const overdueF = focusFilter("overdue", actor, now)!;
    const unassignedF = focusFilter("unassigned", actor, now)!;
    const followF = focusFilter("followup", actor, now)!;
    const oldest = (filter: Record<string, unknown>) => [{ $match: filter }, { $group: { _id: null, at: { $min: "$updatedAt" } } }];

    const [r] = await ServiceJob.aggregate([
        { $match: visible },
        {
            $facet: {
                byStatus: [{ $match: { cancellation: null } }, { $group: { _id: "$status", n: { $sum: 1 } } }],
                cancelled: count({ cancellation: { $ne: null } }),
                bManager: count(BALL_FILTERS.manager),
                bWorkshop: count(ballFilterFor("workshop", actor)),
                bClient: count(BALL_FILTERS.client),
                unassigned: count(unassignedF),
                urgent: count(urgentF),
                overdue: count(overdueF),
                followUp: count(followF),
                pipeline: [{ $match: { cancellation: null, status: { $in: PIPELINE }, quote: { $ne: null } } }, { $group: { _id: null, sum: { $sum: "$quote.totalKop" } } }],
                created7: count({ createdAt: { $gte: new Date(now.getTime() - 7 * DAY) } }),
                ready7: count({ readyAt: { $gte: new Date(now.getTime() - 7 * DAY) } }),
                avgReady: [
                    { $match: { readyAt: { $gte: new Date(now.getTime() - 30 * DAY) } } },
                    { $group: { _id: null, ms: { $avg: { $subtract: ["$readyAt", "$createdAt"] } } } },
                ],
                oldestManager: oldest(BALL_FILTERS.manager),
                oldestWorkshop: oldest(BALL_FILTERS.workshop),
            },
        },
    ]);

    const n = (facet: Array<{ n: number }>) => facet[0]?.n ?? 0;
    const byStatus = Object.fromEntries(REPAIR_STATUSES.map((s) => [s, 0])) as Record<RepairStatus, number>;
    for (const row of r.byStatus as Array<{ _id: RepairStatus; n: number }>) byStatus[row._id] = row.n;
    const hours = (facet: Array<{ at: Date }>) => (facet[0] ? Math.max(0, (now.getTime() - facet[0].at.getTime()) / 3_600_000) : null);
    const avg = (r.avgReady as Array<{ ms: number }>)[0]?.ms;

    return {
        byStatus,
        cancelled: n(r.cancelled),
        ball: { manager: n(r.bManager), workshop: n(r.bWorkshop), client: n(r.bClient) },
        unassigned: n(r.unassigned),
        urgent: n(r.urgent),
        overdue: n(r.overdue),
        followUp: n(r.followUp),
        pipelineKop: (r.pipeline as Array<{ sum: number }>)[0]?.sum ?? 0,
        createdLast7d: n(r.created7),
        readyLast7d: n(r.ready7),
        avgHoursToReady: avg === undefined ? null : avg / 3_600_000,
        oldestHours: { manager: hours(r.oldestManager), workshop: hours(r.oldestWorkshop) },
        mine: actor.scopes.includes("workshop-queue") ? { active: await countActiveFor(actor.phone), limit: MASTER_WIP_LIMIT } : null,
    };
}

export interface MasterLoad {
    phoneNumber: string;
    name: string;
    active: number;
    urgent: number;
    byStatus: Partial<Record<RepairStatus, number>>;
    limit: number;
    free: number;
    /** Hours the master's longest-idle job has been waiting for them. */
    oldestHours: number | null;
}

/** Everyone who can take workshop jobs, with how much each is carrying — the manager's basis for assigning. Least loaded first. */
export async function workload(actor: RepairActor, now = new Date()): Promise<MasterLoad[]> {
    if (!actor.scopes.includes("front-jobs")) throw new RepairError(403, "forbidden", "Недостатньо прав для цієї дії.");
    await connectToDatabase();
    const phones = await phonesWithScope("workshop-queue");
    const candidates = await User.find({ phoneNumber: { $in: phones }, password: { $exists: true } }, { name: 1, phoneNumber: 1, role: 1 }).lean();
    const rows = (await ServiceJob.aggregate([
        { $match: { assignedMaster: { $in: candidates.map((u) => u.phoneNumber) }, cancellation: null, status: { $in: [...MASTER_ACTIVE_STATUSES] } } },
        { $group: { _id: { m: "$assignedMaster", s: "$status" }, n: { $sum: 1 }, urgent: { $sum: { $cond: [{ $eq: ["$urgency", "urgent"] }, 1, 0] } }, oldest: { $min: "$updatedAt" } } },
    ])) as Array<{ _id: { m: string; s: RepairStatus }; n: number; urgent: number; oldest: Date }>;

    // The administrator can take workshop jobs, but is not a bench to distribute work to: listed only when they actually hold some.
    const holders = new Set(rows.map((r) => r._id.m));
    const users = candidates.filter((u) => u.role !== "admin" || holders.has(u.phoneNumber));
    const out = new Map<string, MasterLoad>(users.map((u) => [u.phoneNumber, { phoneNumber: u.phoneNumber, name: u.name, active: 0, urgent: 0, byStatus: {}, limit: MASTER_WIP_LIMIT, free: MASTER_WIP_LIMIT, oldestHours: null }]));
    for (const row of rows) {
        const m = out.get(row._id.m);
        if (!m) continue;
        m.active += row.n;
        m.urgent += row.urgent;
        m.byStatus[row._id.s] = row.n;
        const h = Math.max(0, (now.getTime() - row.oldest.getTime()) / 3_600_000);
        m.oldestHours = m.oldestHours === null ? h : Math.max(m.oldestHours, h);
    }
    for (const m of out.values()) m.free = Math.max(0, m.limit - m.active);
    return [...out.values()].sort((a, b) => a.active - b.active || a.name.localeCompare(b.name, "uk"));
}

