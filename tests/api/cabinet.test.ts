import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn(async () => ({ provider: "mock", messageId: "m" })), resetSmsState: vi.fn() }));
import type { NextRequest } from "next/server";
import { POST as publicRequest } from "@/app/api/public/requests/route";
import { GET as trackGet } from "@/app/api/public/track/[token]/route";
import { GET as jobsList, POST as jobsCreate } from "@/app/api/jobs/route";
import { GET as jobGet } from "@/app/api/jobs/[id]/route";
import { POST as jobAction } from "@/app/api/jobs/[id]/actions/route";
import { GET as statsGet } from "@/app/api/jobs/stats/route";
import { GET as workloadGet } from "@/app/api/jobs/workload/route";
import { POST as claimNextPost } from "@/app/api/jobs/claim-next/route";
import { GET as relatedGet } from "@/app/api/jobs/[id]/related/route";
import { POST as notePost } from "@/app/api/jobs/[id]/notes/route";
import ServiceJob from "@/models/serviceJob";
import JobEvent from "@/models/jobEvent";
import { claimNext, performAction } from "@/lib/repair/service";
import { MASTER_WIP_LIMIT } from "@/config/repair";
import { makeCast, makeUser, signInAs, jsonRequest, photoCreationRequest, params, actorOf, PHONES, type TestUser } from "../helpers";

let cast: Awaited<ReturnType<typeof makeCast>>;
let ip = 0;
beforeEach(async () => {
    cast = await makeCast();
    ip = 0;
});

const LINES = [{ kind: "labour" as const, label: "Заміна насоса", quantity: 1, unitKop: 45000 }];
const json = async (r: Response) => ({ status: r.status, body: await r.json() });
const get = async (h: (r: NextRequest) => Promise<Response>, url: string) => json(await h(jsonRequest(url, "GET") as NextRequest));

async function request(over: Record<string, unknown> = {}) {
    const r = await publicRequest(jsonRequest("/api/public/requests", "POST", { firstName: "Марія", lastName: "Коваль", phoneNumber: PHONES.client, description: "Кавомашина не заварює каву, шумить", device: { brand: "Saeco", model: "Xelsis" }, ...over }, { "x-forwarded-for": `70.0.${Math.floor(ip / 250)}.${(ip++ % 250) + 1}` }) as NextRequest);
    const body = await r.json();
    const job = (await ServiceJob.findOne({ number: body.number }).lean())!;
    return { id: String(job._id), token: job.publicToken, number: body.number as string, status: r.status };
}
async function act(user: TestUser, id: string, body: Record<string, unknown>) {
    await signInAs(user);
    return json(await jobAction(jsonRequest(`/api/jobs/${id}/actions`, "POST", body) as NextRequest, params({ id })));
}
/** A job registered by the manager and waiting in the workshop queue. */
async function received(over: Record<string, unknown> = {}, regBody: Record<string, unknown> = {}) {
    const j = await request(over);
    expect((await act(cast.manager, j.id, { action: "register", device: { brand: "Saeco" }, ...regBody })).status).toBe(200);
    return j;
}

