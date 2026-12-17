import { Types } from "mongoose";
import { DIRECTOR_SCOPE } from "@/config/access";
import type { RepairStatus, Urgency } from "@/config/repair";
import type { RepairActor } from "@/lib/repair/rules";
import { connectToDatabase } from "@/lib/mongodb";
import { physicalIntakeAge, type IntakeAge } from "@/lib/repair/flow";
import {
    custodyFor, OPERATION_BUCKETS, OPERATION_VIEWS, operationsPipeline, operationsQuerySchema, VIEW_BUCKETS,
    type OperationBucket, type OperationCustody,
} from "@/lib/repair/operation-filters";
import { RepairError } from "@/lib/repair/service";
import ServiceJob from "@/models/serviceJob";

export interface DirectorOperation {
    id: string | null;
    ticket: string | null;
    brand: string | null;
    model: string | null;
    status: RepairStatus | null;
    urgency: Urgency | null;
    bucket: OperationBucket;
    custody: OperationCustody;
    assigned: boolean;
    receivedAt: string | null;
    benchStartedAt: string | null;
    repairStartedAt: string | null;
    closedAt: string | null;
    intakeAge: IntakeAge | null;
}

export interface DirectorOperations {
    asOf: string;
    page: number;
    limit: number;
    total: number;
    items: DirectorOperation[];
    counts: {
        total: number;
        knownOnSite: number;
        unresolved: number;
        byBucket: Record<OperationBucket, number>;
        byView: Record<typeof OPERATION_VIEWS[number], number>;
    };
}

type DateField = "receivedAt" | "benchStartedAt" | "repairStartedAt" | "closedAt";
type ProjectedRow = Pick<DirectorOperation, "ticket" | "brand" | "status" | "urgency" | "bucket" | "assigned">
    & Record<DateField, Date | null> & { _id: unknown };
interface FacetResult { items: ProjectedRow[]; byBucket: { _id: OperationBucket; count: number }[]; observationTime: Date }

function toOperation(row: ProjectedRow, now: Date): DirectorOperation {
    const custody = custodyFor(row.bucket);
    const live = custody === "on_site";
    return {
        id: row._id instanceof Types.ObjectId ? row._id.toHexString() : null,
        ticket: row.ticket && /^R-[0-9]{6,16}$/.test(row.ticket) ? row.ticket : null,
        brand: row.brand,
        model: null, // No trusted model vocabulary yet; keep the nullable DTO field.
        status: row.status,
        urgency: row.urgency,
        bucket: row.bucket,
        custody,
        assigned: row.assigned,
        receivedAt: live ? row.receivedAt?.toISOString() ?? null : null,
        benchStartedAt: live ? row.benchStartedAt?.toISOString() ?? null : null,
        repairStartedAt: live ? row.repairStartedAt?.toISOString() ?? null : null,
        closedAt: custody === "handover_recorded" ? row.closedAt?.toISOString() ?? null : null,
        intakeAge: live && row.status
            ? physicalIntakeAge({ status: row.status, cancelled: false, receivedAt: row.receivedAt }, now) : null,
    };
}

export async function listDirectorOperations(
    input: unknown, actor: Pick<RepairActor, "scopes" | "via">, fixtureTime?: Date,
): Promise<DirectorOperations> {
    if (actor.via === "token" || !actor.scopes.includes(DIRECTOR_SCOPE)) {
        throw new RepairError(403, "forbidden", "Недостатньо прав для перегляду черги.");
    }
    const parsed = operationsQuerySchema.safeParse(input);
    if (!parsed.success) throw new RepairError(400, "invalid_query", "Некоректні параметри черги.");
    const query = parsed.data;
    const buckets = VIEW_BUCKETS[query.view].filter((bucket) => !query.bucket || query.bucket === bucket);
    await connectToDatabase();
    const [result] = await ServiceJob.aggregate<FacetResult>(operationsPipeline(query, buckets, fixtureTime))
        .readConcern("snapshot").option({ maxTimeMS: 3_000, allowDiskUse: false }).exec();

    // Only the observation clock, fixed-size bucket summary, and selected page leave Mongo.
    const { observationTime } = result;
    const observed = new Map(result.byBucket.map(({ _id, count }) => [_id, count]));
    const byBucket = Object.fromEntries(OPERATION_BUCKETS.map((bucket) => [bucket, observed.get(bucket) ?? 0])) as DirectorOperations["counts"]["byBucket"];
    const sum = (keys: readonly OperationBucket[]) => keys.reduce((total, bucket) => total + byBucket[bucket], 0);
    const byView = Object.fromEntries(OPERATION_VIEWS.map((view) => [view, sum(VIEW_BUCKETS[view])])) as DirectorOperations["counts"]["byView"];
    const forCustody = (custody: OperationCustody) => OPERATION_BUCKETS.filter((bucket) => custodyFor(bucket) === custody);
    return {
        asOf: observationTime.toISOString(), page: query.page, limit: query.limit, total: sum(buckets),
        counts: { total: byView.all, knownOnSite: sum(forCustody("on_site")), unresolved: sum(forCustody("unresolved")), byBucket, byView },
        items: result.items.map((row) => toOperation(row, observationTime)),
    };
}
