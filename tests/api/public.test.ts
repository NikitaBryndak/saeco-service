import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn(async () => ({ provider: "mock", messageId: "m" })), resetSmsState: vi.fn() }));
import type { NextRequest } from "next/server";
import { POST as publicRequest } from "@/app/api/public/requests/route";
import { GET as trackGet } from "@/app/api/public/track/[token]/route";
import { POST as trackDecision } from "@/app/api/public/track/[token]/decision/route";
import { POST as jobAction } from "@/app/api/jobs/[id]/actions/route";
import ServiceJob from "@/models/serviceJob";
import JobEvent from "@/models/jobEvent";
import Notification from "@/models/notification";
import RateLimit from "@/models/rateLimit";
import { makeCast, signInAs, jsonRequest, params, PHONES, type TestUser } from "../helpers";

let cast: Awaited<ReturnType<typeof makeCast>>;
beforeEach(async () => {
    cast = await makeCast();
});

const form = (o: Record<string, unknown> = {}) => ({ firstName: "Марія", lastName: "Коваль", phoneNumber: "0670000006", description: "Кавомашина не заварює каву, шумить", device: { brand: "Saeco", model: "Xelsis" }, ...o });
const post = async (body: unknown, ip = "20.0.0.1") => {
    const res = await publicRequest(jsonRequest("/api/public/requests", "POST", body, { "x-forwarded-for": ip }) as NextRequest);
    return { status: res.status, body: await res.json() };
};
const tokenOf = (trackPath: string) => trackPath.replace("/track/", "");
const track = async (token: string, ip = "30.0.0.1") => {
    const res = await trackGet(jsonRequest(`/api/public/track/${token}`, "GET", undefined, { "x-forwarded-for": ip }) as NextRequest, params({ token }));
    return { status: res.status, body: await res.json() };
};
const decide = async (token: string, body: unknown, headers: Record<string, string> = {}) => {
    const res = await trackDecision(jsonRequest(`/api/public/track/${token}/decision`, "POST", body, { "x-forwarded-for": "40.0.0.1", ...headers }) as NextRequest, params({ token }));
    return { status: res.status, body: await res.json() };
};
async function act(user: TestUser, id: string, body: Record<string, unknown>) {
    await signInAs(user);
    const res = await jobAction(jsonRequest(`/api/jobs/${id}/actions`, "POST", body) as NextRequest, params({ id }));
    return { status: res.status, body: await res.json() };
}
const LINES = [{ kind: "labour", label: "Заміна насоса", quantity: 1, unitKop: 45000 }];

async function quotedJob() {
    const r = await post(form());
    const token = tokenOf(r.body.trackPath);
    const id = String((await ServiceJob.findOne({ publicToken: token }).lean())!._id);
    await act(cast.manager, id, { action: "register", device: { brand: "Saeco" } });
    await act(cast.master, id, { action: "claim" });
    await act(cast.master, id, { action: "submit_findings", diagnosis: "СЕКРЕТНИЙ-ДІАГНОЗ насос" });
    await act(cast.manager, id, { action: "issue_quote", lines: LINES, discountPercent: 0, clientNote: "Гарантія півроку" });
    return { id, token };
}

