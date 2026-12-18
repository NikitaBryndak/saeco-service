import { describe, it, expect, beforeEach } from "vitest";
import ServiceJob from "@/models/serviceJob";
import { BALL_FILTERS, focusFilter, sortSpec } from "@/lib/repair/filters";
import { ballWith, isOverdue, needsFollowUp } from "@/lib/repair/flow";
import { REPAIR_STATUSES } from "@/config/repair";
import type { RepairActor } from "@/lib/repair/rules";

const NOW = new Date("2026-03-10T12:00:00Z");
const actor = (scopes: string[]): RepairActor => ({ phone: "+380670000004", name: "X", role: "x", scopes });

let n = 0;
async function make(over: Record<string, unknown>) {
    n++;
    return ServiceJob.create({
        number: `R-T${n}`, publicToken: String(n).padStart(32, "0"), clientName: "Клієнт", clientPhone: "+380670000006", description: "опис несправності",
        status: "pool", ...over,
    });
}

beforeEach(() => {
    n = 0;
});

describe("Mongo ball filters mirror the pure ballWith (every combination)", () => {
    it("agrees for every status × assigned × diagnosis × cancelled", async () => {
        const docs: Array<{ id: string; flow: { status: (typeof REPAIR_STATUSES)[number]; assignedMaster: string | null; cancelled: boolean; hasDiagnosis: boolean } }> = [];
        for (const status of REPAIR_STATUSES) {
            for (const assigned of [null, "+380670000004"]) {
                for (const diagnosis of ["", "Знос помпи"]) {
                    for (const cancelled of [false, true]) {
                        const doc = await make({ status, assignedMaster: assigned, diagnosis, cancellation: cancelled ? { kind: "manager", reason: "x", at: NOW, by: "+380670000002", byName: "M" } : null });
                        docs.push({ id: String(doc._id), flow: { status, assignedMaster: assigned, cancelled, hasDiagnosis: diagnosis.length > 0 } });
                    }
                }
            }
        }
        for (const ball of ["manager", "workshop", "client"] as const) {
            const fromMongo = new Set((await ServiceJob.find(BALL_FILTERS[ball]).lean()).map((d) => String(d._id)));
            const fromPure = new Set(docs.filter((d) => ballWith(d.flow) === ball).map((d) => d.id));
            expect(fromMongo, ball).toEqual(fromPure);
        }
        // and no job is in two balls
        const all = await Promise.all((["manager", "workshop", "client"] as const).map(async (b) => (await ServiceJob.find(BALL_FILTERS[b]).lean()).map((d) => String(d._id))));
        expect(new Set(all.flat()).size).toBe(all.flat().length);
    });

    it("returns a rejected write-up to the assigned technician even after diagnosis", async () => {
        const doc = await make({
            status: "diagnosing", assignedMaster: "+380670000004", diagnosis: "Знос помпи",
            repairWriteup: { from: "diagnosing", lines: [{ kind: "work", title: "Заміна помпи", qty: 1, unitPriceKop: 50000 }], totalKop: 50000, discountKop: 0 },
        });
        expect(await ServiceJob.exists({ _id: doc._id, ...BALL_FILTERS.workshop })).not.toBeNull();
        expect(await ServiceJob.exists({ _id: doc._id, ...BALL_FILTERS.manager })).toBeNull();
        expect(ballWith({ status: "diagnosing", assignedMaster: "+380670000004", cancelled: false, hasDiagnosis: true, hasWriteup: true })).toBe("workshop");
    });

    it("a job with a missing diagnosis field is treated as undiagnosed", async () => {
        const doc = await make({ status: "diagnosing", assignedMaster: "+380670000004" });
        await ServiceJob.collection.updateOne({ _id: doc._id }, { $unset: { diagnosis: "" } });
        expect((await ServiceJob.find(BALL_FILTERS.workshop).lean()).map((d) => String(d._id))).toContain(String(doc._id));
        expect((await ServiceJob.find(BALL_FILTERS.manager).lean()).map((d) => String(d._id))).not.toContain(String(doc._id));
    });
});

