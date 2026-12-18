import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { POST as jobAction } from "@/app/api/jobs/[id]/actions/route";
import { GET as jobGet } from "@/app/api/jobs/[id]/route";
import { GET as jobsList, POST as jobsCreate } from "@/app/api/jobs/route";
import { GET as trackGet } from "@/app/api/public/track/[token]/route";
import { POST as trackDecision } from "@/app/api/public/track/[token]/decision/route";
import { POST as claimNext } from "@/app/api/jobs/claim-next/route";
import { MASTER_WIP_LIMIT } from "@/config/repair";
import * as repairService from "@/lib/repair/service";
import { sendSMS } from "@/lib/sms";
import AuditLog from "@/models/auditLog";
import JobEvent from "@/models/jobEvent";
import Notification from "@/models/notification";
import ServiceJob from "@/models/serviceJob";
import { jsonRequest, makeCast, params, photoCreationRequest, PHONES, signInAs, type TestUser } from "../helpers";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn(async () => ({ provider: "mock", messageId: "m" })) }));

const NOW = new Date("2026-03-04T10:00:00.123Z");
const START = { action: "start_bench" };
const reassign = { action: "assign", masterPhone: PHONES.master2 };
const findings = { action: "submit_findings", diagnosis: "Знос насоса" };
const cancel = { action: "cancel", reason: "Скасовано менеджером" };
let cast: Awaited<ReturnType<typeof makeCast>>;

beforeEach(async () => {
    cast = await makeCast();
    vi.mocked(sendSMS).mockClear();
});
afterEach(() => {
    vi.restoreAllMocks();
});

async function json(res: Response) {
    return { status: res.status, body: await res.json() };
}

function post(id: string, body: Record<string, unknown> = START) {
    return jobAction(jsonRequest(`/api/jobs/${id}/actions`, "POST", body) as NextRequest, params({ id })).then(json);
}

async function act(user: TestUser | null, id: string, body: Record<string, unknown> = START) {
    await signInAs(user);
    return post(id, body);
}

async function intake() {
    await signInAs(cast.manager);
    const res = await json(await jobsCreate(photoCreationRequest("/api/jobs", {
        name: cast.client.name, phoneNumber: PHONES.client, description: "Кавомашина не заварює каву", device: { brand: "Saeco", model: "Xelsis" },
    }) as NextRequest));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return { id: res.body.id as string, token: res.body.publicToken as string };
}

async function assigned() {
    const job = await intake();
    expect((await act(cast.master, job.id, { action: "claim" })).status).toBe(200);
    return job;
}

function detail(id: string) {
    return jobGet(jsonRequest(`/api/jobs/${id}`, "GET") as NextRequest, params({ id })).then(json);
}

async function customerViews({ id, token }: { id: string; token: string }) {
    const tracking = await json(await trackGet(jsonRequest(`/api/public/track/${token}`, "GET") as NextRequest, params({ token })));
    await signInAs(cast.client);
    const client = await detail(id);
    const list = await json(await jobsList(jsonRequest("/api/jobs", "GET") as NextRequest));
    expect([tracking.status, client.status, list.status]).toEqual([200, 200, 200]);
    return { tracking: tracking.body, client: client.body, list: list.body };
}

