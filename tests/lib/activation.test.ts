import { describe, it, expect } from "vitest";
import bcrypt from "bcryptjs";
import User from "@/models/user";
import { generateActivationToken, hashActivationToken, buildActivationLink, issueActivationToken, activateWithToken } from "@/lib/activation";
import { ACTIVATION_TOKEN_TTL_MS } from "@/config/constants";

const PHONE = "+380671230000";
const pending = () => User.create({ name: "Гість", phoneNumber: PHONE, role: "client" });

describe("activation tokens", () => {
    it("are 128-bit hex and unique; only a hash is stored", async () => {
        const a = generateActivationToken();
        expect(a).toMatch(/^[0-9a-f]{32}$/);
        expect(generateActivationToken()).not.toBe(a);
        await pending();
        const token = (await issueActivationToken(PHONE))!;
        const stored = await User.findOne({ phoneNumber: PHONE }).lean();
        expect(stored?.activationTokenHash).toBe(hashActivationToken(token));
        expect(JSON.stringify(stored)).not.toContain(token);
    });

    it("builds a link from the site origin, ignoring a path", () => {
        expect(buildActivationLink("https://www.saeco-remont.com.ua/api/jobs", "abc")).toBe("https://www.saeco-remont.com.ua/activate?token=abc");
        expect(buildActivationLink(undefined, "abc")).toBe("http://localhost:3000/activate?token=abc");
    });

    it("are only issued for pending accounts", async () => {
        await User.create({ name: "X", phoneNumber: PHONE, role: "client", password: await bcrypt.hash("whatever123", 4) });
        expect(await issueActivationToken(PHONE)).toBeNull();
        expect(await issueActivationToken("+380679999999")).toBeNull();
    });
});

describe("activateWithToken", () => {
    it("sets a bcrypt password and consumes the token", async () => {
        await pending();
        const token = (await issueActivationToken(PHONE))!;
        expect(await activateWithToken(token, "brand-new-password")).toEqual({ ok: true, phoneNumber: PHONE });
        const user = await User.findOne({ phoneNumber: PHONE }).lean();
        expect(await bcrypt.compare("brand-new-password", user!.password!)).toBe(true);
        expect(user!.activationTokenHash).toBeUndefined();
        expect(await activateWithToken(token, "another-password")).toEqual({ ok: false, reason: "invalid" });
    });

    it("rejects unknown tokens", async () => {
        await pending();
        expect(await activateWithToken("0".repeat(32), "brand-new-password")).toEqual({ ok: false, reason: "invalid" });
    });

    it("rejects an expired token without setting a password", async () => {
        await pending();
        const token = (await issueActivationToken(PHONE))!;
        const later = new Date(Date.now() + ACTIVATION_TOKEN_TTL_MS + 1000);
        expect(await activateWithToken(token, "brand-new-password", later)).toEqual({ ok: false, reason: "expired" });
        expect((await User.findOne({ phoneNumber: PHONE }).lean())!.password).toBeUndefined();
    });

    it("lets exactly one of many concurrent uses win", async () => {
        await pending();
        const token = (await issueActivationToken(PHONE))!;
        const results = await Promise.all(Array.from({ length: 6 }, (_, i) => activateWithToken(token, `password-number-${i}`)));
        expect(results.filter((r) => r.ok)).toHaveLength(1);
    });

    it("re-issuing invalidates the previous link", async () => {
        await pending();
        const first = (await issueActivationToken(PHONE))!;
        const second = (await issueActivationToken(PHONE))!;
        expect((await activateWithToken(first, "brand-new-password")).ok).toBe(false);
        expect((await activateWithToken(second, "brand-new-password")).ok).toBe(true);
    });
});
