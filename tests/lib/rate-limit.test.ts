import { describe, it, expect } from "vitest";
import mongoose from "mongoose";
import { checkRateLimit, requireRateLimit, getServerIp } from "@/lib/rate-limit";
import RateLimit from "@/models/rateLimit";

describe("checkRateLimit", () => {
    it("allows up to max then blocks, with a retry-after hint", async () => {
        for (let i = 0; i < 3; i++) expect((await checkRateLimit("t", "a", 3, 60_000)).allowed).toBe(true);
        const blocked = await checkRateLimit("t", "a", 3, 60_000);
        expect(blocked.allowed).toBe(false);
        expect(blocked.retryAfterMs).toBeGreaterThan(0);
        expect(blocked.retryAfterMs).toBeLessThanOrEqual(60_000);
    });

    it("never lets concurrent requests exceed the limit", async () => {
        const results = await Promise.all(Array.from({ length: 40 }, () => checkRateLimit("race", "x", 5, 60_000)));
        expect(results.filter((r) => r.allowed)).toHaveLength(5);
        const doc = (await RateLimit.findOne({ key: "race:x" }).lean()) as unknown as { count: number };
        expect(doc.count).toBe(5);
    });

    it("isolates namespaces and identifiers", async () => {
        expect((await checkRateLimit("n1", "a", 1, 60_000)).allowed).toBe(true);
        expect((await checkRateLimit("n1", "a", 1, 60_000)).allowed).toBe(false);
        expect((await checkRateLimit("n2", "a", 1, 60_000)).allowed).toBe(true);
        expect((await checkRateLimit("n1", "b", 1, 60_000)).allowed).toBe(true);
    });

    it("opens a new window once the old one expired", async () => {
        expect((await checkRateLimit("w", "a", 1, 60_000)).allowed).toBe(true);
        expect((await checkRateLimit("w", "a", 1, 60_000)).allowed).toBe(false);
        await RateLimit.updateOne({ key: "w:a" }, { $set: { resetAt: new Date(Date.now() - 1000) } });
        expect((await checkRateLimit("w", "a", 1, 60_000)).allowed).toBe(true);
        expect((await checkRateLimit("w", "a", 1, 60_000)).allowed).toBe(false);
    });

    it("creates a TTL index so expired windows disappear without a job", async () => {
        await RateLimit.init();
        const indexes = await mongoose.connection.collection("ratelimits").indexes();
        expect(indexes.some((i) => i.key.resetAt === 1 && i.expireAfterSeconds === 0)).toBe(true);
    });
});

describe("requireRateLimit", () => {
    it("returns a 429 with Retry-After when the preset is exhausted", async () => {
        const phone = "+380670009999";
        let last: Awaited<ReturnType<typeof requireRateLimit>> = { ok: true };
        for (let i = 0; i < 4; i++) last = await requireRateLimit("send-otp-phone", phone); // preset max is 3
        expect(last.ok).toBe(false);
        if (!last.ok) {
            expect(last.response.status).toBe(429);
            expect(Number(last.response.headers.get("Retry-After"))).toBeGreaterThan(0);
        }
    });
});

describe("getServerIp", () => {
    const req = (headers: Record<string, string>) => new Request("http://x", { headers });
    it("takes the first x-forwarded-for hop (set by the proxy, not the client's tail)", () => {
        expect(getServerIp(req({ "x-forwarded-for": "1.1.1.1, 2.2.2.2" }))).toBe("1.1.1.1");
    });
    it("falls back to x-real-ip then 'unknown'", () => {
        expect(getServerIp(req({ "x-real-ip": "3.3.3.3" }))).toBe("3.3.3.3");
        expect(getServerIp(req({}))).toBe("unknown");
    });
});
