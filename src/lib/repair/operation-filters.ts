import type { PipelineStage } from "mongoose";
import { z } from "zod";
import { KNOWN_BRANDS, REPAIR_STATUSES, URGENCIES, type RepairStatus } from "@/config/repair";

const onSite = [
    "awaiting_assignment", "awaiting_bench", "needs_assignment", "bench_not_recorded", "bench_recorded",
    "waiting_quote", "waiting_client", "waiting_repair_start", "repair", "blocked", "qa", "pending_pickup",
] as const;
const archive = ["archive_handover", "archive_legacy", "archive_enquiry"] as const;
const unresolved = ["verify_intake", "custody_unresolved"] as const;
export const OPERATION_BUCKETS = ["enquiry", ...onSite, ...archive, ...unresolved] as const;
export type OperationBucket = typeof OPERATION_BUCKETS[number];
export const OPERATION_VIEWS = ["all", "in_work", "written_up", "archive", "verify"] as const;
export const VIEW_BUCKETS: Record<typeof OPERATION_VIEWS[number], readonly OperationBucket[]> = {
    all: OPERATION_BUCKETS,
    in_work: onSite.filter((bucket) => bucket !== "qa" && bucket !== "pending_pickup"),
    written_up: ["qa"], archive, verify: unresolved,
};
export type OperationCustody = "on_site" | "unresolved" | "enquiry_only" | "handover_recorded" | "closure_unverified";
export function custodyFor(bucket: OperationBucket): OperationCustody {
    if ((onSite as readonly OperationBucket[]).includes(bucket)) return "on_site";
    if ((unresolved as readonly OperationBucket[]).includes(bucket)) return "unresolved";
    if (bucket === "archive_handover") return "handover_recorded";
    if (bucket === "archive_legacy") return "closure_unverified";
    return "enquiry_only";
}

const positiveInt = (max: number) => z.union([z.number(), z.string().regex(/^[1-9][0-9]{0,2}$/).transform(Number)])
    .pipe(z.number().int().min(1).max(max));
export const operationsQuerySchema = z.strictObject({
    page: positiveInt(100).default(1),
    limit: positiveInt(50).default(25),
    view: z.enum(OPERATION_VIEWS).default("all"),
    bucket: z.enum(OPERATION_BUCKETS).optional(),
});
export type OperationsQuery = z.output<typeof operationsQuerySchema>;

// Ordered milestones; missing optional legacy markers don't become dates. Status does not fill in evidence.
const milestones = [
    ["receivedAt", "received"], ["benchStartedAt", "diagnosing"], ["repairStartedAt", "in_repair"],
    ["readyAt", "ready"], ["paidAt", "paid"], ["closedAt", "closed"],
] as const satisfies readonly (readonly [string, RepairStatus])[];
type Expr = Record<string, unknown>;
const eq = (left: unknown, right: unknown): Expr => ({ $eq: [left, right] });
const and = (...expressions: unknown[]): Expr => ({ $and: expressions });
const or = (...expressions: unknown[]): Expr => ({ $or: expressions });
const not = (expression: unknown): Expr => ({ $not: [expression] });
const present = (field: string): Expr => not({ $in: [{ $type: field }, ["missing", "null", "undefined"]] });
const stage = (status: RepairStatus): Expr => eq("$status", status);
const string = (field: string): Expr => ({ $cond: [eq({ $type: field }, "string"), field, ""] });
const nonblank = (field: string): Expr => not(eq({ $trim: { input: string(field), chars: "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff" } }, ""));
const enumValue = (field: string, values: readonly string[]): Expr => ({ $cond: [{ $in: [field, values] }, field, null] });
const branch = (test: Expr, then: OperationBucket) => ({ case: test, then });
const boundedLabel = (field: string, max: number): Expr => ({
    $let: { vars: { label: string(field) }, in: { $cond: [{ $lte: [{ $strLenCP: "$$label" }, max] }, "$$label", null] } },
});
const canonicalBrand: Expr = {
    $let: {
        vars: { label: { $trim: { input: { $ifNull: [boundedLabel("$device.brand", 64), ""] } } } },
        in: { $switch: {
            branches: KNOWN_BRANDS.map((brand) => ({
                case: { $regexMatch: {
                    input: "$$label", regex: `\\A${brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\z`, options: "i",
                } },
                then: { $literal: brand },
            })),
            default: null,
        } },
    },
};

