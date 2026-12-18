import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn(async () => ({ provider: "mock", messageId: "m" })), resetSmsState: vi.fn() }));
import type { NextRequest } from "next/server";
import { GET as usersGet, POST as usersPost } from "@/app/api/admin/users/route";
import { PATCH as userPatch } from "@/app/api/admin/users/[phone]/route";
import { GET as auditGet } from "@/app/api/admin/audit-log/route";
import { GET as jobsGet, POST as jobsPost } from "@/app/api/jobs/route";
import { GET as notificationsGet } from "@/app/api/notifications/route";
import { authOptions } from "@/lib/auth";
import { activateWithToken } from "@/lib/activation";
import User from "@/models/user";
import AuditLog from "@/models/auditLog";
import { sendSMS } from "@/lib/sms";
import { invalidateRoleCache } from "@/lib/role-cache";
import { makeCast, makeUser, signInAs, jsonRequest, photoCreationRequest, params, TEST_PASSWORD, PHONES, type TestUser } from "../helpers";

let cast: Awaited<ReturnType<typeof makeCast>>;
beforeEach(async () => {
    cast = await makeCast();
    vi.mocked(sendSMS).mockClear();
});

const call = async (h: (r: NextRequest) => Promise<Response>, url: string, method = "GET", body?: unknown) => {
    const request = h === jobsPost ? photoCreationRequest(url, body as Record<string, unknown>) : jsonRequest(url, method, body);
    const res = await h(request as NextRequest);
    return { status: res.status, body: await res.json() };
};
const patch = async (phone: string, body: unknown) => {
    const res = await userPatch(jsonRequest(`/api/admin/users/${encodeURIComponent(phone)}`, "PATCH", body) as NextRequest, params({ phone }));
    return { status: res.status, body: await res.json() };
};
const authorize = (authOptions.providers[0] as unknown as { options: { authorize: (c: Record<string, unknown>) => Promise<unknown> } }).options.authorize;

describe("permission matrix by role (regression pin)", () => {
    type Persona = "anon" | "client" | "master" | "manager" | "admin";
    const personas: Array<[Persona, () => TestUser | null]> = [
        ["anon", () => null],
        ["client", () => cast.client],
        ["master", () => cast.master],
        ["manager", () => cast.manager],
        ["admin", () => cast.admin],
    ];
    const walkIn = { name: "Іван Петренко", phoneNumber: "+380671234567", description: "Приніс на ремонт кавомашину", device: { brand: "Saeco" } };
    const endpoints: Array<{ name: string; run: () => Promise<{ status: number }>; expected: Record<Persona, number> }> = [
        { name: "GET /api/jobs", run: () => call(jobsGet, "/api/jobs"), expected: { anon: 401, client: 200, master: 200, manager: 200, admin: 200 } },
        { name: "POST /api/jobs (walk-in)", run: () => call(jobsPost, "/api/jobs", "POST", walkIn), expected: { anon: 401, client: 403, master: 403, manager: 201, admin: 201 } },
        { name: "GET /api/notifications", run: () => call(notificationsGet, "/api/notifications"), expected: { anon: 401, client: 200, master: 200, manager: 200, admin: 200 } },
        { name: "GET /api/admin/users", run: () => call(usersGet, "/api/admin/users"), expected: { anon: 401, client: 403, master: 403, manager: 403, admin: 200 } },
        { name: "POST /api/admin/users", run: () => call(usersPost, "/api/admin/users", "POST", { name: "Новий Майстер", phoneNumber: "+380679876543", role: "master" }), expected: { anon: 401, client: 403, master: 403, manager: 403, admin: 201 } },
        { name: "PATCH /api/admin/users/:phone", run: () => patch(PHONES.client2, { active: true }), expected: { anon: 401, client: 403, master: 403, manager: 403, admin: 200 } },
        { name: "GET /api/admin/audit-log", run: () => call(auditGet, "/api/admin/audit-log"), expected: { anon: 401, client: 403, master: 403, manager: 403, admin: 200 } },
    ];
    for (const ep of endpoints) {
        for (const [persona, user] of personas) {
            it(`${ep.name} as ${persona} → ${ep.expected[persona]}`, async () => {
                await signInAs(user());
                expect((await ep.run()).status).toBe(ep.expected[persona]);
            });
        }
    }

    it("granting a page to a custom role is reflected immediately by the guards (dynamic roles)", async () => {
        const Role = (await import("@/models/role")).default;
        await Role.create({ slug: "shift-lead", name: "Старший зміни", groups: [], pageOverrides: { "front-jobs": true }, isSystem: false });
        invalidateRoleCache();
        const lead = await makeUser("+380670001111", "shift-lead");
        await signInAs(lead);
        expect((await call(jobsGet, "/api/jobs")).status).toBe(200);
        expect((await call(jobsPost, "/api/jobs", "POST", walkIn)).status).toBe(201);
        // …but admin pages can never be delegated, even with an explicit override
        await Role.updateOne({ slug: "shift-lead" }, { $set: { pageOverrides: { "front-jobs": true, users: true, "audit-log": true } } });
        invalidateRoleCache();
        expect((await call(usersGet, "/api/admin/users")).status).toBe(403);
        expect((await call(auditGet, "/api/admin/audit-log")).status).toBe(403);
    });
});

