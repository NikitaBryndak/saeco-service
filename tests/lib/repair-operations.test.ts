import { expect, it, vi } from "vitest";
import { Types } from "mongoose";
import { JOB_SOURCES, REPAIR_STATUSES } from "@/config/repair";
import { listDirectorOperations } from "@/lib/repair/operations";
import ServiceJob from "@/models/serviceJob";

const actor = { scopes: ["director-ops"] };
const now = new Date("2026-03-30T21:01:00Z"); // just after Kyiv midnight, during DST
const receipt = new Date("2026-03-27T21:59:00Z"); // just before Kyiv midnight, before DST
const bench = new Date("2026-03-28T12:00:00Z");
const later = new Date("2026-03-29T12:00:00Z");
const future = new Date(now.getTime() + 1);
const assigned = { assignedMaster: "+380000000001", assignedMasterName: "private-assignee" };
const cancellation = { kind: "declined", by: "+380000000002", reason: "private-reason", at: later };

async function fixtures(rows: Record<string, unknown>[]) {
    const entries = rows.map((row, i) => ({
        _id: new Types.ObjectId((i + 1).toString(16).padStart(24, "0")), number: `R-${(i + 1).toString().padStart(6, "0")}`,
        publicToken: `private-token-${i}`, clientName: "private-client", clientPhone: "private-phone", description: "private-description",
        source: "walk_in", receivedAt: receipt, urgency: "normal", device: { brand: "Saeco", model: "Xelsis", serial: "private-serial" },
        ...row,
    }));
    // Raw BSON deliberately bypasses Mongoose validation to exercise malformed historical documents.
    await ServiceJob.db.db!.collection(ServiceJob.collection.name).insertMany([...entries].reverse());
    return entries;
}