describe("intake data", () => {
    it("register stores fault category, accessories (deduplicated), a canonical brand and an upper-case serial", async () => {
        const j = await request({ device: { brand: "delonghi" } });
        const r = await act(cast.manager, j.id, { action: "register", device: { brand: "de'longhi", model: "Magnifica", serial: "  sn 12 ab " }, faultCategory: "leak", accessories: ["water_tank", "power_cable", "water_tank"] });
        expect(r.status).toBe(200);
        const job = (await ServiceJob.findById(j.id).lean())!;
        expect(job.device).toMatchObject({ brand: "DeLonghi", model: "Magnifica", serial: "SN 12 AB" });
        expect(job).toMatchObject({ faultCategory: "leak" });
        expect(job.accessories).toEqual(["water_tank", "power_cable"]);
        expect(r.body).toMatchObject({ faultCategory: "leak", accessories: ["water_tank", "power_cable"] });
    });

    it("rejects unknown categories and accessories", async () => {
        const j = await request();
        expect((await act(cast.manager, j.id, { action: "register", device: { brand: "Saeco" }, faultCategory: "magic" })).status).toBe(400);
        expect((await act(cast.manager, j.id, { action: "register", device: { brand: "Saeco" }, accessories: ["laptop"] })).status).toBe(400);
        expect((await ServiceJob.findById(j.id).lean())!.status).toBe("pool");
    });

    it("the public form keeps the customer's fault category and a canonical brand", async () => {
        const j = await request({ faultCategory: "noise", device: { brand: "ФІЛІПС", model: "Series 3200" } });
        expect(await ServiceJob.findById(j.id).lean()).toMatchObject({ faultCategory: "noise", device: { brand: "Philips" } });
        const bad = await publicRequest(jsonRequest("/api/public/requests", "POST", { firstName: "Марія", lastName: "Коваль", phoneNumber: "+380671999999", description: "Некоректна категорія несправності", faultCategory: "bogus" }, { "x-forwarded-for": "71.0.0.1" }) as NextRequest);
        expect(bad.status).toBe(400);
    });

    it("a walk-in carries all of it from the first moment", async () => {
        await signInAs(cast.manager);
        const r = await json(await jobsCreate(photoCreationRequest("/api/jobs", {
            clientPhone: PHONES.client2, description: "Приніс на ремонт, не гріє воду", device: { brand: "krups", serial: "k-1" },
            faultCategory: "no_power", intakeNote: "  Тріщина на кришці  ", missingAccessories: ["drip_tray", "cappuccinatore", "drip_tray"], accessories: ["water_tank"],
        }) as NextRequest));
        expect(r.status).toBe(201);
        const { id } = r.body;
        const detail = await json(await jobGet(jsonRequest(`/api/jobs/${id}`, "GET") as NextRequest, params({ id })));
        expect(detail.body).toMatchObject({
            faultCategory: "no_power", accessories: ["water_tank"], missingAccessories: ["drip_tray", "cappuccinatore"], intakeNote: "Тріщина на кришці",
            device: { brand: "Krups", serial: "K-1" },
        });
    });

    it("the client's own view shows the fault category but never accessories or internals", async () => {
        const j = await received({ faultCategory: "leak", intakeNote: "ВНУТРІШНЯ-НОТАТКА", missingAccessories: ["bean_hopper"] }, { accessories: ["water_tank"] });
        await signInAs(cast.client);
        const res = await jobGet(jsonRequest(`/api/jobs/${j.id}`, "GET") as NextRequest, params({ id: j.id }));
        const body = await res.json();
        expect(body.faultCategory).toBe("leak");
        expect(body.step).toBe(0);
        expect(JSON.stringify(body)).not.toMatch(/water_tank|bean_hopper|ВНУТРІШНЯ|accessories|missingAccessories|intakeNote/);
    });
});