describe("creating accounts", () => {
    it("creates a pending staff account, sends an activation link and audits it", async () => {
        await signInAs(cast.admin);
        const r = await call(usersPost, "/api/admin/users", "POST", { name: "Новий Майстер", phoneNumber: "0679876543", role: "master" });
        expect(r.status).toBe(201);
        expect(r.body.activation.sent).toBe(true);
        expect(r.body.activation.link).toMatch(/\/activate\?token=[0-9a-f]{32}$/);
        const user = (await User.findOne({ phoneNumber: "+380679876543" }).lean())!;
        expect(user).toMatchObject({ role: "master", active: true });
        expect(user.password).toBeUndefined();
        expect(vi.mocked(sendSMS).mock.calls[0][0]).toBe("+380679876543");
        expect(await AuditLog.countDocuments({ action: "user.created", entityId: "+380679876543" })).toBe(1);

        // cannot sign in before activating; can after
        expect(await authorize({ phoneNumber: "+380679876543", password: "anything-goes-here" })).toBeNull();
        const token = /token=([0-9a-f]{32})/.exec(r.body.activation.link)![1];
        expect((await activateWithToken(token, "first-real-password")).ok).toBe(true);
        expect(await authorize({ phoneNumber: "+380679876543", password: "first-real-password" })).toMatchObject({ role: "master" });
    });

    it("still creates the account when the SMS fails, returning the link for the admin to hand over", async () => {
        await signInAs(cast.admin);
        vi.mocked(sendSMS).mockRejectedValueOnce(new Error("gateway down"));
        vi.spyOn(console, "error").mockImplementation(() => {});
        const r = await call(usersPost, "/api/admin/users", "POST", { name: "Новий Менеджер", phoneNumber: "+380679876544", role: "manager" });
        expect(r.status).toBe(201);
        expect(r.body.activation.sent).toBe(false);
        expect(r.body.activation.link).toBeTruthy();
    });

    it("rejects duplicates, unknown roles and bad input", async () => {
        await signInAs(cast.admin);
        expect((await call(usersPost, "/api/admin/users", "POST", { name: "Дубль Клієнт", phoneNumber: PHONES.client, role: "client" })).status).toBe(409);
        expect((await call(usersPost, "/api/admin/users", "POST", { name: "Хтось Новий", phoneNumber: "+380679876545", role: "wizard" })).status).toBe(400);
        expect((await call(usersPost, "/api/admin/users", "POST", { name: "Х", phoneNumber: "+380679876545", role: "master" })).status).toBe(400);
        expect((await call(usersPost, "/api/admin/users", "POST", { name: "Хтось Новий", phoneNumber: "bad", role: "master" })).status).toBe(400);
        expect(await User.countDocuments({ phoneNumber: "+380679876545" })).toBe(0);
    });

    it("lists users with pending/active flags and never returns password hashes", async () => {
        await signInAs(cast.admin);
        await User.create({ name: "Очікує", phoneNumber: "+380671110000", role: "client" });
        const r = await call(usersGet, "/api/admin/users?limit=100");
        expect(JSON.stringify(r.body)).not.toMatch(/\$2[aby]\$/);
        expect(JSON.stringify(r.body)).not.toContain("password\"");
        expect(r.body.items.find((u: { phoneNumber: string }) => u.phoneNumber === "+380671110000")).toMatchObject({ pendingActivation: true, active: true });
        expect((await call(usersGet, "/api/admin/users?role=master")).body.total).toBe(2);
        expect((await call(usersGet, "/api/admin/users?q=Ольга")).body.items).toHaveLength(1);
        expect((await call(usersGet, "/api/admin/users?limit=999")).status).toBe(400);
    });
});