it("classifies custody and queue partitions in Mongo and reconciles every bucket and view against the same classifier", async () => {
    const cases = [
        ["enquiry", { status: "pool", receivedAt: null, source: "phone" }],
        ["awaiting_assignment", { status: "received", source: "web" }],
        ["awaiting_bench", { status: "received", ...assigned }],
        ["needs_assignment", { status: "diagnosing", assignedMaster: " \t" }],
        ["bench_not_recorded", { status: "diagnosing", ...assigned, diagnosis: " \u00A0\t" }],
        ["bench_recorded", { status: "diagnosing", ...assigned, benchStartedAt: bench }],
        ["waiting_quote", { status: "diagnosing", ...assigned, benchStartedAt: bench, diagnosis: "private-findings" }],
        ["waiting_client", { status: "quoted" }],
        ["waiting_repair_start", { status: "approved" }],
        ["repair", { status: "in_repair", repairStartedAt: later }],
        ["blocked", { status: "waiting_parts" }],
        ["qa", { status: "qa" }],
        ["pending_pickup", { status: "ready" }],
        ["pending_pickup", { status: "paid", paidAt: later }],
        ["archive_handover", { status: "closed", closedAt: later }],
        ["archive_legacy", { status: "closed", receivedAt: null }],
        ["archive_enquiry", { status: "pool", receivedAt: null, cancellation }],
        ["custody_unresolved", { status: "received", receivedAt: null, cancellation }],
        ["custody_unresolved", { status: "pool", cancellation }],
        ["custody_unresolved", { status: "closed", cancellation, closedAt: later }],
        ["verify_intake", { status: "pool" }],
        ["verify_intake", { status: "received", source: "phone", receivedBy: "+380000000003" }],
        ["verify_intake", { status: "received", source: "unknown" }],
        ["verify_intake", { status: "received", receivedAt: null }],
        ["verify_intake", { status: "received", receivedAt: "2026-03-27" }],
        ["verify_intake", { status: "received", receivedAt: future }],
        ["verify_intake", { status: "diagnosing", ...assigned, benchStartedAt: future }],
        ["verify_intake", { status: "diagnosing", benchStartedAt: new Date("2026-01-01") }],
        ["verify_intake", { status: "in_repair", benchStartedAt: later, repairStartedAt: bench }],
        ["verify_intake", { status: "received", closedAt: later }],
        ["verify_intake", { status: "closed", closedAt: "invalid" }],
        ["verify_intake", { status: "closed", closedAt: future }],
        ["verify_intake", { status: "closed", paidAt: later, closedAt: bench }],
        ["verify_intake", { status: "closed", receivedAt: "invalid" }],
        ["verify_intake", { status: "pool", receivedAt: null, benchStartedAt: bench }],
        ["verify_intake", { status: "private-status", urgency: "private-urgency" }],
    ] as const;
    const entries = await fixtures(cases.map(([, row]) => row));
    const read = (query: unknown = {}) => listDirectorOperations(query, actor, now);
    const all = await read({ limit: 50 });
    expect(all.asOf).toBe(now.toISOString());
    expect(all.total).toBe(cases.length);
    for (const [i, [bucket]] of cases.entries()) expect(all.items.find((item) => item.id === entries[i]._id.toHexString())?.bucket, `case ${i}`).toBe(bucket);
    expect(all.counts).toMatchObject({ total: cases.length, knownOnSite: 13, unresolved: 19, byView: { all: cases.length, in_work: 10, written_up: 1, archive: 3, verify: 19 } });
    expect(all.items.filter((row) => row.custody === "on_site")).toHaveLength(all.counts.knownOnSite);
    expect(all.items.filter((row) => row.custody === "unresolved")).toHaveLength(all.counts.unresolved);
    expect(all.counts.total).toBe(Object.values(all.counts.byBucket).reduce((a, b) => a + b, 0));
    for (const [bucket, count] of Object.entries(all.counts.byBucket)) {
        const result = await read({ bucket, limit: 50 });
        expect(result.counts).toEqual(all.counts);
        expect(result.total).toBe(count);
        expect(result.items).toEqual(all.items.filter((row) => row.bucket === bucket));
    }
    for (const [view, count] of Object.entries(all.counts.byView)) {
        const result = await read({ view, limit: 50 });
        expect(result.counts).toEqual(all.counts);
        expect(result.total).toBe(count);
        expect(result.items).toHaveLength(count);
    }
    expect((await read({ view: "archive", bucket: "pending_pickup" })).total).toBe(0);
    expect(all.items.find((row) => row.bucket === "bench_recorded")).toMatchObject({ benchStartedAt: bench.toISOString(), intakeAge: { days: 4, tone: "amber" } });
    expect(all.items.find((row) => row.status === "paid")).toMatchObject({ bucket: "pending_pickup", custody: "on_site", closedAt: null });
    expect(all.items.find((row) => row.bucket === "archive_handover")).toMatchObject({ custody: "handover_recorded", closedAt: later.toISOString(), intakeAge: null });
    expect(all.items.find((row) => row.bucket === "archive_legacy")).toMatchObject({ custody: "closure_unverified", closedAt: null });
    expect(all.items.find((row) => row.status === null)).toMatchObject({ urgency: null, receivedAt: null, intakeAge: null });
    expect(JSON.stringify(all)).not.toMatch(/private-|38000000/);
});

it("bounds the Mongo page and uses receipt order with a stable id tie-break, even across pages", async () => {
    const entries = await fixtures(Array.from({ length: 58 }, (_, i) => ({ status: "received", receivedAt: i === 57 ? bench : receipt })));
    const aggregate = vi.spyOn(ServiceJob, "aggregate");
    try {
        const page = await listDirectorOperations({ limit: 50 }, actor, now);
        const next = await listDirectorOperations({ page: 2, limit: 50 }, actor, now);
        const empty = await listDirectorOperations({ page: 100, limit: 50 }, actor, now);
        expect(aggregate).toHaveBeenCalledTimes(3);
        expect(aggregate.mock.results[2].value.options).toMatchObject({
            readConcern: { level: "snapshot" }, maxTimeMS: 3_000, allowDiskUse: false,
        });
        expect(page.items).toHaveLength(50);
        expect(next.items).toHaveLength(8);
        expect([...page.items, ...next.items].map((row) => row.id)).toEqual(entries.map(({ _id }) => _id.toHexString()));
        expect(empty).toMatchObject({ asOf: now.toISOString(), total: 58, items: [], counts: { total: 58, knownOnSite: 58, unresolved: 0 } });
    } finally {
        aggregate.mockRestore();
    }
});