/** Classify once before the facet. Never carry staff identifiers, findings text, or full device subdocuments. */
export function operationsPipeline(query: OperationsQuery, buckets: readonly OperationBucket[], fixtureTime?: Date): PipelineStage[] {
    const observationTime = fixtureTime ?? "$$NOW";
    const validDate = (field: string) => and(eq({ $type: field }, "date"), { $gt: [field, new Date(0)] }, { $lte: [field, observationTime] });
    const projectedMilestones = Object.fromEntries(milestones.map(([key]) => [key,
        { $cond: [validDate(`$${key}`), `$${key}`, null] },
    ]));
    const badOrder = milestones.flatMap(([earlier], i) => milestones.slice(i + 1).map(([later]) => and(
        present(`$${earlier}`), present(`$${later}`), { $gt: [`$${earlier}`, `$${later}`] },
    )));
    const badStage = milestones.map(([key, firstStage]) => and(present(`$${key}`), not({
        $in: ["$status", REPAIR_STATUSES.slice(REPAIR_STATUSES.indexOf(firstStage))],
    })));
    const badDate = milestones.map(([key]) => and(present(`$${key}`), not(validDate(`$${key}`))));
    const pool = stage("pool");
    const skip = (query.page - 1) * query.limit;
    return [
        { $project: {
            _id: 1, ticket: boundedLabel("$number", 18), brand: canonicalBrand,
            status: enumValue("$status", REPAIR_STATUSES), urgency: enumValue("$urgency", URGENCIES),
            assigned: nonblank("$assignedMaster"), hasFindings: nonblank("$diagnosis"),
            cancelled: present("$cancellation"), hasReceiptMarker: present("$receivedAt"),
            credibleSource: { $in: ["$source", ["walk_in", "web"]] },
            contradictsMilestones: or(...badDate, ...badOrder, ...badStage), ...projectedMilestones,
        } },
        { $set: { bucket: { $switch: { branches: [
            // Cancellation never records a return. Even a conflicting close marker cannot prove release.
            branch(and("$cancelled", or(not(pool), "$hasReceiptMarker")), "custody_unresolved"),
            branch(or("$contradictsMilestones", eq("$status", null)), "verify_intake"),
            branch(and(pool, "$cancelled"), "archive_enquiry"),
            branch(pool, "enquiry"),
            branch(and(stage("closed"), not(eq("$closedAt", null))), "archive_handover"),
            branch(stage("closed"), "archive_legacy"),
            branch(or(eq("$receivedAt", null), not("$credibleSource")), "verify_intake"),
            branch(and(stage("received"), "$assigned"), "awaiting_bench"),
            branch(stage("received"), "awaiting_assignment"),
            branch(and(stage("diagnosing"), "$hasFindings"), "waiting_quote"),
            branch(and(stage("diagnosing"), not("$assigned")), "needs_assignment"),
            branch(and(stage("diagnosing"), not(eq("$benchStartedAt", null))), "bench_recorded"),
            branch(stage("diagnosing"), "bench_not_recorded"),
            branch(stage("quoted"), "waiting_client"),
            branch(stage("approved"), "waiting_repair_start"),
            branch(stage("in_repair"), "repair"),
            branch(stage("waiting_parts"), "blocked"),
            branch(stage("qa"), "qa"),
            branch(or(stage("ready"), stage("paid")), "pending_pickup"),
        ], default: "verify_intake" } } } },
        { $project: {
            _id: 1, ticket: 1, brand: 1, status: 1, urgency: 1, bucket: 1, assigned: 1,
            receivedAt: 1, benchStartedAt: 1, repairStartedAt: 1, closedAt: 1,
            onSiteOrder: { $cond: [{ $in: ["$bucket", onSite] }, 0, 1] },
            receiptOrder: { $cond: [{ $in: ["$bucket", onSite] }, "$receivedAt", null] },
        } },
        { $facet: {
            items: [
                { $match: { bucket: { $in: [...buckets] } } },
                { $sort: { onSiteOrder: 1, receiptOrder: 1, _id: 1 } },
                { $limit: skip + query.limit }, // Top-K sort bounded even at the maximum reachable offset.
                { $skip: skip },
                { $unset: ["onSiteOrder", "receiptOrder"] },
            ],
            byBucket: [{ $group: { _id: "$bucket", count: { $sum: 1 } } }],
        } },
        // The facet emits a summary even for an empty collection. Return the same command clock used above.
        { $set: { observationTime } },
    ];
}
