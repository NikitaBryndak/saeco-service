import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn(async () => ({ provider: "mock", messageId: "m" })), resetSmsState: vi.fn() }));
import type { NextRequest } from "next/server";
import { POST as publicRequest } from "@/app/api/public/requests/route";
import { GET as trackGet } from "@/app/api/public/track/[token]/route";
import { GET as jobsList, POST as jobsCreate } from "@/app/api/jobs/route";
import { GET as jobGet } from "@/app/api/jobs/[id]/route";
import { POST as jobAction } from "@/app/api/jobs/[id]/actions/route";
import { GET as notificationsGet } from "@/app/api/notifications/route";
import { POST as notificationsRead } from "@/app/api/notifications/read/route";
import ServiceJob from "@/models/serviceJob";
import JobEvent from "@/models/jobEvent";
import BooksCase from "@/models/booksCase";
import Notification from "@/models/notification";
import AuditLog from "@/models/auditLog";
import User from "@/models/user";
import { performAction } from "@/lib/repair/service";
import { sendSMS } from "@/lib/sms";
import { makeCast, signInAs, jsonRequest, photoCreationRequest, params, actorOf, PHONES, type TestUser } from "../helpers";

let cast: Awaited<ReturnType<typeof makeCast>>;
let ipCounter = 0;
const nextIp = () => `10.0.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;

beforeEach(async () => {
    cast = await makeCast();
    vi.mocked(sendSMS).mockClear();
    ipCounter = 0;
});

const LINES: Array<{ kind: "labour" | "part" | "other"; label: string; quantity: number; unitKop: number }> = [
    { kind: "labour", label: "Заміна насоса", quantity: 1, unitKop: 45000 },
    { kind: "part", label: "Насос Ulka", quantity: 1, unitKop: 120000 },
];

async function json(res: Response) {
    return { status: res.status, body: await res.json() };
}

async function submitRequest(overrides: Record<string, unknown> = {}, ip = nextIp()) {
    const res = await publicRequest(
        jsonRequest("/api/public/requests", "POST", { firstName: "Марія", lastName: "Коваль", phoneNumber: PHONES.client, description: "Кавомашина не заварює каву, шумить", device: { brand: "Saeco", model: "Xelsis" }, ...overrides }, { "x-forwarded-for": ip }) as NextRequest,
    );
    return json(res);
}

async function act(user: TestUser, id: string, body: Record<string, unknown>, headers: Record<string, string> = {}) {
    await signInAs(user);
    return json(await jobAction(jsonRequest(`/api/jobs/${id}/actions`, "POST", body, headers) as NextRequest, params({ id })));
}

async function newPoolJob() {
    const r = await submitRequest();
    expect(r.status).toBe(201);
    const job = await ServiceJob.findOne({ number: r.body.number }).lean();
    return { id: String(job!._id), token: job!.publicToken, number: r.body.number as string };
}

/** Drives a job to the requested point of the happy path using the real HTTP handlers. */
async function advance(id: string, to: "received" | "diagnosing" | "quoted" | "approved" | "in_repair" | "qa" | "ready") {
    const order = ["received", "diagnosing", "quoted", "approved", "in_repair", "qa", "ready"] as const;
    const steps: Record<(typeof order)[number], () => Promise<{ status: number; body: unknown }>> = {
        received: () => act(cast.manager, id, { action: "register", device: { brand: "Saeco", model: "Xelsis" } }),
        diagnosing: () => act(cast.master, id, { action: "claim" }),
        quoted: () => act(cast.manager, id, { action: "issue_quote", lines: LINES, clientNote: "Гарантія 6 місяців" }),
        approved: () => act(cast.client, id, { action: "approve_quote", version: 1 }),
        in_repair: () => act(cast.master, id, { action: "start_repair" }),
        qa: () => act(cast.master, id, { action: "submit_qa", labourMinutes: 50, workNote: "Замінено насос і прокладки" }),
        ready: () => act(cast.admin, id, { action: "qa_accept" }),
    };
    for (const step of order) {
        const r = await steps[step]();
        expect(r.status, `${step}: ${JSON.stringify(r.body)}`).toBe(200);
        if (step === to) return;
    }
}

describe("happy path through the real handlers", () => {
    it("public request → manager → master → quote → client → repair → QA → ready, with a full audit trail", async () => {
        const { id, token } = await newPoolJob();

        await advance(id, "ready");
        const job = (await ServiceJob.findById(id).lean())!;
        expect(job.status).toBe("ready");
        expect(job.assignedMaster).toBe(PHONES.master);
        expect(job.diagnosis).toBe("");
        expect(job.quote).toMatchObject({ version: 1, subtotalKop: 165000, discountPercent: 0, discountKop: 0, totalKop: 165000, approvedVersion: 1, approvalChannel: "portal" });
        expect(job.labourMinutes).toBe(50);
        expect(job.version).toBe(7); // one bump per transition

        const events = await JobEvent.find({ jobId: id }).sort({ at: 1, _id: 1 }).lean();
        expect(events.map((e) => e.kind)).toEqual(["created", "register", "claim", "issue_quote", "approve_quote", "start_repair", "submit_qa", "qa_accept"]);
        expect(events.map((e) => e.toStatus)).toEqual(["pool", "received", "diagnosing", "quoted", "approved", "in_repair", "qa", "ready"]);
        // every event records the real actor, not a client-supplied one
        expect(events.find((e) => e.kind === "claim")).toMatchObject({ byPhone: PHONES.master, byRole: "master" });
        expect(events.find((e) => e.kind === "approve_quote")).toMatchObject({ byPhone: PHONES.client, byRole: "client" });

        const audit = await AuditLog.find({ entityId: id }).lean();
        expect(audit.map((a) => a.action).sort()).toEqual(["repair.approve_quote", "repair.claim", "repair.created", "repair.issue_quote", "repair.qa_accept", "repair.register", "repair.start_repair", "repair.submit_qa"].sort());

        // the public page shows the story, in order, without leaking internals
        const track = await json(await trackGet(jsonRequest(`/api/public/track/${token}`, "GET") as NextRequest, params({ token })));
        expect(track.status).toBe(200);
        expect(track.body.statusLabel).toBe("Готово до видачі");
        expect(track.body.timeline.map((t: { label: string }) => t.label)).toEqual([
            "Заявку отримано", "Пристрій прийнято в сервіс", "Майстер приступив до діагностики", "Кошторис готовий — потрібне ваше рішення", "Кошторис погоджено", "Ремонт розпочато", "Ремонт завершено, проводимо перевірку", "Готово до видачі",
        ]);
    });

    it("keeps ready jobs with pending bank payments in reconciliation when cancellation is attempted", async () => {
        const { id } = await newPoolJob();
        await advance(id, "ready");
        await BooksCase.create({ _id: id, payment: { method: "bank", amountKop: 165000, recordedAt: new Date(), recordedBy: PHONES.admin } });
        const cancelled = await act(cast.manager, id, { action: "cancel", reason: "Клієнт передумав" });
        expect(cancelled.status).toBe(409);
        expect(await ServiceJob.findById(id).lean()).toMatchObject({ status: "ready", cancellation: null, version: 7 });
        expect(await JobEvent.countDocuments({ jobId: id, kind: "cancel" })).toBe(0);
    });

    it("generic actions cannot bypass recorded payment or handover", async () => {
        const { id } = await newPoolJob();
        await advance(id, "ready");
        const books = { phone: "+380670000010", name: "Бухгалтер", role: "accountant", scopes: ["books", "front-jobs"] };
        await expect(performAction(id, { action: "mark_paid" }, books)).rejects.toMatchObject({ status: 403 });
        expect((await act(cast.admin, id, { action: "mark_paid" })).status).toBe(403);
        expect((await ServiceJob.findById(id).lean())?.status).toBe("ready");
        await ServiceJob.updateOne({ _id: id }, { $set: { status: "paid" } });
        expect((await act(cast.manager, id, { action: "close" })).status).toBe(403);
        expect((await ServiceJob.findById(id).lean())?.status).toBe("paid");
    });

    it("returns a work-only report to its assigned technician, persists edits and exposes only the approved total", async () => {
        const { id, token } = await newPoolJob();
        await advance(id, "diagnosing");
        const line = { kind: "work", title: "Налаштування млина", qty: 1, unitPriceKop: 12500 };
        const report = { lines: [line], workNote: "Налаштовано млин" };
        const submit = { action: "submit_writeup", ...report };
        const director = { phone: "+380670000012", name: "Директор", role: "reviewer", scopes: ["director-review"] };
        const first = await act(cast.master, id, submit);
        expect(first.status).toBe(200);
        expect(first.body).toMatchObject({ status: "qa", repairWriteup: { totalKop: 12500, lines: [line] } });
        expect((await act(cast.admin, id, { action: "qa_accept" })).status).toBe(409);
        expect((await act(cast.manager, id, { action: "approve_writeup", ...report, jobVersion: first.body.version })).status).toBe(403);
        const publicBefore = await json(await trackGet(jsonRequest(`/api/public/track/${token}`, "GET") as NextRequest, params({ token })));
        expect(publicBefore.body).not.toHaveProperty("payableKop");
        expect(publicBefore.body).not.toHaveProperty("repairWriteup");

        await performAction(id, { action: "reject_writeup", jobVersion: first.body.version, reason: "Уточніть виконані роботи" }, director);
        expect((await ServiceJob.findById(id).lean())).toMatchObject({ status: "diagnosing", assignedMaster: PHONES.master, qaRejectReason: "Уточніть виконані роботи" });
        const submitted = await act(cast.master, id, submit);
        const corrected = { lines: [{ ...line, catalogId: "5fb2f55a235b713ba5da0a87" }, { kind: "part" as const, title: "Нестандартна прокладка", qty: 2, unitPriceKop: 1500 }], workNote: "Налаштовано млин, замінено прокладки" };
        const edit = await act(cast.admin, id, { action: "revise_writeup", ...corrected, jobVersion: submitted.body.version });
        expect(edit.body).toMatchObject({ status: "qa", repairWriteup: { lines: corrected.lines, totalKop: 15500 } });
        expect((await act(cast.admin, id, { action: "approve_writeup", ...report, jobVersion: submitted.body.version })).status).toBe(409);
        const approved = await act(cast.admin, id, { action: "approve_writeup", ...corrected, jobVersion: edit.body.version });
        expect(approved.body).toMatchObject({ status: "approved", readyAt: null });
        const event = await JobEvent.findOne({ jobId: id, kind: "approve_writeup" }).lean();
        expect(event).toMatchObject({ byPhone: PHONES.admin, fromStatus: "qa", toStatus: "approved", data: { totalKop: 15500 } });
        const authorised = await json(await trackGet(jsonRequest(`/api/public/track/${token}`, "GET") as NextRequest, params({ token })));
        expect(authorised.body).not.toHaveProperty("payableKop");
        expect((await act(cast.admin, id, { action: "qa_accept" })).status).toBe(409);
        expect((await act(cast.master, id, { action: "start_repair" })).body.status).toBe("in_repair");
        const finished = await act(cast.master, id, { action: "submit_qa" });
        expect(finished.body.status).toBe("qa");
        expect(finished.body.readyAt).toBeNull();
        expect((await act(cast.admin, id, { action: "qa_accept" })).body.status).toBe("ready");
        const publicAfter = await json(await trackGet(jsonRequest(`/api/public/track/${token}`, "GET") as NextRequest, params({ token })));
        expect(publicAfter.body).toMatchObject({ status: "ready", payableKop: 15500 });
        expect(publicAfter.body).not.toHaveProperty("repairWriteup");
        await signInAs(cast.client);
        const clientAfter = await json(await jobGet(jsonRequest(`/api/jobs/${id}`, "GET") as NextRequest, params({ id })));
        expect(clientAfter.body).toMatchObject({ status: "ready", payableKop: 15500 });
        expect(clientAfter.body).not.toHaveProperty("repairWriteup");
    });

    it("records physical work start separately from manager assignment", async () => {
        const { id } = await newPoolJob();
        await advance(id, "received");
        const assigned = await act(cast.manager, id, { action: "assign", masterPhone: PHONES.master });
        expect(assigned.body).toMatchObject({ status: "diagnosing", repairStartedAt: null });
        const started = await act(cast.master, id, { action: "start_work" });
        expect(started.body).toMatchObject({ status: "diagnosing", repairStartedAt: expect.any(String) });
        expect(started.body.actions).not.toContain("start_work");
        expect(await JobEvent.findOne({ jobId: id, kind: "start_work" }).lean()).toMatchObject({ byPhone: PHONES.master, at: new Date(started.body.repairStartedAt) });
    });

    it("creates a phone reservation without custody and filters the front list by assigned master", async () => {
        await signInAs(cast.manager);
        const reservation = await json(await jobsCreate(jsonRequest("/api/jobs", "POST", {
            clientPhone: PHONES.client, description: "Кавомашина шумить", source: "phone", device: {}, urgency: "urgent",
        }) as NextRequest));
        expect(reservation.status).toBe(201);
        const { id } = reservation.body;
        const pool = await ServiceJob.findById(id).lean();
        expect(pool).toMatchObject({ status: "pool", source: "phone" });
        expect(pool?.receivedAt).toBeUndefined();
        expect(pool?.slaDueAt).toBeUndefined();
        expect(await JobEvent.countDocuments({ jobId: id, kind: "register" })).toBe(0);
        await advance(id, "diagnosing");
        await signInAs(cast.manager);
        const getList = (master: string) => jobsList(jsonRequest(`/api/jobs?master=${encodeURIComponent(master)}`, "GET") as NextRequest).then(json);
        const matching = await getList(PHONES.master);
        expect(matching.body.items[0]).toMatchObject({ id, receivedAt: expect.any(String) });
        expect((await getList(PHONES.master2)).body.items).toEqual([]);
    });

    it("requires renewed client consent if an approved legacy quote is exceeded after the original discount", async () => {
        const { id } = await newPoolJob();
        await advance(id, "in_repair");
        await ServiceJob.updateOne({ _id: id }, { $set: { "quote.discountPercent": 5, "quote.discountKop": 8250, "quote.totalKop": 156750 } });
        const report = { lines: [{ kind: "work", title: "Комплексний ремонт", qty: 2, unitPriceKop: 100000 }], workNote: "Комплексний ремонт" };
        const submitted = await act(cast.master, id, { action: "submit_writeup", ...report });
        expect(submitted.body).toMatchObject({ repairWriteup: { totalKop: 190000, discountKop: 10000 } });
        const decision = { action: "approve_writeup", ...report, jobVersion: submitted.body.version };
        expect((await act(cast.admin, id, decision)).status).toBe(400);
        expect((await ServiceJob.findById(id).lean())?.status).toBe("qa");
        expect((await act(cast.admin, id, { ...decision, consentChannel: "phone" })).status).toBe(200);
        expect(await JobEvent.findOne({ jobId: id, kind: "approve_writeup" }).lean()).toMatchObject({ data: { consentChannel: "phone", previousTotalKop: 156750, totalKop: 190000 } });
        expect((await ServiceJob.findById(id).lean())?.quote).toMatchObject({ approvedVersion: 1, totalKop: 156750, discountPercent: 5, discountKop: 8250 });
    });
});

describe("failed transitions change nothing", () => {
    it("a rejected action writes no event, no audit and no version bump", async () => {
        const { id } = await newPoolJob();
        const before = { events: await JobEvent.countDocuments(), audit: await AuditLog.countDocuments(), job: await ServiceJob.findById(id).lean() };
        const r = await act(cast.admin, id, { action: "qa_accept" }); // wrong status
        expect(r.status).toBe(409);
        expect(await JobEvent.countDocuments()).toBe(before.events);
        expect(await AuditLog.countDocuments()).toBe(before.audit);
        const after = (await ServiceJob.findById(id).lean())!;
        expect(after.version).toBe(before.job!.version);
        expect(after.status).toBe("pool");
    });

    it("is atomic: if the event cannot be written the job update is rolled back too", async () => {
        const { id } = await newPoolJob();
        const spy = vi.spyOn(JobEvent, "create").mockRejectedValueOnce(new Error("disk full"));
        vi.spyOn(console, "error").mockImplementation(() => {});
        const r = await act(cast.manager, id, { action: "register", device: { brand: "Saeco" } });
        expect(r.status).toBe(500);
        spy.mockRestore();
        const job = (await ServiceJob.findById(id).lean())!;
        expect(job.status).toBe("pool");
        expect(job.version).toBe(0);
        expect(job.device.brand).toBe("Saeco"); // from the form; the intake's device overwrite must not have persisted partially
        expect(job.receivedAt).toBeUndefined();
        // and the same action succeeds afterwards (nothing is stuck)
        expect((await act(cast.manager, id, { action: "register", device: { brand: "Saeco" } })).status).toBe(200);
    });
});

describe("concurrency", () => {
    it("of many masters claiming the same job, exactly one wins and the rest get 409", async () => {
        const { id } = await newPoolJob();
        await act(cast.manager, id, { action: "register", device: { brand: "Saeco" } });
        const masters = [cast.master, cast.master2, cast.admin];
        const actors = await Promise.all(masters.map(actorOf));
        const results = await Promise.allSettled(Array.from({ length: 9 }, (_, i) => performAction(id, { action: "claim" }, actors[i % 3])));
        const ok = results.filter((r) => r.status === "fulfilled");
        const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
        expect(ok).toHaveLength(1);
        expect(rejected.every((r) => (r.reason as { status?: number }).status === 409)).toBe(true);
        const job = (await ServiceJob.findById(id).lean())!;
        expect(job.status).toBe("diagnosing");
        expect(await JobEvent.countDocuments({ jobId: id, kind: "claim" })).toBe(1);
        expect(job.version).toBe(2); // register + exactly one claim
    });

    it("a quote approved twice at once is approved once", async () => {
        const { id } = await newPoolJob();
        await advance(id, "quoted");
        const client = await actorOf(cast.client);
        const results = await Promise.allSettled(Array.from({ length: 6 }, () => performAction(id, { action: "approve_quote", version: 1 }, client)));
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        expect(await JobEvent.countDocuments({ jobId: id, kind: "approve_quote" })).toBe(1);
    });

    it("approve and decline racing: one outcome only, never both", async () => {
        const { id } = await newPoolJob();
        await advance(id, "quoted");
        const client = await actorOf(cast.client);
        await Promise.allSettled([
            performAction(id, { action: "approve_quote", version: 1 }, client),
            performAction(id, { action: "decline_quote", version: 1 }, client),
            performAction(id, { action: "approve_quote", version: 1 }, client),
            performAction(id, { action: "decline_quote", version: 1 }, client),
        ]);
        const job = (await ServiceJob.findById(id).lean())!;
        const approved = job.status === "approved";
        const declined = !!job.cancellation;
        expect(approved !== declined).toBe(true);
    });

    it("two managers revising the quote at once cannot both produce the same version", async () => {
        const { id } = await newPoolJob();
        await advance(id, "quoted");
        const m1 = await actorOf(cast.manager);
        const m2 = await actorOf(cast.manager2);
        await Promise.allSettled([
            performAction(id, { action: "issue_quote", lines: LINES, discountPercent: 0 }, m1),
            performAction(id, { action: "issue_quote", lines: LINES.slice(1), discountPercent: 0 }, m2),
        ]);
        const versions = (await JobEvent.find({ jobId: id, kind: "issue_quote" }).lean()).map((e) => (e.data as { version: number }).version);
        expect(new Set(versions).size).toBe(versions.length);
        expect((await ServiceJob.findById(id).lean())!.quote!.version).toBe(Math.max(...versions));
    });

    it("job numbers stay unique under parallel public requests", async () => {
        const results = await Promise.all(Array.from({ length: 12 }, (_, i) => submitRequest({ phoneNumber: `+38067100${String(1000 + i)}`, description: `Несправність номер ${i} — не вмикається` }, nextIp())));
        expect(results.every((r) => r.status === 201)).toBe(true);
        const numbers = results.map((r) => r.body.number);
        expect(new Set(numbers).size).toBe(12);
    });
});

describe("quote flow rules over HTTP", () => {
    it("rejects approving a stale version after the manager revised the quote", async () => {
        const { id } = await newPoolJob();
        await advance(id, "quoted");
        expect((await act(cast.manager, id, { action: "issue_quote", lines: LINES, discountPercent: 0 })).status).toBe(200); // v2
        const stale = await act(cast.client, id, { action: "approve_quote", version: 1 });
        expect(stale.status).toBe(409);
        expect(stale.body.code).toBe("stale_quote");
        expect((await act(cast.client, id, { action: "approve_quote", version: 2 })).status).toBe(200);
    });

    it("rejects nonzero discounts on new quotes for managers and admins", async () => {
        const { id } = await newPoolJob();
        await advance(id, "diagnosing");
        expect(await act(cast.manager, id, { action: "issue_quote", lines: LINES, discountPercent: 0.01 })).toMatchObject({ status: 400, body: { field: "discountPercent" } });
        expect(await act(cast.admin, id, { action: "issue_quote", lines: LINES, discountPercent: 25 })).toMatchObject({ status: 400, body: { field: "discountPercent" } });
        expect((await ServiceJob.findById(id).lean())!.quote).toBeNull();
        expect(await JobEvent.countDocuments({ jobId: id, kind: "issue_quote" })).toBe(0);
    });

    it("ignores a client-supplied total: only line amounts count", async () => {
        const { id } = await newPoolJob();
        await advance(id, "diagnosing");
        await act(cast.manager, id, { action: "issue_quote", lines: LINES, discountPercent: 0, totalKop: 1, subtotalKop: 1, version: 99 });
        expect((await ServiceJob.findById(id).lean())!.quote).toMatchObject({ version: 1, totalKop: 165000 });
    });

    it("a manager records a phone approval with its channel; the event says who and how", async () => {
        const { id } = await newPoolJob();
        await advance(id, "quoted");
        const missing = await act(cast.manager, id, { action: "approve_quote", version: 1 });
        expect(missing.status).toBe(400);
        const ok = await act(cast.manager, id, { action: "approve_quote", version: 1, channel: "phone" });
        expect(ok.status).toBe(200);
        const job = (await ServiceJob.findById(id).lean())!;
        expect(job.quote).toMatchObject({ approvalChannel: "phone", approvedBy: PHONES.manager });
        const ev = (await JobEvent.findOne({ jobId: id, kind: "approve_quote" }).lean())!;
        expect(ev.text).toContain("зі слів клієнта");
    });

    it("declining freezes the job: nothing but the admin's undo works afterwards", async () => {
        const { id } = await newPoolJob();
        await advance(id, "quoted");
        const d = await act(cast.client, id, { action: "decline_quote", version: 1, reason: "Задорого" });
        expect(d.status).toBe(200);
        expect(d.body.cancelled).toMatchObject({ kind: "declined" });
        expect(d.body.statusLabel).toBe("Кошторис відхилено");
        expect((await act(cast.client, id, { action: "approve_quote", version: 1 })).status).toBe(409);
        expect((await act(cast.manager, id, { action: "issue_quote", lines: LINES, discountPercent: 0 })).status).toBe(409);
        expect((await act(cast.manager, id, { action: "undo_cancel" })).status).toBe(403);
        const undo = await act(cast.admin, id, { action: "undo_cancel" });
        expect(undo.status).toBe(200);
        expect((await ServiceJob.findById(id).lean())!.cancellation).toBeFalsy();
        expect((await act(cast.client, id, { action: "approve_quote", version: 1 })).status).toBe(200);
    });
});

describe("repair loop rules", () => {
    it("waiting for a part and QA rejection return to repair and keep the job moving", async () => {
        const { id } = await newPoolJob();
        await advance(id, "in_repair");
        expect((await act(cast.master, id, { action: "request_part", note: "Термоблок" })).body.status).toBe("waiting_parts");
        expect((await act(cast.master, id, { action: "submit_qa", labourMinutes: 10, workNote: "ще нічого" })).status).toBe(409); // cannot finish while waiting for a part
        expect((await act(cast.master, id, { action: "parts_arrived" })).status).toBe(403); // the manager receives parts
        expect((await act(cast.manager, id, { action: "parts_arrived", note: "Прийшов" })).body.status).toBe("in_repair");
        expect((await ServiceJob.findById(id).lean())!.partNote).toBeUndefined();

        await act(cast.master, id, { action: "submit_qa", labourMinutes: 30, workNote: "Замінено термоблок" });
        expect((await act(cast.manager, id, { action: "qa_accept" })).status).toBe(403);
        const rej = await act(cast.admin, id, { action: "qa_reject", reason: "Протікає" });
        expect(rej.body.status).toBe("in_repair");
        expect(rej.body.qaRejectReason).toBe("Протікає");
        await act(cast.master, id, { action: "submit_qa", labourMinutes: 15, workNote: "Підтягнуто з'єднання" });
        const ok = await act(cast.admin, id, { action: "qa_accept" });
        expect(ok.body.status).toBe("ready");
        expect(ok.body.qaRejectReason).toBe(""); // cleared on acceptance
    });

    it("the master of another job cannot touch this one; the admin can step in", async () => {
        const { id } = await newPoolJob();
        await advance(id, "approved");
        const other = await act(cast.master2, id, { action: "start_repair" });
        expect(other.status).toBe(404); // not visible to them at all
        expect((await act(cast.admin, id, { action: "start_repair" })).status).toBe(200);
    });

    it("assign hands a job to a verified master; clients and other staff are rejected as targets", async () => {
        const { id } = await newPoolJob();
        await act(cast.manager, id, { action: "register", device: { brand: "Saeco" } });
        expect((await act(cast.manager, id, { action: "assign", masterPhone: PHONES.client })).status).toBe(400);
        expect((await act(cast.manager, id, { action: "assign", masterPhone: PHONES.manager2 })).status).toBe(400);
        expect((await act(cast.manager, id, { action: "assign", masterPhone: "+380679990000" })).status).toBe(400);
        await User.updateOne({ phoneNumber: PHONES.master2 }, { $set: { active: false } });
        expect((await act(cast.manager, id, { action: "assign", masterPhone: PHONES.master2 })).status).toBe(400); // deactivated
        const ok = await act(cast.manager, id, { action: "assign", masterPhone: "0670000004" });
        expect(ok.status).toBe(200);
        expect(ok.body).toMatchObject({ status: "diagnosing", assignedMaster: PHONES.master, assignedMasterName: "Майстер Петро" });
    });
});

describe("visibility", () => {
    it("clients see only their own jobs; others get 404 (not 403) so existence is not revealed", async () => {
        const mine = await newPoolJob();
        await signInAs(cast.client2);
        const list = await json(await jobsList(jsonRequest("/api/jobs", "GET") as NextRequest));
        expect(list.body.total).toBe(0);
        const direct = await json(await jobGet(jsonRequest(`/api/jobs/${mine.id}`, "GET") as NextRequest, params({ id: mine.id })));
        expect(direct.status).toBe(404);
        const sneaky = await act(cast.client2, mine.id, { action: "cancel", reason: "Чужа заявка" });
        expect(sneaky.status).toBe(404);
        await signInAs(cast.client);
        expect((await json(await jobsList(jsonRequest("/api/jobs", "GET") as NextRequest))).body.total).toBe(1);
    });

    it("a client's view hides internals: staff names, diagnosis, notes, phones, other people's data", async () => {
        const { id } = await newPoolJob();
        await advance(id, "quoted");
        await ServiceJob.updateOne({ _id: id }, { $set: { diagnosis: "СЕКРЕТНИЙ-ДІАГНОЗ", intakeNote: "СЕКРЕТНИЙ-КОМЕНТАР" } });
        await signInAs(cast.client);
        const view = await json(await jobGet(jsonRequest(`/api/jobs/${id}`, "GET") as NextRequest, params({ id })));
        expect(view.status).toBe(200);
        const text = JSON.stringify(view.body);
        for (const secret of ["СЕКРЕТНИЙ", "Менеджер Ольга", "Майстер Петро", PHONES.master, PHONES.manager, "assignedMaster", "issuedBy", "diagnosis", "intakeNote", "createdBy"]) {
            expect(text, secret).not.toContain(secret);
        }
        expect(view.body.quote).toMatchObject({ version: 1, totalKop: 165000 });
        expect(view.body.actions.sort()).toEqual(["approve_quote", "decline_quote"]);
    });

    it("a client's LIST view hides staff names too (regression: the list leaked the master's name)", async () => {
        const { id } = await newPoolJob();
        await advance(id, "approved");
        await signInAs(cast.client);
        const list = await json(await jobsList(jsonRequest("/api/jobs", "GET") as NextRequest));
        expect(list.body.items).toHaveLength(1);
        const text = JSON.stringify(list.body);
        for (const secret of ["Майстер Петро", "Менеджер Ольга", PHONES.master, PHONES.manager, "assignedMaster"]) expect(text, secret).not.toContain(secret);
        expect(list.body.items[0].totalKop).toBe(165000);
        // staff still see who holds the job
        await signInAs(cast.manager);
        const staffList = await json(await jobsList(jsonRequest("/api/jobs", "GET") as NextRequest));
        expect(staffList.body.items[0].assignedMasterName).toBe("Майстер Петро");
    });

    it("the workshop sees the open queue and its own jobs, never other masters' jobs or client phones", async () => {
        const open = await newPoolJob();
        await act(cast.manager, open.id, { action: "register", device: { brand: "Saeco" } });
        const mine = await newPoolJob().catch(() => null);
        void mine;
        const theirs = (await submitRequest({ phoneNumber: PHONES.client2, description: "Інша кавомашина не гріє воду" })).body.number as string;
        const theirsId = String((await ServiceJob.findOne({ number: theirs }).lean())!._id);
        await act(cast.manager, theirsId, { action: "register", device: { brand: "Delonghi" } });
        await act(cast.master2, theirsId, { action: "claim" });

        await signInAs(cast.master);
        const list = await json(await jobsList(jsonRequest("/api/jobs", "GET") as NextRequest));
        const ids = list.body.items.map((i: { id: string }) => i.id);
        expect(ids).toContain(open.id);
        expect(ids).not.toContain(theirsId);
        expect(JSON.stringify(list.body)).not.toContain(PHONES.client); // no client phone in the master's list
        const detail = await json(await jobGet(jsonRequest(`/api/jobs/${open.id}`, "GET") as NextRequest, params({ id: open.id })));
        expect(detail.status).toBe(200);
        expect(detail.body.clientPhone).toBeUndefined();
        expect((await json(await jobGet(jsonRequest(`/api/jobs/${theirsId}`, "GET") as NextRequest, params({ id: theirsId })))).status).toBe(404);
    });

    it("a cancelled job leaves the open queue", async () => {
        const { id } = await newPoolJob();
        await act(cast.manager, id, { action: "register", device: { brand: "Saeco" } });
        await act(cast.manager, id, { action: "cancel", reason: "Клієнт передумав" });
        await signInAs(cast.master);
        const list = await json(await jobsList(jsonRequest("/api/jobs", "GET") as NextRequest));
        expect(list.body.items.map((i: { id: string }) => i.id)).not.toContain(id);
        expect((await act(cast.master, id, { action: "claim" })).status).toBe(404);
    });

    it("the manager sees everything, including phones, and can search by name, number and phone", async () => {
        const a = await newPoolJob();
        await submitRequest({ firstName: "Олексій", lastName: "Бондар", phoneNumber: "+380931112233", description: "Протікає зверху, потрібна діагностика" });
        await signInAs(cast.manager);
        const all = await json(await jobsList(jsonRequest("/api/jobs", "GET") as NextRequest));
        expect(all.body.total).toBe(2);
        expect(all.body.items[0].clientPhone).toBeTruthy();
        const q = async (query: string) => (await json(await jobsList(jsonRequest(`/api/jobs?q=${encodeURIComponent(query)}`, "GET") as NextRequest))).body.items.length;
        expect(await q("Бондар")).toBe(1);
        expect(await q(a.number)).toBe(1);
        expect(await q("93 111")).toBe(1); // phone search compares digits, ignoring spaces
        expect(await q("0931112233")).toBe(1);
        expect(await q("380931112233")).toBe(1);
        expect(await q("999999")).toBe(0);
        expect(await q(".*")).toBe(0); // regex metacharacters are escaped, not interpreted
    });

    it("workshop and client searches are ignored (no probing of other people's phones)", async () => {
        await newPoolJob();
        await signInAs(cast.client);
        const mine = await json(await jobsList(jsonRequest(`/api/jobs?q=zzzzzz`, "GET") as NextRequest));
        expect(mine.body.total).toBe(1); // the q filter is a manager tool and was not applied
    });

    it("filters by status and paginates", async () => {
        for (let i = 0; i < 5; i++) await submitRequest({ phoneNumber: `+38067200000${i}`, description: `Заявка ${i} — не вмикається кавомашина` });
        const first = (await ServiceJob.findOne().lean())!;
        await act(cast.manager, String(first._id), { action: "register", device: { brand: "Saeco" } });
        await signInAs(cast.manager);
        const pool = await json(await jobsList(jsonRequest("/api/jobs?status=pool", "GET") as NextRequest));
        expect(pool.body.total).toBe(4);
        const page2 = await json(await jobsList(jsonRequest("/api/jobs?limit=2&page=2", "GET") as NextRequest));
        expect(page2.body.items).toHaveLength(2);
        expect(page2.body.total).toBe(5);
        expect((await json(await jobsList(jsonRequest("/api/jobs?limit=1000", "GET") as NextRequest))).status).toBe(400);
        expect((await json(await jobsList(jsonRequest("/api/jobs?status=hacked", "GET") as NextRequest))).status).toBe(400);
        expect((await json(await jobsList(jsonRequest("/api/jobs?page=0", "GET") as NextRequest))).status).toBe(400);
    });
});

describe("walk-in registration", () => {
    const body = { clientPhone: "0671234567", description: "Приніс на ремонт, не гріє воду", device: { brand: "Delonghi", model: "Magnifica" }, urgency: "urgent" };

    it("records a received job with the SLA for a freshly registered client", async () => {
        await signInAs(cast.manager);
        await User.create({ name: "Іван Петренко", phoneNumber: "+380671234567", role: "client" });
        const res = await json(await jobsCreate(photoCreationRequest("/api/jobs", { ...body, sendActivationLink: true }) as NextRequest));
        expect(res.status).toBe(201);
        expect(res.body.activation).toEqual({ requested: true, sent: true });
        const job = (await ServiceJob.findById(res.body.id).lean())!;
        expect(job).toMatchObject({ status: "received", source: "walk_in", clientPhone: "+380671234567", urgency: "urgent", createdBy: PHONES.manager });
        expect(job.slaDueAt).toBeInstanceOf(Date);
        const user = (await User.findOne({ phoneNumber: "+380671234567" }).lean())!;
        expect(user).toMatchObject({ role: "client", name: "Іван Петренко" });
        expect(user.password).toBeUndefined();
        const sms = vi.mocked(sendSMS).mock.calls[0];
        expect(sms[0]).toBe("+380671234567");
        expect(sms[1]).toMatch(/\/activate\?token=[0-9a-f]{32}/);
        expect((await JobEvent.find({ jobId: res.body.id }).sort({ at: 1 }).lean()).map((e) => e.kind)).toEqual(["created", "register", "attachment"]);
    });

    it("does not touch an existing client account, and a failed SMS does not fail the intake", async () => {
        await signInAs(cast.manager);
        vi.mocked(sendSMS).mockRejectedValueOnce(new Error("gateway down"));
        vi.spyOn(console, "error").mockImplementation(() => {});
        const res = await json(await jobsCreate(photoCreationRequest("/api/jobs", { ...body, clientPhone: PHONES.client, sendActivationLink: true }) as NextRequest));
        expect(res.status).toBe(201);
        expect(res.body.activation.sent).toBe(false);
        expect(await User.countDocuments({ phoneNumber: PHONES.client })).toBe(1);
        expect((await User.findOne({ phoneNumber: PHONES.client }).lean())!.name).toBe("Клієнт Марія");
    });

    it("requires a brand, a valid phone, and the front scope", async () => {
        await signInAs(cast.manager);
        expect((await json(await jobsCreate(photoCreationRequest("/api/jobs", { ...body, device: { brand: "" } }) as NextRequest))).status).toBe(400);
        expect((await json(await jobsCreate(photoCreationRequest("/api/jobs", { ...body, clientPhone: "abc" }) as NextRequest))).status).toBe(400);
        for (const who of [cast.master, cast.client]) {
            await signInAs(who);
            expect((await json(await jobsCreate(jsonRequest("/api/jobs", "POST", body) as NextRequest))).status).toBe(403);
        }
        await signInAs(null);
        expect((await json(await jobsCreate(jsonRequest("/api/jobs", "POST", body) as NextRequest))).status).toBe(401);
    });

    it("the client sees the job in their cabinet after activating (matched by phone)", async () => {
        await signInAs(cast.manager);
        const res = await json(await jobsCreate(photoCreationRequest("/api/jobs", { ...body, clientPhone: PHONES.client2 }) as NextRequest));
        expect(res.status).toBe(201);
        await signInAs(cast.client2);
        const list = await json(await jobsList(jsonRequest("/api/jobs", "GET") as NextRequest));
        expect(list.body.items.map((i: { id: string }) => i.id)).toContain(res.body.id);
    });
});

describe("notifications", () => {
    const unread = (phone: string) => Notification.find({ userPhone: phone }).lean();

    it("go to the right people and never to the actor", async () => {
        const { id, number } = await newPoolJob();
        // new request: every manager (not the master, not the client)
        expect((await unread(PHONES.manager)).map((n) => n.type)).toEqual(["created"]);
        expect((await unread(PHONES.manager2)).map((n) => n.type)).toEqual(["created"]);
        expect((await unread(PHONES.admin)).map((n) => n.type)).toEqual(["created"]); // the admin holds the front scope too
        expect(await unread(PHONES.master)).toHaveLength(0);
        expect(await unread(PHONES.client)).toHaveLength(0);

        await act(cast.manager, id, { action: "register", device: { brand: "Saeco" } });
        await act(cast.manager, id, { action: "assign", masterPhone: PHONES.master });
        expect((await unread(PHONES.master)).map((n) => n.type)).toEqual(["assign"]);

        await act(cast.master, id, { action: "submit_findings", diagnosis: "Знос насоса" });
        expect((await unread(PHONES.manager)).map((n) => n.type)).toContain("submit_findings");
        expect((await unread(PHONES.master)).map((n) => n.type)).not.toContain("submit_findings"); // actor excluded

        await act(cast.manager, id, { action: "issue_quote", lines: LINES, discountPercent: 0 });
        const clientNotes = await unread(PHONES.client);
        expect(clientNotes.map((n) => n.type)).toEqual(["issue_quote"]);
        expect(clientNotes[0].message).toContain(number);
        expect(clientNotes[0].linkPath).toBe("/dashboard/orders");

        await act(cast.client, id, { action: "approve_quote", version: 1 });
        expect((await unread(PHONES.master)).map((n) => n.type)).toContain("approve_quote");
        expect((await unread(PHONES.manager)).map((n) => n.type)).toContain("approve_quote"); // the issuer
        expect((await unread(PHONES.manager2)).map((n) => n.type)).not.toContain("approve_quote"); // other managers are not pinged
    });

    it("users read and clear only their own", async () => {
        await newPoolJob();
        await signInAs(cast.manager);
        const list = await json(await notificationsGet(jsonRequest("/api/notifications", "GET") as NextRequest));
        expect(list.body.unread).toBe(1);
        expect(list.body.items[0].message).toContain("Нова заявка");

        // another user cannot mark the manager's notification as read
        await signInAs(cast.manager2);
        await notificationsRead(jsonRequest("/api/notifications/read", "POST", { ids: list.body.items.map((i: { id: string }) => i.id) }) as NextRequest);
        expect((await Notification.findOne({ userPhone: PHONES.manager }).lean())!.read).toBe(false);

        await signInAs(cast.manager);
        const marked = await json(await notificationsRead(jsonRequest("/api/notifications/read", "POST", {}) as NextRequest));
        expect(marked.body.updated).toBe(1);
        expect((await json(await notificationsGet(jsonRequest("/api/notifications?unread=1", "GET") as NextRequest))).body.items).toHaveLength(0);
    });

    it("a notification failure never breaks the action", async () => {
        const { id } = await newPoolJob();
        const spy = vi.spyOn(Notification, "insertMany").mockRejectedValue(new Error("db hiccup"));
        vi.spyOn(console, "error").mockImplementation(() => {});
        const r = await act(cast.manager, id, { action: "register", device: { brand: "Saeco" } });
        spy.mockRestore();
        expect(r.status).toBe(200);
    });
});

describe("input and transport hardening", () => {
    it("malformed ids are 404, malformed bodies are 400, unknown actions are 400", async () => {
        await signInAs(cast.manager);
        const { id } = await newPoolJob();
        expect((await json(await jobGet(jsonRequest("/api/jobs/not-an-id", "GET") as NextRequest, params({ id: "not-an-id" })))).status).toBe(404);
        const raw = await jobAction(new Request(`http://localhost/api/jobs/${id}/actions`, { method: "POST", headers: { host: "localhost", origin: "http://localhost" }, body: "{oops" }) as NextRequest, params({ id }));
        expect(raw.status).toBe(400);
        expect((await act(cast.manager, id, { action: "drop_database" })).status).toBe(400);
        expect((await act(cast.manager, id, {})).status).toBe(400);
        expect((await act(cast.manager, "000000000000000000000000", { action: "cancel", reason: "нема такої" })).status).toBe(404);
    });

    it("rejects cross-origin writes and unauthenticated calls", async () => {
        const { id } = await newPoolJob();
        const evil = await act(cast.manager, id, { action: "cancel", reason: "CSRF спроба" }, { origin: "https://evil.example" });
        expect(evil.status).toBe(403);
        expect((await ServiceJob.findById(id).lean())!.cancellation).toBeNull();
        await signInAs(null);
        expect((await json(await jobAction(jsonRequest(`/api/jobs/${id}/actions`, "POST", { action: "cancel", reason: "анонім" }) as NextRequest, params({ id })))).status).toBe(401);
        expect((await json(await jobsList(jsonRequest("/api/jobs", "GET") as NextRequest))).status).toBe(401);
    });

    it("mass-assignment is impossible: extra fields in an action body never reach the document", async () => {
        const { id } = await newPoolJob();
        await act(cast.manager, id, { action: "register", device: { brand: "Saeco" }, status: "closed", assignedMaster: PHONES.master, version: 99, paidAt: new Date().toISOString(), "quote.totalKop": 1, $set: { status: "paid" } });
        const job = (await ServiceJob.findById(id).lean())!;
        expect(job.status).toBe("received");
        expect(job.assignedMaster).toBeNull();
        expect(job.paidAt).toBeUndefined();
        expect(job.version).toBe(1);
    });

    it("a manager cannot reach another job's data through a master-only action", async () => {
        const { id } = await newPoolJob();
        await advance(id, "approved");
        expect((await act(cast.manager, id, { action: "start_repair" })).status).toBe(403);
        expect((await act(cast.client, id, { action: "start_repair" })).status).toBe(403);
    });
});
