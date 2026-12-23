import { describe, it, expect, beforeEach } from "vitest";
import bcrypt from "bcryptjs";
import { authOptions } from "@/lib/auth";
import User from "@/models/user";
import Role from "@/models/role";
import RateLimit from "@/models/rateLimit";
import { makeCast, makeUser, TEST_PASSWORD, PHONES, seedRoles } from "../helpers";
import { invalidateRoleCache } from "@/lib/role-cache";
import { RATE_LIMITS } from "@/config/constants";

type Authorize = (c: Record<string, unknown>) => Promise<{ id: string; phoneNumber: string; role: string; name: string | null } | null>;
const authorize = (authOptions.providers[0] as unknown as { options: { authorize: Authorize } }).options.authorize;
const login = (phoneNumber: unknown, password: unknown) => authorize({ phoneNumber, password });

beforeEach(async () => {
    await makeCast();
});

describe("credentials login", () => {
    it("accepts the right phone + password and returns identity and role", async () => {
        const u = await login(PHONES.manager, TEST_PASSWORD);
        expect(u).toMatchObject({ phoneNumber: PHONES.manager, role: "manager", name: "Менеджер Ольга" });
    });

    it("accepts any formatting of the same phone", async () => {
        expect((await login("0670000002", TEST_PASSWORD))?.phoneNumber).toBe(PHONES.manager);
        expect((await login("+38 (067) 000-00-02", TEST_PASSWORD))?.phoneNumber).toBe(PHONES.manager);
    });

    it("rejects a wrong password, an unknown phone and malformed input with the same null", async () => {
        expect(await login(PHONES.manager, "wrong-password")).toBeNull();
        expect(await login("+380679998888", TEST_PASSWORD)).toBeNull();
        expect(await login("garbage", TEST_PASSWORD)).toBeNull();
        expect(await login(PHONES.manager, "")).toBeNull();
        expect(await login(PHONES.manager, undefined)).toBeNull();
        expect(await login(undefined, undefined)).toBeNull();
    });

    it("rejects pending accounts (no password) and deactivated accounts", async () => {
        await User.create({ name: "Pending", phoneNumber: "+380671110000", role: "client" });
        expect(await login("+380671110000", "anything-at-all")).toBeNull();
        await User.updateOne({ phoneNumber: PHONES.master }, { $set: { active: false } });
        expect(await login(PHONES.master, TEST_PASSWORD)).toBeNull();
    });

    it("rate-limits attempts per normalized phone, even for the right password", async () => {
        for (let i = 0; i < RATE_LIMITS.login.max; i++) await login(PHONES.client, "bad-password-x");
        expect(await login(PHONES.client, TEST_PASSWORD)).toBeNull();
        // other phones are unaffected
        expect(await login(PHONES.client2, TEST_PASSWORD)).not.toBeNull();
        expect(await RateLimit.countDocuments({ key: `login:${PHONES.client}` })).toBe(1);
    });

    it("never stores or compares plaintext: the password column is a bcrypt hash", async () => {
        const doc = await User.findOne({ phoneNumber: PHONES.admin }).lean();
        expect(doc!.password).toMatch(/^\$2[aby]\$/);
        expect(await bcrypt.compare(TEST_PASSWORD, doc!.password!)).toBe(true);
    });
});

describe("jwt callback", () => {
    const jwt = authOptions.callbacks!.jwt!;
    const session = authOptions.callbacks!.session!;
    const call = (token: Record<string, unknown>, user?: unknown) => jwt({ token, user } as never) as Promise<Record<string, unknown>>;

    it("puts identity, role and flattened allowed pages in the token at sign-in", async () => {
        const token = await call({}, { id: "1", phoneNumber: PHONES.master, role: "master", name: "Майстер Петро" });
        expect(token).toMatchObject({ phoneNumber: PHONES.master, role: "master", allowedPages: ["workshop-queue"], disabled: false });
    });

    it("propagates a role change on the next refresh (no re-login needed)", async () => {
        const token = await call({ phoneNumber: PHONES.client, role: "client" });
        expect(token.allowedPages).toEqual(["my-orders"]);
        await User.updateOne({ phoneNumber: PHONES.client }, { $set: { role: "manager" } });
        expect((await call(token)).allowedPages).toEqual(["clients", "front-jobs", "front-products"]);
    });

    it("propagates a role-permission edit once the role cache is invalidated", async () => {
        await Role.updateOne({ slug: "master" }, { $set: { groups: ["workshop", "front"] } });
        invalidateRoleCache();
        expect(((await call({ phoneNumber: PHONES.master, role: "master" })).allowedPages as string[]).sort()).toEqual(["clients", "front-jobs", "front-products", "workshop-queue"]);
    });

    it("strips all access when the account is deactivated or deleted", async () => {
        await User.updateOne({ phoneNumber: PHONES.manager }, { $set: { active: false } });
        expect(await call({ phoneNumber: PHONES.manager, role: "manager", allowedPages: ["front-jobs"] })).toMatchObject({ disabled: true, allowedPages: [] });
        await User.deleteOne({ phoneNumber: PHONES.manager2 });
        expect(await call({ phoneNumber: PHONES.manager2, role: "manager", allowedPages: ["front-jobs"] })).toMatchObject({ disabled: true, allowedPages: [] });
    });

    it("gives a user whose role no longer exists no pages (fail closed)", async () => {
        await makeUser("+380671119999", "ghost-role");
        expect((await call({ phoneNumber: "+380671119999" })).allowedPages).toEqual([]);
    });

    it("maps the token onto the session", async () => {
        const out = (await session({ session: { user: {}, expires: "" }, token: { role: "admin", allowedPages: ["users"], phoneNumber: "+380670000001", disabled: false, name: "A" } } as never)) as { user: Record<string, unknown> };
        expect(out.user).toMatchObject({ role: "admin", allowedPages: ["users"], phoneNumber: "+380670000001", disabled: false, name: "A" });
    });
});

describe("seeding", () => {
    it("is idempotent and keeps edits made to system roles", async () => {
        await Role.updateOne({ slug: "manager" }, { $set: { groups: ["front", "workshop"] } });
        await seedRoles();
        expect((await Role.findOne({ slug: "manager" }).lean())!.groups).toEqual(["front", "workshop"]);
        expect(await Role.countDocuments()).toBe(4);
    });
});