describe("board focus and sort over HTTP", () => {
    it("focus=action gives each role its own queue", async () => {
        const a = await request(); // pool → manager
        const b = await received({ phoneNumber: "+380671000002", description: "Друга заявка, не вмикається" }); // received → workshop
        await signInAs(cast.manager);
        let r = await get(jobsList, "/api/jobs?focus=action");
        expect(r.body.items.map((i: { id: string }) => i.id)).toEqual([a.id]);
        await signInAs(cast.master);
        r = await get(jobsList, "/api/jobs?focus=action");
        expect(r.body.items).toHaveLength(0); // an unclaimed job in the queue is available work, not yet the master's move
        expect((await get(jobsList, "/api/jobs?focus=unassigned")).body.items.map((i: { id: string }) => i.id)).toEqual([b.id]);
        expect((await get(statsGet, "/api/jobs/stats")).body.ball.workshop).toBe(0);
        await act(cast.master, b.id, { action: "claim" });
        await signInAs(cast.master);
        r = await get(jobsList, "/api/jobs?focus=action");
        expect(r.body.items.map((i: { id: string }) => i.id)).toEqual([b.id]); // once claimed it is theirs
        expect((await get(statsGet, "/api/jobs/stats")).body.ball.workshop).toBe(1);
        await signInAs(cast.master2);
        expect((await get(jobsList, "/api/jobs?focus=action")).body.items).toHaveLength(0); // another master's job is not in their move list
        await signInAs(cast.client);
        expect((await get(jobsList, "/api/jobs?focus=action")).body.items).toHaveLength(0); // nothing waits for the client yet
        await act(cast.master, b.id, { action: "submit_findings", diagnosis: "Знос насоса" });
        await act(cast.manager, b.id, { action: "issue_quote", lines: LINES, discountPercent: 0 });
        await signInAs(cast.client2);
        // client2 owns none of it
        expect((await get(jobsList, "/api/jobs?focus=action")).body.items).toHaveLength(0);
    });

    it("a client's action focus lists the quote to decide", async () => {
        const j = await received();
        await act(cast.master, j.id, { action: "claim" });
        await act(cast.master, j.id, { action: "submit_findings", diagnosis: "Знос насоса" });
        await act(cast.manager, j.id, { action: "issue_quote", lines: LINES, discountPercent: 0 });
        await signInAs(cast.client);
        const r = await get(jobsList, "/api/jobs?focus=action");
        expect(r.body.items.map((i: { id: string }) => i.id)).toEqual([j.id]);
        expect(r.body.items[0].next).toMatchObject({ ball: "client", label: "Очікуємо рішення клієнта" });
    });

    it("unassigned, urgent and sort=urgent", async () => {
        const normal = await received({ phoneNumber: "+380671000003", description: "Звичайний ремонт не заварює" });
        const urgent = await received({ phoneNumber: "+380671000004", description: "Терміновий ремонт не вмикається", urgency: "urgent" });
        await signInAs(cast.manager);
        expect((await get(jobsList, "/api/jobs?focus=unassigned")).body.total).toBe(2);
        expect((await get(jobsList, "/api/jobs?focus=urgent")).body.items.map((i: { id: string }) => i.id)).toEqual([urgent.id]);
        const sorted = (await get(jobsList, "/api/jobs?sort=urgent")).body.items.map((i: { id: string }) => i.id);
        expect(sorted).toEqual([urgent.id, normal.id]);
        await act(cast.master, normal.id, { action: "claim" });
        expect((await get(jobsList, "/api/jobs?focus=unassigned")).body.total).toBe(1);
    });

    it("list items carry the flow hints (next step, idle time, overdue, follow-up) the UI needs", async () => {
        const j = await received({ urgency: "urgent" }, { urgency: "urgent" });
        await ServiceJob.updateOne({ _id: j.id }, { $set: { slaDueAt: new Date(Date.now() - 3_600_000) } });
        await signInAs(cast.manager);
        const item = (await get(jobsList, "/api/jobs")).body.items[0];
        expect(item).toMatchObject({ overdue: true, followUp: false, next: { ball: "workshop", label: "Потрібен майстер" }, urgency: "urgent", step: 0 });
        expect(typeof item.idleHours).toBe("number");
    });

    it("scope=archive shows only closed and cancelled jobs; scope=open hides them", async () => {
        const live = await received({ phoneNumber: "+380671900001", description: "Жива заявка в роботі" });
        const dead = await received({ phoneNumber: "+380671900002", description: "Скасована заявка в архіві" });
        await act(cast.manager, dead.id, { action: "cancel", reason: "Передумали" });
        await signInAs(cast.manager);
        const ids = async (q: string) => (await get(jobsList, `/api/jobs?${q}`)).body.items.map((i: { id: string }) => i.id).sort();
        expect(await ids("scope=archive")).toEqual([dead.id]);
        expect(await ids("scope=open")).toEqual([live.id]);
        expect(await ids("scope=all")).toEqual([live.id, dead.id].sort());
        // the client sees their own archive too, and nobody else's
        await signInAs(cast.client2);
        expect((await get(jobsList, "/api/jobs?scope=archive")).body.items).toHaveLength(0);
    });

    it("rejects unknown focus/sort values", async () => {
        await signInAs(cast.manager);
        expect((await get(jobsList, "/api/jobs?focus=everything")).status).toBe(400);
        expect((await get(jobsList, "/api/jobs?sort=random")).status).toBe(400);
    });
});