describe("focus filters", () => {
    const front = actor(["front-jobs"]);

    it("action = the ball of the caller's scopes (a client sees quote-to-decide and ready-to-collect)", async () => {
        for (const status of REPAIR_STATUSES) await make({ status, assignedMaster: "+380670000004", diagnosis: "d" });
        const names = async (a: RepairActor) => (await ServiceJob.find(focusFilter("action", a, NOW)!).lean()).map((d) => d.status).sort();
        expect(await names(front)).toEqual(["diagnosing", "paid", "pool", "qa", "waiting_parts"].sort());
        expect(await names(actor(["workshop-queue"]))).toEqual(["approved", "in_repair", "received"].sort()); // diagnosing has a diagnosis here → manager's
        expect(await names(actor(["my-orders"]))).toEqual(["quoted", "ready"]);
        expect((await names(actor(["front-jobs", "workshop-queue"]))).length).toBe(8); // union
        expect(focusFilter("action", actor([]), NOW)).toBeNull();
        // a staff member who also holds the client scope is not shown the client's queue
        expect(await names(actor(["front-jobs", "my-orders"]))).toEqual(await names(front));
    });

    it("overdue / followup / unassigned / urgent agree with the pure helpers", async () => {
        const day = 86_400_000;
        const cases = [
            { status: "in_repair", slaDueAt: new Date(NOW.getTime() - 1000), urgency: "urgent" },
            { status: "in_repair", slaDueAt: new Date(NOW.getTime() + day), urgency: "urgent" },
            { status: "ready", slaDueAt: new Date(NOW.getTime() - day), urgency: "urgent" },
            { status: "quoted", slaDueAt: null, urgency: "normal" },
            { status: "closed", slaDueAt: new Date(NOW.getTime() - day), urgency: "urgent" },
            { status: "received", slaDueAt: null, urgency: "normal" },
            { status: "received", assignedMaster: "+380670000004", slaDueAt: null, urgency: "normal" },
        ];
        const docs = [];
        for (const c of cases) docs.push(await make({ ...c }));
        // age the quoted one past the follow-up window (updatedAt is managed by mongoose)
        await ServiceJob.collection.updateOne({ _id: docs[3]._id }, { $set: { updatedAt: new Date(NOW.getTime() - 25 * 3_600_000) } });
        const all = await ServiceJob.find().lean();
        const ids = async (f: "overdue" | "followup" | "unassigned" | "urgent") => new Set((await ServiceJob.find(focusFilter(f, front, NOW)!).lean()).map((d) => String(d._id)));
        const aging = (d: (typeof all)[number]) => ({ status: d.status, urgency: d.urgency, updatedAt: d.updatedAt, slaDueAt: d.slaDueAt ?? null, cancelled: !!d.cancellation });
        expect(await ids("overdue")).toEqual(new Set(all.filter((d) => isOverdue(aging(d), NOW)).map((d) => String(d._id))));
        expect(await ids("followup")).toEqual(new Set(all.filter((d) => needsFollowUp(aging(d), NOW)).map((d) => String(d._id))));
        expect((await ids("overdue")).size).toBe(1);
        expect((await ids("followup")).size).toBe(1);
        expect((await ids("unassigned")).size).toBe(1);
        expect((await ids("urgent")).size).toBe(3); // live urgent jobs: two in_repair + one ready; the closed one is excluded
    });

    it("cancelled jobs appear in no focus", async () => {
        await make({ status: "received", urgency: "urgent", slaDueAt: new Date(NOW.getTime() - 1000), cancellation: { kind: "manager", reason: "x", at: NOW, by: "m", byName: "M" } });
        for (const f of ["action", "urgent", "overdue", "unassigned", "followup"] as const) {
            expect(await ServiceJob.countDocuments(focusFilter(f, actor(["front-jobs", "workshop-queue"]), NOW)!), f).toBe(0);
        }
    });
});

describe("sortSpec", () => {
    it("urgent sorts urgent before normal, then longest-waiting first", async () => {
        const a = await make({ urgency: "normal" });
        const b = await make({ urgency: "urgent" });
        const c = await make({ urgency: "urgent" });
        await ServiceJob.collection.updateOne({ _id: b._id }, { $set: { updatedAt: new Date("2026-03-01T00:00:00Z") } });
        await ServiceJob.collection.updateOne({ _id: c._id }, { $set: { updatedAt: new Date("2026-03-05T00:00:00Z") } });
        await ServiceJob.collection.updateOne({ _id: a._id }, { $set: { updatedAt: new Date("2026-02-01T00:00:00Z") } });
        const order = (await ServiceJob.find().sort(sortSpec("urgent")).lean()).map((d) => String(d._id));
        expect(order).toEqual([String(b._id), String(c._id), String(a._id)]);
        expect((await ServiceJob.find().sort(sortSpec("oldest")).lean())[0]._id).toEqual(a._id);
        expect((await ServiceJob.find().sort(sortSpec("updated")).lean())[0]._id).toEqual(c._id);
    });
});
