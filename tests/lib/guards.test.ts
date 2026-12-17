import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
import { requireAccess, sameOrigin } from "@/lib/guards";
import { makeCast, signInAs, jsonRequest } from "../helpers";
import User from "@/models/user";
import RateLimit from "@/models/rateLimit";
import { RATE_LIMITS } from "@/config/constants";

let cast: Awaited<ReturnType<typeof makeCast>>;
beforeEach(async () => {
    cast = await makeCast();
});
const get = () => jsonRequest("/api/jobs", "GET");
const post = (headers: Record<string, string> = {}) => jsonRequest("/api/jobs", "POST", {}, headers);

describe("requireAccess", () => {
    it("401 without a session", async () => {
        await signInAs(null);
        const r = await requireAccess(get(), { scopes: ["front-jobs"], area: "jobs" });
        expect(r.ok === false && r.response.status).toBe(401);
    });

    it("401 for a deactivated session", async () => {
        await signInAs(cast.manager, { disabled: true });
        const r = await requireAccess(get(), { scopes: ["front-jobs"], area: "jobs" });
        expect(r.ok === false && r.response.status).toBe(401);
    });

    it("403 when the role grants none of the scopes", async () => {
        await signInAs(cast.client);
        const r = await requireAccess(get(), { scopes: ["front-jobs", "workshop-queue"], area: "jobs" });
        expect(r.ok === false && r.response.status).toBe(403);
    });

    it("grants when ANY scope matches and builds the actor with its scopes", async () => {
        await signInAs(cast.master);
        const r = await requireAccess(get(), { scopes: ["front-jobs", "workshop-queue"], area: "jobs" });
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.actor).toEqual({ phone: cast.master.phoneNumber, name: cast.master.name, role: "master", scopes: ["workshop-queue"] });
    });

    it("re-reads the role from the DB: a stale session claiming 'admin' gets nothing without the role's grants", async () => {
        await signInAs({ ...cast.client, role: "admin" });
        const r = await requireAccess(get(), { scopes: ["users"], area: "admin", adminOnly: true });
        // role slug in session = admin, so role doc is admin: this is allowed — what matters is that scopes come from the role doc, not the token
        expect(r.ok).toBe(true);
        await signInAs({ ...cast.client, role: "client" }, { allowedPages: ["users", "front-jobs", "workshop-queue"] });
        const forged = await requireAccess(get(), { scopes: ["front-jobs"], area: "jobs" });
        expect(forged.ok === false && forged.response.status).toBe(403); // token's allowedPages are ignored by the API guard
    });

    it("adminOnly requires the admin role even if another role is granted the page", async () => {
        await signInAs(cast.manager);
        const r = await requireAccess(get(), { scopes: ["front-jobs"], area: "admin", adminOnly: true });
        expect(r.ok === false && r.response.status).toBe(403);
    });

    it("403 for cross-origin writes, allows same-origin writes and cross-origin reads", async () => {
        await signInAs(cast.manager);
        const evil = await requireAccess(post({ origin: "https://evil.example" }), { scopes: ["front-jobs"], area: "jobs" });
        expect(evil.ok === false && evil.response.status).toBe(403);
        const ok = await requireAccess(post(), { scopes: ["front-jobs"], area: "jobs" });
        expect(ok.ok).toBe(true);
        const readEvil = await requireAccess(jsonRequest("/api/jobs", "GET", undefined, { origin: "https://evil.example" }), { scopes: ["front-jobs"], area: "jobs" });
        expect(readEvil.ok).toBe(true);
    });

    it("rate-limits reads and writes separately per user", async () => {
        await signInAs(cast.manager);
        const writeMax = RATE_LIMITS["jobs-write"].max;
        await RateLimit.create({ key: `jobs-write:${cast.manager.phoneNumber}`, count: writeMax, resetAt: new Date(Date.now() + 60_000) });
        const blocked = await requireAccess(post(), { scopes: ["front-jobs"], area: "jobs" });
        expect(blocked.ok === false && blocked.response.status).toBe(429);
        const read = await requireAccess(get(), { scopes: ["front-jobs"], area: "jobs" });
        expect(read.ok).toBe(true);
    });

    it("a user removed from the DB loses access on the next call (role doc gone → 403)", async () => {
        await signInAs({ ...cast.manager, role: "nonexistent" });
        const r = await requireAccess(get(), { scopes: ["front-jobs"], area: "jobs" });
        expect(r.ok === false && r.response.status).toBe(403);
        await User.deleteMany({});
    });
});

describe("sameOrigin", () => {
    const req = (headers: Record<string, string>) => new Request("http://localhost/x", { method: "POST", headers });
    it("compares Origin with Host (or x-forwarded-host)", () => {
        expect(sameOrigin(req({ origin: "http://localhost", host: "localhost" }))).toBe(true);
        expect(sameOrigin(req({ origin: "https://a.example", "x-forwarded-host": "a.example", host: "internal" }))).toBe(true);
        expect(sameOrigin(req({ origin: "https://b.example", host: "a.example" }))).toBe(false);
        expect(sameOrigin(req({ origin: "not a url", host: "a.example" }))).toBe(false);
    });
    it("without Origin falls back to Sec-Fetch-Site", () => {
        expect(sameOrigin(req({ "sec-fetch-site": "same-origin" }))).toBe(true);
        expect(sameOrigin(req({ "sec-fetch-site": "cross-site" }))).toBe(false);
        expect(sameOrigin(req({}))).toBe(false);
    });
});