describe("statistics", () => {
    it("counts jobs by status, ball and flags, and the pipeline value", async () => {
        const a = await request(); // pool
        const b = await received({ phoneNumber: "+380671000005", description: "Другий, очікує майстра" });
        const c = await received({ phoneNumber: "+380671000006", description: "Третій, у діагностиці" });
        await act(cast.master, c.id, { action: "claim" });
        await act(cast.master, c.id, { action: "submit_findings", diagnosis: "Знос" });
        await act(cast.manager, c.id, { action: "issue_quote", lines: [{ kind: "labour", label: "Робота", quantity: 2, unitKop: 50000 }] });
        await act(cast.manager, a.id, { action: "cancel", reason: "Дублікат" });
        void b;
        await signInAs(cast.manager);
        const s = (await get(statsGet, "/api/jobs/stats")).body;
        expect(s.byStatus).toMatchObject({ pool: 0, received: 1, quoted: 1 });
        expect(s.cancelled).toBe(1);
        expect(s.ball).toEqual({ manager: 0, workshop: 1, client: 1 });
        expect(s.unassigned).toBe(1);
        expect(s.pipelineKop).toBe(100000); // 2 × 500 ₴
        expect(s.createdLast7d).toBe(3);
        expect(s.readyLast7d).toBe(0);
        expect(s.avgHoursToReady).toBeNull();
    });

    it("averages request-to-ready time and counts finished work", async () => {
        const j = await received();
        await act(cast.master, j.id, { action: "claim" });
        await act(cast.master, j.id, { action: "submit_findings", diagnosis: "Знос" });
        await act(cast.manager, j.id, { action: "issue_quote", lines: LINES, discountPercent: 0 });
        await act(cast.client, j.id, { action: "approve_quote", version: 1 });
        await act(cast.master, j.id, { action: "start_repair" });
        await act(cast.master, j.id, { action: "submit_qa", labourMinutes: 30, workNote: "Замінено насос" });
        await act(cast.admin, j.id, { action: "qa_accept" });
        await ServiceJob.collection.updateOne({ _id: (await ServiceJob.findById(j.id).lean())!._id }, { $set: { createdAt: new Date(Date.now() - 50 * 3_600_000), readyAt: new Date(Date.now() - 2 * 3_600_000) } });
        await signInAs(cast.manager);
        const s = (await get(statsGet, "/api/jobs/stats")).body;
        expect(s.readyLast7d).toBe(1);
        expect(s.avgHoursToReady).toBeCloseTo(48, 0);
        expect(s.byStatus.ready).toBe(1);
        expect(s.ball.client).toBe(1); // ready → the client has to collect
    });

    it("a master's numbers cover only their bench and the open queue", async () => {
        const mine = await received({ phoneNumber: "+380671000007", description: "Моя заявка, шумить" });
        const theirs = await received({ phoneNumber: "+380671000008", description: "Чужа заявка, протікає" });
        const open = await received({ phoneNumber: "+380671000009", description: "Вільна заявка, не гріє" });
        await act(cast.master, mine.id, { action: "claim" });
        await act(cast.master2, theirs.id, { action: "claim" });
        void open;
        await signInAs(cast.master);
        const s = (await get(statsGet, "/api/jobs/stats")).body;
        expect(s.byStatus.diagnosing).toBe(1);
        expect(s.byStatus.received).toBe(1);
        expect(s.unassigned).toBe(1);
        expect(s.mine).toEqual({ active: 1, limit: MASTER_WIP_LIMIT }); // only their own bench
        await signInAs(cast.manager);
        expect((await get(statsGet, "/api/jobs/stats")).body.mine).toBeNull(); // a manager has no bench
    });

    it("is for staff only", async () => {
        for (const [who, status] of [[null, 401], [cast.client, 403], [cast.master, 200], [cast.manager, 200], [cast.admin, 200]] as const) {
            await signInAs(who);
            expect((await get(statsGet, "/api/jobs/stats")).status, who?.role ?? "anon").toBe(status);
        }
    });
});