describe("diagnostic bench start", () => {
    it("records one server-timed internal event without touching the public or client views", async () => {
        // Freeze only the service clock; replacing global Date changes how BSON encodes dates.
        const { performAction, listJobs } = repairService;
        vi.spyOn(repairService, "performAction").mockImplementation((id, input, actor) => performAction(id, input, actor, input.action === START.action ? NOW : undefined));
        vi.spyOn(repairService, "listJobs").mockImplementation((actor, query) => listJobs(actor, query, NOW));
        const job = await assigned();
        const { id } = job;
        const previousUpdate = new Date("2026-03-04T09:55:00.000Z");
        await ServiceJob.findByIdAndUpdate(id, { updatedAt: previousUpdate }, { timestamps: false });
        const before = await ServiceJob.findById(id).lean().orFail();
        expect(before.updatedAt).toEqual(previousUpdate);
        expect(before.benchStartedAt).toBeUndefined();
        const notifications = await Notification.find({}).lean();
        const customerBefore = await customerViews(job);
        expect(customerBefore.tracking.timeline.at(-1).label).toBe("Майстер приступив до діагностики");
        expect(customerBefore.client.actions).toEqual([]);
        const started = await act(cast.master, id, { ...START, benchStartedAt: previousUpdate.toISOString(), assignedMaster: PHONES.master2 });
        expect(started.status, JSON.stringify(started.body)).toBe(200);
        expect(started.body).toMatchObject({ status: "diagnosing", benchStartedAt: NOW.toISOString(), updatedAt: previousUpdate.toISOString() });
        expect(started.body.actions).not.toContain("start_bench");
        expect(started.body.timeline).toContainEqual(expect.objectContaining({ kind: "start_bench", byName: cast.master.name, public: false }));

        const stored = await ServiceJob.findById(id).lean().orFail();
        expect(stored).toEqual({ ...before, benchStartedAt: NOW, version: before.version + 1 });
        const events = await JobEvent.find({ jobId: id, kind: "start_bench" }).lean();
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({ at: stored.benchStartedAt, fromStatus: "diagnosing", toStatus: "diagnosing", byPhone: PHONES.master, byName: cast.master.name, byRole: "master", publicLabel: null });
        const audit = await AuditLog.find({ entityId: id, action: "repair.start_bench" }).lean();
        expect(audit).toHaveLength(1);
        expect(audit[0]).toMatchObject({ userPhone: PHONES.master });
        expect(await Notification.find({}).lean()).toEqual(notifications);
        expect(sendSMS).not.toHaveBeenCalled();
        const customerAfter = await customerViews(job);
        expect(customerAfter).toEqual(customerBefore);
        expect(customerAfter.tracking).not.toHaveProperty("benchStartedAt");
        expect(customerAfter.client).not.toHaveProperty("benchStartedAt");
        expect(customerAfter.list.items).toHaveLength(1);
        expect(customerAfter.list.items[0]).not.toHaveProperty("benchStartedAt");
    });

    it.each(["missing", "null"] as const)("starts a legacy job with %s diagnosis without changing customer views", async (legacy) => {
        const job = await assigned();
        const { id } = job;
        const { _id } = await ServiceJob.findById(id).lean().orFail();
        await ServiceJob.collection.updateOne({ _id }, legacy === "missing"
            ? { $unset: { diagnosis: "" } }
            : { $set: { diagnosis: null } });
        expect((await ServiceJob.findById(id).lean().orFail()).diagnosis).toBe(legacy === "missing" ? undefined : null);
        await signInAs(cast.master);
        const awaiting = await detail(id);
        expect(awaiting.status, JSON.stringify(awaiting.body)).toBe(200);
        expect(awaiting.body.actions).toContain("start_bench");
        const customerBefore = await customerViews(job);
        const started = await act(cast.master, id);
        expect(started.status, JSON.stringify(started.body)).toBe(200);
        expect(started.body.actions).not.toContain("start_bench");
        expect(await JobEvent.countDocuments({ jobId: id, kind: "start_bench" })).toBe(1);
        expect(await customerViews(job)).toEqual(customerBefore);
    });

    it("uses the existing session guards and requires the actual assigned workshop actor", async () => {
        const { id, token } = await assigned();
        for (const [user, status] of [[null, 401], [cast.client, 403], [cast.manager, 403], [cast.master2, 404]] as const) {
            expect((await act(user, id)).status, user?.role).toBe(status);
        }
        // An admin can see another master's job via front scope, but cannot start on behalf of its owner.
        expect(await act(cast.admin, id)).toMatchObject({ status: 403, body: { code: "not_assigned" } });
        const stillVisible = await detail(id);
        expect(stillVisible.status).toBe(200);
        expect(stillVisible.body.actions).not.toContain("start_bench");
        expect(stillVisible.body.actions).toContain("assign");
        const tokenPath = `/api/public/track/${token}/decision`;
        expect((await trackDecision(jsonRequest(tokenPath, "POST", { decision: "start_bench", version: 1 }) as NextRequest, params({ token }))).status).toBe(400);
        expect(await JobEvent.countDocuments({ jobId: id, kind: "start_bench" })).toBe(0);
        expect((await act(cast.manager, id, { action: "assign", masterPhone: PHONES.admin })).status).toBe(200);
        expect((await act(cast.admin, id)).status).toBe(200);
        expect(await JobEvent.findOne({ jobId: id, kind: "start_bench" }).lean()).toMatchObject({ byPhone: PHONES.admin, byRole: "admin" });
    });

    it("starts exactly once under simultaneous confirmations", async () => {
        const { id } = await assigned();
        const before = await ServiceJob.findById(id).lean().orFail();
        await signInAs(cast.master);
        const results = await Promise.all([post(id), post(id)]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
        expect(["conflict", "bench_already_started"]).toContain(results.find((r) => r.status === 409)?.body.code);
        const job = await ServiceJob.findById(id).lean().orFail();
        expect(job.version).toBe(before.version + 1);
        const events = await JobEvent.find({ jobId: id, kind: "start_bench" }).lean();
        expect(events).toHaveLength(1);
        expect(events[0].at).toEqual(job.benchStartedAt);
        expect(await AuditLog.countDocuments({ entityId: id, action: "repair.start_bench" })).toBe(1);
        expect(await post(id)).toMatchObject({ status: 409, body: { code: "bench_already_started" } });
    });

    it.each([
        ["reassignment", "manager", reassign],
        ["findings", "master", findings],
        ["cancellation", "manager", cancel],
    ] as const)("rejects a stale bench write when %s wins the CAS", async (transition, who, body) => {
        const { id } = await assigned();
        const collection = ServiceJob.collection;
        const update = collection.findOneAndUpdate.bind(collection);
        let notifyWrite!: () => void;
        let resumeWrite!: () => void;
        const arrived = new Promise<void>((resolve) => { notifyWrite = resolve; });
        const resume = new Promise<void>((resolve) => { resumeWrite = resolve; });
        // Suspend just before MongoDB executes the bench CAS, after visibility and rule checks.
        vi.spyOn(collection, "findOneAndUpdate").mockImplementationOnce(async (...args) => {
            notifyWrite();
            await resume;
            return update(...args);
        });
        const stale = act(cast.master, id);
        try {
            expect(await Promise.race([arrived.then(() => "at CAS"), stale])).toBe("at CAS");
            expect((await act(cast[who], id, body)).status).toBe(200);
        } finally {
            resumeWrite();
            await stale;
        }
        expect(await stale).toMatchObject({ status: 409, body: { code: "conflict" } });
        expect((await ServiceJob.findById(id).lean().orFail()).benchStartedAt).toBeUndefined();
        expect(await JobEvent.countDocuments({ jobId: id, kind: "start_bench" })).toBe(0);
        if (transition === "reassignment") {
            expect((await act(cast.master, id)).status).toBe(404);
            expect((await act(cast.master2, id)).status).toBe(200);
            expect(await JobEvent.findOne({ jobId: id, kind: "start_bench" }).lean()).toMatchObject({ byPhone: PHONES.master2 });
        }
    });

    it("retains the original actor and first time through reassignment and cancellation undo", async () => {
        const { id } = await assigned();
        const started = await act(cast.master, id);
        expect(started.status).toBe(200);
        expect((await act(cast.manager, id, reassign)).status).toBe(200);
        expect((await act(cast.manager, id, cancel)).status).toBe(200);
        expect((await act(cast.admin, id, { action: "undo_cancel" })).status).toBe(200);
        expect(await act(cast.master2, id)).toMatchObject({ status: 409, body: { code: "bench_already_started" } });
        const replacement = await detail(id);
        expect(replacement.body).toMatchObject({ assignedMasterName: cast.master2.name, benchStartedAt: started.body.benchStartedAt });
        expect(replacement.body.timeline.filter((event: { kind: string }) => event.kind === "start_bench")).toEqual([
            expect.objectContaining({ byName: cast.master.name, at: started.body.benchStartedAt }),
        ]);
    });

    it("rolls back milestone and version if appending the event fails", async () => {
        const { id } = await assigned();
        const before = await ServiceJob.findById(id).lean().orFail();
        const failure = vi.spyOn(JobEvent, "create").mockRejectedValueOnce(new Error("bench event storage failure"));
        expect((await act(cast.master, id)).status).toBe(500);
        expect(failure).toHaveBeenCalledTimes(1);
        expect(await ServiceJob.findById(id).lean().orFail()).toEqual(before);
        expect(await JobEvent.countDocuments({ jobId: id, kind: "start_bench" })).toBe(0);
        expect(await AuditLog.countDocuments({ entityId: id, action: "repair.start_bench" })).toBe(0);
        expect((await act(cast.master, id)).status).toBe(200);
    });

    it("keeps claim-next and assignment separate from start, even with multiple jobs at the WIP cap", async () => {
        const claimed = await intake();
        await signInAs(cast.master);
        expect((await claimNext(jsonRequest("/api/jobs/claim-next", "POST", {}) as NextRequest)).status).toBe(200);
        const { id } = await intake();
        expect((await act(cast.manager, id, { action: "assign", masterPhone: PHONES.master })).status).toBe(200);
        expect((await ServiceJob.findById(claimed.id).lean().orFail()).benchStartedAt).toBeUndefined();
        expect((await ServiceJob.findById(id).lean().orFail()).benchStartedAt).toBeUndefined();
        expect(await JobEvent.countDocuments({ kind: "start_bench" })).toBe(0);
        // Exercise a legacy explicit null as well as a missing field.
        await ServiceJob.updateOne({ _id: id }, { $set: { benchStartedAt: null } });
        for (let n = 2; n < MASTER_WIP_LIMIT; n++) {
            const next = await intake();
            expect((await act(cast.manager, next.id, { action: "assign", masterPhone: PHONES.master })).status).toBe(200);
        }
        expect(await repairService.countActiveFor(PHONES.master)).toBe(MASTER_WIP_LIMIT);
        await signInAs(cast.master);
        const awaiting = await detail(id);
        expect(awaiting.body.benchStartedAt).toBeNull();
        expect(awaiting.body.actions).toContain("start_bench");
        expect((await Promise.all([post(claimed.id), post(id)])).map((r) => r.status)).toEqual([200, 200]);
        expect(await repairService.countActiveFor(PHONES.master)).toBe(MASTER_WIP_LIMIT);
    });

    it("lets historical jobs take the findings, quote, consent and repair path without a bench marker", async () => {
        const { id } = await assigned();
        expect((await act(cast.master, id, findings)).status).toBe(200);
        expect(await act(cast.master, id)).toMatchObject({ status: 409, body: { code: "findings_already_recorded" } });
        expect((await detail(id)).body.actions).not.toContain("start_bench");
        expect((await act(cast.manager, id, { action: "issue_quote", lines: [{ kind: "labour", label: "Заміна насоса", unitKop: 45000, quantity: 1 }] })).status).toBe(200);
        expect((await act(cast.client, id, { action: "approve_quote", version: 1 })).status).toBe(200);
        expect((await act(cast.master, id, { action: "start_repair" })).status).toBe(200);
        const job = await ServiceJob.findById(id).lean().orFail();
        expect(job.benchStartedAt).toBeUndefined();
        expect(job.repairStartedAt).toBeInstanceOf(Date);
        expect(job.status).toBe("in_repair");
    });
});