describe("changing roles and deactivating", () => {
    it("a role change takes effect for the very next guarded call", async () => {
        await signInAs(cast.admin);
        expect((await patch(PHONES.client2, { role: "manager" })).status).toBe(200);
        await signInAs({ ...cast.client2, role: "manager" });
        expect((await call(jobsPost, "/api/jobs", "POST", { name: "Іван Петренко", phoneNumber: "+380671234567", description: "Приніс на ремонт кавомашину", device: { brand: "Saeco" } })).status).toBe(201);
        const log = (await AuditLog.findOne({ action: "user.updated", entityId: PHONES.client2 }).lean()) as unknown as { details: Record<string, unknown> };
        expect(log.details).toMatchObject({ from: { role: "client", active: true }, to: { role: "manager" } });
    });

    it("a deactivated user cannot log in and an existing session loses access", async () => {
        await signInAs(cast.admin);
        expect((await patch(PHONES.master, { active: false })).status).toBe(200);
        expect(await authorize({ phoneNumber: PHONES.master, password: TEST_PASSWORD })).toBeNull();
        const jwt = authOptions.callbacks!.jwt!;
        const token = (await jwt({ token: { phoneNumber: PHONES.master, role: "master", allowedPages: ["workshop-queue"] } } as never)) as { disabled: boolean; allowedPages: string[] };
        expect(token).toMatchObject({ disabled: true, allowedPages: [] });
        await signInAs(cast.master, { disabled: token.disabled });
        expect((await call(jobsGet, "/api/jobs")).status).toBe(401);
        // reactivation restores access
        await signInAs(cast.admin);
        expect((await patch(PHONES.master, { active: true })).status).toBe(200);
        expect(await authorize({ phoneNumber: PHONES.master, password: TEST_PASSWORD })).not.toBeNull();
    });

    it("an admin cannot demote or deactivate themselves", async () => {
        await signInAs(cast.admin);
        await makeUser("+380670009998", "admin", "Другий адмін");
        expect((await patch(PHONES.admin, { role: "manager" })).status).toBe(409);
        expect((await patch(PHONES.admin, { active: false })).status).toBe(409);
        expect((await User.findOne({ phoneNumber: PHONES.admin }).lean())!.role).toBe("admin");
    });

    it("the last active admin can never be removed, but any admin can be once another exists", async () => {
        const second = await makeUser("+380670009998", "admin", "Другий адмін");
        await signInAs(second);
        expect((await patch(PHONES.admin, { active: false })).status).toBe(200);
        // now `second` is the only active admin; a deactivated admin cannot rescue them
        await signInAs(second);
        expect((await patch(PHONES.admin, { role: "manager" })).status).toBe(200); // already inactive, still allowed to edit
        const third = await makeUser("+380670009997", "admin", "Третій");
        await signInAs(third);
        expect((await patch(second.phoneNumber, { active: false })).status).toBe(200);
        expect((await patch(third.phoneNumber, { active: false })).status).toBe(409);
    });

    it("defence in depth: a stale session of an already-deactivated admin cannot remove the only remaining active admin", async () => {
        const stale = await makeUser("+380670009996", "admin", "Звільнений адмін", { active: false });
        await signInAs(stale); // the session still claims to be fine; the DB says the account is inactive
        const r = await patch(PHONES.admin, { active: false });
        expect(r.status).toBe(409);
        expect((await User.findOne({ phoneNumber: PHONES.admin }).lean())!.active).toBe(true);
    });

    it("rejects unknown users, unknown roles, empty and malformed requests", async () => {
        await signInAs(cast.admin);
        expect((await patch("+380679990099", { active: false })).status).toBe(404);
        expect((await patch(PHONES.client, { role: "wizard" })).status).toBe(400);
        expect((await patch(PHONES.client, {})).status).toBe(400);
        expect((await patch("not-a-phone", { active: false })).status).toBe(400);
        expect((await patch(PHONES.client, { role: 5 })).status).toBe(400);
    });

    it("accepts the phone in URL-encoded and national forms", async () => {
        await signInAs(cast.admin);
        expect((await patch("%2B380670000007", { active: false })).status).toBe(200);
        expect((await patch("0670000007", { active: true })).status).toBe(200);
    });
});

describe("audit log", () => {
    it("filters by entity, user and action, and paginates newest first", async () => {
        await signInAs(cast.admin);
        await call(usersPost, "/api/admin/users", "POST", { name: "Новий Майстер", phoneNumber: "+380679876543", role: "master" });
        await patch(PHONES.client, { active: false });
        await patch(PHONES.client, { active: true });
        const all = await call(auditGet, "/api/admin/audit-log");
        expect(all.body.total).toBe(3);
        expect(all.body.items[0].action).toBe("user.updated"); // newest first
        expect((await call(auditGet, "/api/admin/audit-log?action=user.created")).body.total).toBe(1);
        expect((await call(auditGet, `/api/admin/audit-log?entityId=${encodeURIComponent(PHONES.client)}`)).body.total).toBe(2);
        expect((await call(auditGet, `/api/admin/audit-log?userPhone=${encodeURIComponent(PHONES.admin)}`)).body.total).toBe(3);
        expect((await call(auditGet, "/api/admin/audit-log?limit=1&page=2")).body.items).toHaveLength(1);
        expect((await call(auditGet, "/api/admin/audit-log?entityType=nonsense")).status).toBe(400);
    });

    it("never records secrets (passwords, OTP codes, activation tokens)", async () => {
        await signInAs(cast.admin);
        const created = await call(usersPost, "/api/admin/users", "POST", { name: "Новий Майстер", phoneNumber: "+380679876543", role: "master" });
        const token = /token=([0-9a-f]{32})/.exec(created.body.activation.link)![1];
        await activateWithToken(token, "super-secret-password");
        const dump = JSON.stringify(await AuditLog.find().lean());
        expect(dump).not.toContain(token);
        expect(dump).not.toContain("super-secret-password");
        expect(dump).not.toMatch(/\$2[aby]\$/);
    });
});