describe("workload", () => {
    it("shows each master's active jobs, least loaded first, zero for idle masters, ignoring ready/closed/cancelled", async () => {
        const jobs = [];
        for (let i = 0; i < 3; i++) jobs.push(await received({ phoneNumber: `+38067110000${i}`, description: `Заявка ${i}, не заварює каву`, urgency: i === 0 ? "urgent" : "normal" }, { urgency: i === 0 ? "urgent" : "normal" }));
        await act(cast.master, jobs[0].id, { action: "claim" });
        await act(cast.master, jobs[1].id, { action: "claim" });
        await act(cast.manager, jobs[2].id, { action: "cancel", reason: "Скасовано" });
        await signInAs(cast.manager);
        const r = (await get(workloadGet, "/api/jobs/workload")).body.items as Array<{ phoneNumber: string; active: number; urgent: number; free: number; limit: number; byStatus: Record<string, number> }>;
        const bySlug = Object.fromEntries(r.map((m) => [m.phoneNumber, m]));
        expect(bySlug[PHONES.master]).toMatchObject({ active: 2, urgent: 1, limit: MASTER_WIP_LIMIT, free: MASTER_WIP_LIMIT - 2, byStatus: { diagnosing: 2 } });
        expect(bySlug[PHONES.master2]).toMatchObject({ active: 0, urgent: 0 });
        expect(r[0].phoneNumber).toBe(PHONES.master2); // the idle master first
        expect(r.at(-1)!.phoneNumber).toBe(PHONES.master); // the busiest last
        expect(r.map((m) => m.phoneNumber)).not.toContain(PHONES.admin); // an idle admin is not a bench to assign to
        expect(r.map((m) => m.phoneNumber)).not.toContain(PHONES.manager);
    });

    it("is for managers only", async () => {
        for (const [who, status] of [[null, 401], [cast.client, 403], [cast.master, 403], [cast.manager, 200], [cast.admin, 200]] as const) {
            await signInAs(who);
            expect((await get(workloadGet, "/api/jobs/workload")).status, who?.role ?? "anon").toBe(status);
        }
    });
});