describe("public repair request", () => {
    it("creates a pool job with a normalized phone, a timeline entry and a manager notification", async () => {
        const r = await post(form());
        expect(r.status).toBe(201);
        expect(r.body).toMatchObject({ message: "Заявку отримано", duplicate: false });
        expect(r.body.number).toMatch(/^R-\d{6}$/);
        expect(tokenOf(r.body.trackPath)).toMatch(/^[0-9a-f]{32}$/);
        const job = (await ServiceJob.findOne({ number: r.body.number }).lean())!;
        expect(job).toMatchObject({ status: "pool", source: "web", clientPhone: PHONES.client, clientName: "Клієнт Марія", createdBy: "public", version: 0 });
        expect(job.device).toMatchObject({ brand: "Saeco", model: "Xelsis" });
        expect((await JobEvent.find({ jobId: job._id }).lean()).map((e) => e.kind)).toEqual(["created"]);
        expect(await Notification.countDocuments({ userPhone: PHONES.manager, type: "created" })).toBe(1);
    });

    it("works without a device and defaults to normal urgency", async () => {
        const r = await post({ firstName: "Олег", lastName: "Сидоренко", phoneNumber: "+380931234567", description: "Не вмикається зовсім" });
        expect(r.status).toBe(201);
        expect(await ServiceJob.findOne({ number: r.body.number }).lean()).toMatchObject({ urgency: "normal", device: { brand: "", model: "", serial: "" } });
    });

    it("rejects invalid input with 400 and creates nothing", async () => {
        for (const bad of [form({ phoneNumber: "abc" }), form({ phoneNumber: "" }), form({ firstName: "" }), form({ lastName: "" }), form({ description: "ні" }), form({ urgency: "asap" }), form({ device: { brand: "x".repeat(61) } }), { description: "тільки опис без контактів" }]) {
            const r = await post(bad);
            expect(r.status, JSON.stringify(bad)).toBe(400);
        }
        const malformed = await publicRequest(new Request("http://localhost/api/public/requests", { method: "POST", body: "{broken" }) as NextRequest);
        expect(malformed.status).toBe(400);
        expect(await ServiceJob.countDocuments()).toBe(0);
    });

    it("a filled honeypot looks like success but creates nothing and its token resolves to nothing", async () => {
        const r = await post(form({ website: "http://spam.example" }));
        expect(r.status).toBe(201);
        expect(await ServiceJob.countDocuments()).toBe(0);
        expect(await Notification.countDocuments()).toBe(0);
        expect((await track(tokenOf(r.body.trackPath))).status).toBe(404);
    });

    it("an empty honeypot is fine", async () => {
        expect((await post(form({ website: "" }))).status).toBe(201);
    });

    it("limits requests per IP (5/hour) and per phone (3/day)", async () => {
        const ipStatuses: number[] = [];
        for (let i = 0; i < 6; i++) ipStatuses.push((await post(form({ phoneNumber: `+38067300000${i}`, description: `Заявка номер ${i}, не гріє воду` }), "21.0.0.1")).status);
        expect(ipStatuses).toEqual([201, 201, 201, 201, 201, 429]);

        const phoneStatuses: number[] = [];
        for (let i = 0; i < 4; i++) phoneStatuses.push((await post(form({ phoneNumber: "+380674000000", description: `Інша проблема номер ${i} з машиною` }), `22.0.0.${i + 1}`)).status);
        expect(phoneStatuses).toEqual([201, 201, 201, 429]);
    });

    it("a double submit returns the same request instead of a second one", async () => {
        const first = await post(form());
        const second = await post(form(), "20.0.0.2");
        expect(second.status).toBe(200);
        expect(second.body).toMatchObject({ number: first.body.number, duplicate: true, trackPath: first.body.trackPath });
        expect(await ServiceJob.countDocuments()).toBe(1);
        expect(await Notification.countDocuments({ type: "created", userPhone: PHONES.manager })).toBe(1);
    });

    it("a similar request later is a new one", async () => {
        const first = await post(form());
        // createdAt is immutable through mongoose; age the document at the driver level
        await ServiceJob.collection.updateOne({ number: first.body.number }, { $set: { createdAt: new Date(Date.now() - 11 * 60_000) } });
        const again = await post(form(), "20.0.0.3");
        expect(again.status).toBe(201);
        expect(again.body.number).not.toBe(first.body.number);
    });

    it("tokens are unguessable and unique", async () => {
        const tokens = new Set<string>();
        for (let i = 0; i < 5; i++) tokens.add(tokenOf((await post(form({ phoneNumber: `+38067500000${i}`, description: `Опис проблеми номер ${i} тут` }), `23.0.0.${i + 1}`)).body.trackPath));
        expect(tokens.size).toBe(5);
    });
});