it("returns a Mongo observation clock and zero bucket counts for an empty collection", async () => {
    const db = ServiceJob.db.db!;
    const { localTime: before } = await db.command({ hello: 1 }) as { localTime: Date };
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
        vi.setSystemTime(before.getTime() - 86_400_000);
        const empty = await listDirectorOperations({}, actor);
        const { localTime: after } = await db.command({ hello: 1 }) as { localTime: Date };
        expect(Date.parse(empty.asOf)).toBeGreaterThanOrEqual(before.getTime());
        expect(Date.parse(empty.asOf)).toBeLessThanOrEqual(after.getTime());
        expect(empty).toMatchObject({ total: 0, items: [], counts: { total: 0, knownOnSite: 0, unresolved: 0 } });
        expect(Object.values(empty.counts.byBucket)).not.toContain(undefined);
        expect(Object.values(empty.counts.byBucket).every((count) => count === 0)).toBe(true);
    } finally {
        vi.useRealTimers();
    }
});

it("uses the fixed observation for intake age on both sides of Kyiv midnight", async () => {
    await fixtures([{ status: "received", receivedAt: bench }]);
    const before = new Date("2026-03-30T20:59:59.999Z");
    const after = new Date("2026-03-30T21:00:00.000Z");
    expect(await listDirectorOperations({}, actor, before)).toMatchObject({
        asOf: before.toISOString(), items: [{ intakeAge: { days: 2, tone: "normal" } }],
    });
    expect(await listDirectorOperations({}, actor, after)).toMatchObject({
        asOf: after.toISOString(), items: [{ intakeAge: { days: 3, tone: "amber" } }],
    });
});

it("returns only canonical brands and no free-text models from device labels", async () => {
    await fixtures([
        { status: "received", number: "+380****0001", device: { brand: "name@example.com", model: "(202) 555-0101" } },
        { status: "received", device: { brand: { private: "phone" }, model: "A".repeat(6400) } },
        { status: "pool", receivedAt: null, source: "web", device: { brand: "Sample Person", model: "Example Lane 7" } },
        { status: "pool", receivedAt: null, source: "web", device: { brand: "Saeco Atelier", model: "Saeco" } },
    ]);
    const aggregate = vi.spyOn(ServiceJob, "aggregate");
    try {
        const page = await listDirectorOperations({}, actor, now);
        expect(page.items.map(({ ticket, brand, model }) => ({ ticket, brand, model }))).toEqual([
            { ticket: null, brand: null, model: null }, { ticket: "R-000002", brand: null, model: null },
            { ticket: "R-000003", brand: null, model: null }, { ticket: "R-000004", brand: null, model: null },
        ]);
        expect(JSON.stringify(aggregate.mock.calls[0][0])).not.toContain("$device.model");
    } finally {
        aggregate.mockRestore();
    }
});

it("never includes cancelled, phone-only, or invalid-receipt records in the known physical count across stages", async () => {
    const cases = REPAIR_STATUSES.flatMap((status) => JOB_SOURCES.flatMap((source) => (
        [null, receipt, future, "bad date"].flatMap((receivedAt) => [null, cancellation].map((cancelled) => ({
            status, source, receivedAt, cancellation: cancelled,
        })))
    )));
    const entries = await fixtures(cases);
    const expected = entries.filter((_, i) => {
        const row = cases[i];
        return row.status !== "pool" && row.status !== "closed" && row.cancellation === null
            && row.source !== "phone" && row.receivedAt === receipt;
    });
    const all = await listDirectorOperations({ limit: 1 }, actor, now);
    expect(all.counts.knownOnSite).toBe(expected.length);
    expect(all.total).toBe(cases.length);
    const page = await listDirectorOperations({ limit: 50 }, actor, now);
    expect(page.items.filter((row) => row.custody === "on_site").map(({ id }) => id)).toEqual(expected.map(({ _id }) => _id.toHexString()));
});