describe("claim-next and the WIP limit", () => {
    const claim = async (who: TestUser) => {
        await signInAs(who);
        return json(await claimNextPost(jsonRequest("/api/jobs/claim-next", "POST", {}) as NextRequest));
    };

    it("hands out urgent jobs first, then the earliest deadline, then the oldest", async () => {
        const old = await received({ phoneNumber: "+380671200001", description: "Найстаріша звичайна заявка" });
        const urgentLate = await received({ phoneNumber: "+380671200002", description: "Терміновий, термін пізніше", urgency: "urgent" }, { urgency: "urgent" });
        const urgentSoon = await received({ phoneNumber: "+380671200003", description: "Терміновий, термін раніше", urgency: "urgent" }, { urgency: "urgent" });
        await ServiceJob.updateOne({ _id: urgentLate.id }, { $set: { slaDueAt: new Date(Date.now() + 5 * 3_600_000) } });
        await ServiceJob.updateOne({ _id: urgentSoon.id }, { $set: { slaDueAt: new Date(Date.now() + 1 * 3_600_000) } });
        const order = [];
        for (let i = 0; i < 3; i++) order.push((await claim(cast.master)).body.id);
        expect(order).toEqual([urgentSoon.id, urgentLate.id, old.id]);
        expect((await claim(cast.master)).status).toBe(404); // queue is empty
    });

    it("never gives two masters the same job when they press at once", async () => {
        const ids = [];
        for (let i = 0; i < 4; i++) ids.push((await received({ phoneNumber: `+38067130000${i}`, description: `Паралельна заявка ${i} не працює` })).id);
        const actors = [await actorOf(cast.master), await actorOf(cast.master2), await actorOf(cast.admin)];
        const results = await Promise.all(Array.from({ length: 9 }, (_, i) => claimNext(actors[i % 3]).catch((e) => e)));
        const winners = results.filter((r) => !(r instanceof Error));
        const claimed = winners.map((w) => w.id as string);
        expect(new Set(claimed).size).toBe(claimed.length); // no duplicates
        expect(claimed.length).toBe(4); // all four jobs got taken
        for (const id of ids) expect(await JobEvent.countDocuments({ jobId: id, kind: "claim" })).toBe(1);
        const failures = results.filter((r) => r instanceof Error) as Array<{ status?: number }>;
        expect(failures.every((f) => f.status === 404)).toBe(true);
    });

    it("stops at the WIP limit for masters, but not for the admin; managers can still assign beyond it", async () => {
        for (let i = 0; i < MASTER_WIP_LIMIT; i++) await received({ phoneNumber: `+38067140${String(i).padStart(4, "0")}`, description: `Заявка №${i} для майстра, не гріє` });
        for (let i = 0; i < MASTER_WIP_LIMIT; i++) expect((await claim(cast.master)).status).toBe(200);
        const extra = await received({ phoneNumber: "+380671400099", description: "Дев'ята заявка понад ліміт" });
        const blocked = await claim(cast.master);
        expect(blocked.status).toBe(409);
        expect(blocked.body.code).toBe("wip_limit");
        // the direct claim action is limited the same way
        expect((await act(cast.master, extra.id, { action: "claim" })).body.code).toBe("wip_limit");
        // another master is not affected
        expect((await claim(cast.master2)).status).toBe(200);
        // a manager may assign past the limit
        const another = await received({ phoneNumber: "+380671400098", description: "Ще одна заявка понад ліміт" });
        expect((await act(cast.manager, another.id, { action: "assign", masterPhone: PHONES.master })).status).toBe(200);
        // the admin is exempt from the self-service limit
        await received({ phoneNumber: "+380671400097", description: "Заявка для адміністратора" });
        expect((await claim(cast.admin)).status).toBe(200);
    });

    it("finished and cancelled jobs free a slot", async () => {
        const first = [];
        for (let i = 0; i < MASTER_WIP_LIMIT; i++) first.push(await received({ phoneNumber: `+38067150${String(i).padStart(4, "0")}`, description: `Заявка ${i} для перевірки ліміту` }));
        for (let i = 0; i < MASTER_WIP_LIMIT; i++) await claim(cast.master);
        await received({ phoneNumber: "+380671500099", description: "Заявка що чекає на слот" });
        expect((await claim(cast.master)).status).toBe(409);
        await act(cast.manager, first[0].id, { action: "cancel", reason: "Клієнт відмовився" });
        expect((await claim(cast.master)).status).toBe(200);
    });

    it("only the workshop may use it", async () => {
        await received();
        for (const [who, status] of [[null, 401], [cast.client, 403], [cast.manager, 403]] as const) {
            await signInAs(who);
            expect((await claimNextPost(jsonRequest("/api/jobs/claim-next", "POST", {}) as NextRequest)).status, who?.role ?? "anon").toBe(status);
        }
    });

    it("skips cancelled and already-assigned jobs", async () => {
        const dead = await received({ phoneNumber: "+380671600001", description: "Скасована заявка в черзі" }, { urgency: "urgent" });
        await act(cast.manager, dead.id, { action: "cancel", reason: "Скасовано" });
        const taken = await received({ phoneNumber: "+380671600002", description: "Вже призначена заявка" });
        await act(cast.manager, taken.id, { action: "assign", masterPhone: PHONES.master2 });
        const free = await received({ phoneNumber: "+380671600003", description: "Вільна заявка для майстра" });
        expect((await claim(cast.master)).body.id).toBe(free.id);
    });
});