describe("public tracking page", () => {
    it("exposes exactly the allowlisted fields, nothing else", async () => {
        const { token } = await quotedJob();
        const r = await track(token);
        expect(r.status).toBe(200);
        expect(Object.keys(r.body).sort()).toEqual(["actions", "cancelled", "createdAt", "description", "device", "faultCategory", "number", "quote", "status", "statusLabel", "step", "timeline", "updatedAt", "urgency"]);
        expect(Object.keys(r.body.quote).sort()).toEqual(["approved", "clientNote", "discountKop", "discountPercent", "lines", "subtotalKop", "totalKop", "validUntil", "version"]);
        expect(r.body.actions.sort()).toEqual(["approve_quote", "decline_quote"]);
    });

    it("never leaks phones, staff names, ids, diagnosis or internal event text", async () => {
        const { id, token } = await quotedJob();
        const text = JSON.stringify((await track(token)).body);
        for (const secret of [PHONES.client, PHONES.master, PHONES.manager, "Марія Коваль", "Менеджер Ольга", "Майстер Петро", "СЕКРЕТНИЙ", id, "publicToken", token, "assignedMaster", "issuedBy", "createdBy", "diagnosis", "version\":0"]) {
            expect(text, secret).not.toContain(secret);
        }
        expect(text).toContain("Гарантія півроку"); // the manager's note FOR the client is shown
    });

    it("returns 404 for malformed, unknown and look-alike tokens without distinguishing them", async () => {
        await quotedJob();
        const answers = await Promise.all(["x", "0".repeat(32), "G".repeat(32), "0".repeat(31), "0".repeat(33), "../etc/passwd", "%00", "A".repeat(32)].map((t) => track(t, "31.0.0.1")));
        for (const a of answers) {
            expect(a.status).toBe(404);
            expect(a.body).toEqual({ message: "Заявку не знайдено.", code: "not_found" });
        }
    });

    it("hides the manager's cancellation reason and says only that it was cancelled", async () => {
        const { id, token } = await quotedJob();
        await act(cast.manager, id, { action: "cancel", reason: "ВНУТРІШНЯ-ПРИЧИНА шахрай" });
        const r = await track(token);
        expect(r.body.statusLabel).toBe("Скасовано");
        expect(r.body.cancelled.kind).toBe("manager");
        expect(JSON.stringify(r.body)).not.toContain("ВНУТРІШНЯ");
        expect(r.body.actions).toEqual([]);
    });

    it("rate-limits reads per IP", async () => {
        const { token } = await quotedJob();
        await RateLimit.create({ key: "track-read:50.0.0.1", count: 60, resetAt: new Date(Date.now() + 60_000) });
        expect((await track(token, "50.0.0.1")).status).toBe(429);
        expect((await track(token, "50.0.0.2")).status).toBe(200);
    });
});

