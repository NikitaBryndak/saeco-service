import { describe, it, expect } from "vitest";
import { issueOtp, verifyOtp, consumeVerifiedOtp } from "@/lib/otp";
import PhoneVerification from "@/models/phoneVerification";
import { OTP_LENGTH, OTP_MAX_ATTEMPTS, OTP_VERIFIED_TTL_MS } from "@/config/constants";

const PHONE = "+380671112233";
const wrongCode = (code: string) => (code === "000000" ? "111111" : "000000");

describe("OTP", () => {
    it("issues a fixed-length numeric code and stores only its hash", async () => {
        const code = await issueOtp(PHONE, "register");
        expect(code).toMatch(new RegExp(`^\\d{${OTP_LENGTH}}$`));
        const doc = await PhoneVerification.findOne({ phoneNumber: PHONE }).lean();
        expect(doc?.otpHash).not.toContain(code);
        expect(doc?.otpHash).toHaveLength(64);
    });

    it("verifies the right code", async () => {
        const code = await issueOtp(PHONE, "register");
        expect(await verifyOtp(PHONE, code, "register")).toEqual({ status: "verified" });
    });

    it("counts down remaining attempts on wrong codes and locks after the maximum", async () => {
        const code = await issueOtp(PHONE, "register");
        for (let i = 1; i < OTP_MAX_ATTEMPTS; i++) {
            expect(await verifyOtp(PHONE, wrongCode(code), "register")).toEqual({ status: "invalid", remaining: OTP_MAX_ATTEMPTS - i });
        }
        expect(await verifyOtp(PHONE, wrongCode(code), "register")).toEqual({ status: "invalid", remaining: 0 });
        // The record is destroyed at the limit: even the right code no longer works.
        expect((await verifyOtp(PHONE, code, "register")).status).toBe("not_found");
    });

    it("cannot be brute-forced by parallel guesses: total attempts never exceed the limit", async () => {
        const code = await issueOtp(PHONE, "register");
        const guesses = Array.from({ length: 30 }, (_, i) => String(i).padStart(OTP_LENGTH, "0")).filter((g) => g !== code);
        const results = await Promise.all(guesses.map((g) => verifyOtp(PHONE, g, "register")));
        expect(results.filter((r) => r.status === "invalid").length).toBeLessThanOrEqual(OTP_MAX_ATTEMPTS);
        expect(results.filter((r) => r.status === "verified")).toHaveLength(0);
    });

    it("rejects an expired code and removes it", async () => {
        const code = await issueOtp(PHONE, "register");
        const later = new Date(Date.now() + 11 * 60_000);
        expect((await verifyOtp(PHONE, code, "register", later)).status).toBe("expired");
        expect(await PhoneVerification.countDocuments({ phoneNumber: PHONE })).toBe(0);
    });

    it("a new code replaces the old one (the old code stops working)", async () => {
        const first = await issueOtp(PHONE, "register");
        const second = await issueOtp(PHONE, "register");
        expect(await PhoneVerification.countDocuments({ phoneNumber: PHONE, verified: false })).toBe(1);
        if (first !== second) expect((await verifyOtp(PHONE, first, "register")).status).toBe("invalid");
        expect((await verifyOtp(PHONE, second, "register")).status).toBe("verified");
    });

    it("keeps purposes separate", async () => {
        const code = await issueOtp(PHONE, "register");
        expect((await verifyOtp(PHONE, code, "forgot-password")).status).toBe("not_found");
        expect((await verifyOtp(PHONE, code, "register")).status).toBe("verified");
    });

    it("keeps phones separate", async () => {
        const code = await issueOtp(PHONE, "register");
        expect((await verifyOtp("+380679998877", code, "register")).status).toBe("not_found");
    });

    it("verifying twice does not work (a verified code is consumed only by the exchange step)", async () => {
        const code = await issueOtp(PHONE, "register");
        await verifyOtp(PHONE, code, "register");
        expect((await verifyOtp(PHONE, code, "register")).status).toBe("not_found");
    });
});

describe("consumeVerifiedOtp", () => {
    it("is single use", async () => {
        const code = await issueOtp(PHONE, "register");
        await verifyOtp(PHONE, code, "register");
        expect(await consumeVerifiedOtp(PHONE, "register")).toBe(true);
        expect(await consumeVerifiedOtp(PHONE, "register")).toBe(false);
    });

    it("is single use under concurrency", async () => {
        const code = await issueOtp(PHONE, "register");
        await verifyOtp(PHONE, code, "register");
        const results = await Promise.all(Array.from({ length: 10 }, () => consumeVerifiedOtp(PHONE, "register")));
        expect(results.filter(Boolean)).toHaveLength(1);
    });

    it("fails without a prior verification", async () => {
        await issueOtp(PHONE, "register");
        expect(await consumeVerifiedOtp(PHONE, "register")).toBe(false);
    });

    it("fails once the verified window has passed", async () => {
        const code = await issueOtp(PHONE, "register");
        await verifyOtp(PHONE, code, "register");
        expect(await consumeVerifiedOtp(PHONE, "register", new Date(Date.now() + OTP_VERIFIED_TTL_MS + 60_000))).toBe(false);
    });

    it("does not cross purposes", async () => {
        const code = await issueOtp(PHONE, "register");
        await verifyOtp(PHONE, code, "register");
        expect(await consumeVerifiedOtp(PHONE, "forgot-password")).toBe(false);
    });
});