describe("internal notes", () => {
    const note = async (who: TestUser | null, id: string, body: unknown) => {
        await signInAs(who);
        return json(await notePost(jsonRequest(`/api/jobs/${id}/notes`, "POST", body) as NextRequest, params({ id })));
    };

    it("are recorded in the timeline for staff without touching the job (no version bump)", async () => {
        const j = await received();
        await act(cast.master, j.id, { action: "claim" });
        const before = (await ServiceJob.findById(j.id).lean())!;
        const r = await note(cast.manager, j.id, { text: "Клієнт просив передзвонити після 15:00" });
        expect(r.status).toBe(200);
        expect((await ServiceJob.findById(j.id).lean())!.version).toBe(before.version);
        const ev = (await JobEvent.findOne({ jobId: j.id, kind: "note" }).lean())!;
        expect(ev).toMatchObject({ byRole: "manager", text: "Клієнт просив передзвонити після 15:00", publicLabel: null });
        expect(r.body.timeline.at(-1)).toMatchObject({ kind: "note", public: false });
        expect((await note(cast.master, j.id, { text: "Помпа зношена" })).status).toBe(200); // the assigned master
    });

    it("are never visible to the client or on the tracking page", async () => {
        const j = await received();
        await note(cast.manager, j.id, { text: "СЕКРЕТНА-НОТАТКА про клієнта" });
        await signInAs(cast.client);
        const view = await json(await jobGet(jsonRequest(`/api/jobs/${j.id}`, "GET") as NextRequest, params({ id: j.id })));
        expect(JSON.stringify(view.body)).not.toContain("СЕКРЕТНА");
        const track = await json(await trackGet(jsonRequest(`/api/public/track/${j.token}`, "GET") as NextRequest, params({ token: j.token })));
        expect(JSON.stringify(track.body)).not.toContain("СЕКРЕТНА");
    });

    it("who may write: the manager, the assigned master and the admin; not other masters, not clients", async () => {
        const j = await received();
        await act(cast.master, j.id, { action: "claim" });
        expect((await note(cast.master2, j.id, { text: "Чужа нотатка" })).status).toBe(404);
        expect((await note(cast.client, j.id, { text: "Клієнт пише" })).status).toBe(403);
        expect((await note(null, j.id, { text: "Анонім пише" })).status).toBe(401);
        expect((await note(cast.admin, j.id, { text: "Адмін пише" })).status).toBe(200);
        // a master cannot annotate an unclaimed job they merely see in the queue
        const open = await received({ phoneNumber: "+380671700001", description: "Вільна заявка в черзі" });
        expect((await note(cast.master, open.id, { text: "Нотатка до чужої черги" })).status).toBe(403);
    });

    it("work on closed and cancelled jobs (a note is a record, not a step)", async () => {
        const j = await received();
        await act(cast.manager, j.id, { action: "cancel", reason: "Передумали" });
        expect((await note(cast.manager, j.id, { text: "Клієнт зателефонував пізніше" })).status).toBe(200);
    });

    it("validates the text", async () => {
        const j = await received();
        expect((await note(cast.manager, j.id, { text: "" })).status).toBe(400);
        expect((await note(cast.manager, j.id, { text: "ab" })).status).toBe(400);
        expect((await note(cast.manager, j.id, { text: "x".repeat(2001) })).status).toBe(400);
        expect((await note(cast.manager, j.id, {})).status).toBe(400);
        expect((await note(cast.manager, "nope", { text: "Нотатка до нічого" })).status).toBe(404);
    });
});