describe("deciding through the tracking link", () => {
    it("approve: moves to approved, records the channel and a public timeline entry", async () => {
        const { id, token } = await quotedJob();
        const r = await decide(token, { decision: "approve", version: 1 });
        expect(r.status).toBe(200);
        expect(r.body.status).toBe("approved");
        expect(r.body.quote.approved).toBe(true);
        expect(r.body.timeline.at(-1).label).toBe("Кошторис погоджено");
        const job = (await ServiceJob.findById(id).lean())!;
        expect(job.quote).toMatchObject({ approvalChannel: "track_link", approvedBy: "track_link", approvedVersion: 1 });
        const ev = (await JobEvent.findOne({ jobId: id, kind: "approve_quote" }).lean())!;
        expect(ev).toMatchObject({ byRole: "client", byPhone: "" });
        // the assigned master and the issuer are told
        expect(await Notification.countDocuments({ userPhone: PHONES.master, type: "approve_quote" })).toBe(1);
        expect(await Notification.countDocuments({ userPhone: PHONES.manager, type: "approve_quote" })).toBe(1);
    });

    it("the same link cannot approve twice, nor flip to decline afterwards", async () => {
        const { token } = await quotedJob();
        expect((await decide(token, { decision: "approve", version: 1 })).status).toBe(200);
        expect((await decide(token, { decision: "approve", version: 1 })).status).toBe(409);
        expect((await decide(token, { decision: "decline", version: 1 })).status).toBe(409);
    });

    it("decline cancels the job (flag) and keeps the client's reason out of the public view", async () => {
        const { id, token } = await quotedJob();
        const r = await decide(token, { decision: "decline", version: 1, reason: "Знайшов дешевше ПРИВАТНО" });
        expect(r.status).toBe(200);
        expect(r.body.statusLabel).toBe("Кошторис відхилено");
        expect(r.body.status).toBe("quoted");
        expect(JSON.stringify(r.body)).not.toContain("ПРИВАТНО");
        expect((await ServiceJob.findById(id).lean())!.cancellation).toMatchObject({ kind: "declined", channel: "track_link", reason: "Знайшов дешевше ПРИВАТНО" });
    });

    it("refuses a stale version after the manager revised the price", async () => {
        const { id, token } = await quotedJob();
        await act(cast.manager, id, { action: "issue_quote", lines: [{ kind: "labour", label: "Інша робота", quantity: 1, unitKop: 99900 }], discountPercent: 0 });
        const r = await decide(token, { decision: "approve", version: 1 });
        expect(r.status).toBe(409);
        expect(r.body.code).toBe("stale_quote");
        expect((await decide(token, { decision: "approve", version: 2 })).status).toBe(200);
    });

    it("cannot decide before a quote exists or after the job moved on", async () => {
        const fresh = await post(form({ phoneNumber: "+380675000001", description: "Ще без кошторису, чекає" }));
        expect((await decide(tokenOf(fresh.body.trackPath), { decision: "approve", version: 1 })).status).toBe(409);
        const { id, token } = await quotedJob();
        await decide(token, { decision: "approve", version: 1 });
        await act(cast.master, id, { action: "start_repair" });
        expect((await decide(token, { decision: "approve", version: 1 })).status).toBe(409);
    });

    it("an expired quote cannot be approved through the link", async () => {
        const { id, token } = await quotedJob();
        await ServiceJob.updateOne({ _id: id }, { $set: { "quote.validUntil": new Date(Date.now() - 1000) } });
        const r = await decide(token, { decision: "approve", version: 1 });
        expect(r.status).toBe(409);
        expect(r.body.code).toBe("quote_expired");
    });

    it("validates the body, the token and the origin", async () => {
        const { token } = await quotedJob();
        expect((await decide(token, { decision: "maybe", version: 1 })).status).toBe(400);
        expect((await decide(token, { decision: "approve" })).status).toBe(400);
        expect((await decide(token, { decision: "approve", version: 0 })).status).toBe(400);
        expect((await decide("nope", { decision: "approve", version: 1 })).status).toBe(404);
        expect((await decide("0".repeat(32), { decision: "approve", version: 1 })).status).toBe(404);
        expect((await decide(token, { decision: "approve", version: 1 }, { origin: "https://evil.example" })).status).toBe(403);
        expect((await ServiceJob.findOne({ publicToken: token }).lean())!.status).toBe("quoted");
    });

    it("limits decision attempts per link and IP", async () => {
        const { token } = await quotedJob();
        let last = 0;
        for (let i = 0; i < 11; i++) last = (await decide(token, { decision: "approve", version: 99 })).status;
        expect(last).toBe(429);
    });

    it("is not an escalation path: the link grants only approve/decline on its own job", async () => {
        const { token } = await quotedJob();
        const other = await quotedJob2();
        await decide(token, { decision: "approve", version: 1 });
        expect((await ServiceJob.findById(other).lean())!.status).toBe("quoted");
    });
});

async function quotedJob2() {
    const r = await post(form({ phoneNumber: "+380679990001", description: "Друга кавомашина теж не працює" }), "60.0.0.1");
    const id = String((await ServiceJob.findOne({ number: r.body.number }).lean())!._id);
    await act(cast.manager, id, { action: "register", device: { brand: "Philips" } });
    await act(cast.master, id, { action: "claim" });
    await act(cast.master, id, { action: "submit_findings", diagnosis: "Заміна клапана" });
    await act(cast.manager, id, { action: "issue_quote", lines: LINES, discountPercent: 0 });
    return id;
}