describe("history of the client and of the machine", () => {
    const related = async (who: TestUser | null, id: string) => {
        await signInAs(who);
        return json(await relatedGet(jsonRequest(`/api/jobs/${id}/related`, "GET") as NextRequest, params({ id })));
    };

    it("lists earlier jobs of the same client and of the same serial number", async () => {
        const current = await received({ device: { brand: "Saeco", serial: "ab-100" } }, { device: { brand: "Saeco", serial: "ab-100" } });
        const sameClient = await request({ description: "Минулого разу заміняли насос тут" });
        const sameMachine = await received({ phoneNumber: "+380671800001", firstName: "Попередній", lastName: "Власник", description: "Той самий апарат інший власник" }, { device: { brand: "Saeco", serial: " AB-100 " } });
        const unrelated = await request({ phoneNumber: "+380671800002", firstName: "Хтось", lastName: "Інший", description: "Зовсім інша історія" });
        const r = await related(cast.manager, current.id);
        expect(r.status).toBe(200);
        expect(r.body.sameClient.map((j: { id: string }) => j.id)).toContain(sameClient.id);
        expect(r.body.sameClient.map((j: { id: string }) => j.id)).not.toContain(unrelated.id);
        expect(r.body.sameDevice.map((j: { id: string }) => j.id)).toEqual([sameMachine.id]); // serial matched despite spacing/case
        expect(JSON.stringify(r.body)).not.toMatch(/clientPhone|diagnosis/);
    });

    it("without a serial there is no machine history, and the current job is never listed", async () => {
        const j = await received();
        const r = await related(cast.manager, j.id);
        expect(r.body.sameDevice).toEqual([]);
        expect(r.body.sameClient.map((x: { id: string }) => x.id)).not.toContain(j.id);
    });

    it("is for managers only", async () => {
        const j = await received();
        for (const [who, status] of [[null, 401], [cast.client, 403], [cast.master, 403], [cast.manager, 200], [cast.admin, 200]] as const) {
            expect((await related(who, j.id)).status, who?.role ?? "anon").toBe(status);
        }
    });

    it("an unknown id is a 404", async () => {
        expect((await related(cast.manager, "000000000000000000000000")).status).toBe(404);
        expect((await related(cast.manager, "not-an-id")).status).toBe(404);
    });
});

describe("regression: distribution does not weaken the existing rules", () => {
    it("a client cannot reach claim-next, stats, workload, notes or related even with a valid job id", async () => {
        const j = await received();
        const stranger = await makeUser("+380670009000", "client");
        for (const who of [cast.client, stranger]) {
            await signInAs(who);
            expect((await claimNextPost(jsonRequest("/api/jobs/claim-next", "POST", {}) as NextRequest)).status).toBe(403);
            expect((await statsGet(jsonRequest("/api/jobs/stats", "GET") as NextRequest)).status).toBe(403);
            expect((await workloadGet(jsonRequest("/api/jobs/workload", "GET") as NextRequest)).status).toBe(403);
            expect((await notePost(jsonRequest(`/api/jobs/${j.id}/notes`, "POST", { text: "Спроба нотатки" }) as NextRequest, params({ id: j.id }))).status).toBe(403);
            expect((await relatedGet(jsonRequest(`/api/jobs/${j.id}/related`, "GET") as NextRequest, params({ id: j.id }))).status).toBe(403);
        }
    });

    it("claim through performAction still records the master and moves to diagnosing", async () => {
        const j = await received();
        const out = await performAction(j.id, { action: "claim" }, await actorOf(cast.master));
        expect(out).toMatchObject({ status: "diagnosing", assignedMaster: PHONES.master });
    });
});
