import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn(async () => ({ provider: "mock", messageId: "m" })), resetSmsState: vi.fn() }));
import { sendSMS } from "@/lib/sms";
import bcrypt from "bcryptjs";
import { POST as sendOtp } from "@/app/api/auth/send-otp/route";
import { POST as verifyOtp } from "@/app/api/auth/verify-otp/route";
import { POST as register } from "@/app/api/auth/register/route";
import { POST as resetPassword } from "@/app/api/auth/reset-password/route";
import { POST as activate } from "@/app/api/auth/activate/route";
import User from "@/models/user";
import AuditLog from "@/models/auditLog";
import { issueActivationToken } from "@/lib/activation";
import { jsonRequest, seedRoles, makeUser, PHONES } from "../helpers";
import { NextRequest } from "next/server";

const call = (handler: (r: NextRequest) => Promise<Response>, url: string, body: unknown, headers: Record<string, string> = {}) =>
    handler(jsonRequest(url, "POST", body, { "x-forwarded-for": "9.9.9.9", ...headers }) as NextRequest);
const lastCode = () => {
    const msg = vi.mocked(sendSMS).mock.calls.at(-1)?.[1] ?? "";
    return /(\d{6})/.exec(msg)?.[1] ?? "";
};
const PHONE = "+380671230001";

beforeEach(async () => {
    vi.mocked(sendSMS).mockClear();
    vi.mocked(sendSMS).mockResolvedValue({ provider: "mock", messageId: "m" });
    await seedRoles();
});

async function fullRegistration(phone = PHONE, password = "my-strong-password", name: string | null = "Марія") {
    await call(sendOtp, "/api/auth/send-otp", { phoneNumber: phone, purpose: "register" });
    await call(verifyOtp, "/api/auth/verify-otp", { phoneNumber: phone, otp: lastCode(), purpose: "register" });
    return call(register, "/api/auth/register", { phoneNumber: phone, password, ...(name ? { name } : {}) });
}

describe("registration flow", () => {
    it("send-otp → verify-otp → register creates a client with a bcrypt password", async () => {
        const res = await fullRegistration();
        expect(res.status).toBe(201);
        const user = await User.findOne({ phoneNumber: PHONE }).lean();
        expect(user).toMatchObject({ name: "Марія", role: "client", active: true });
        expect(await bcrypt.compare("my-strong-password", user!.password!)).toBe(true);
        expect(await AuditLog.countDocuments({ action: "auth.register" })).toBe(1);
    });

    it("cannot register without verifying the phone first", async () => {
        const res = await call(register, "/api/auth/register", { phoneNumber: PHONE, password: "my-strong-password", name: "Марія" });
        expect(res.status).toBe(403);
        expect(await User.countDocuments()).toBe(0);
    });

    it("a verified code cannot be reused for a second registration", async () => {
        await fullRegistration();
        const again = await call(register, "/api/auth/register", { phoneNumber: PHONE, password: "another-password-1", name: "Марія" });
        expect(again.status).toBe(409); // the account already has a password
        const other = await call(register, "/api/auth/register", { phoneNumber: "+380671230002", password: "another-password-1", name: "Марія" });
        expect(other.status).toBe(403); // no verification for that phone
    });

    it("a code verified for one phone does not authorise another", async () => {
        await call(sendOtp, "/api/auth/send-otp", { phoneNumber: PHONE });
        await call(verifyOtp, "/api/auth/verify-otp", { phoneNumber: PHONE, otp: lastCode() });
        const res = await call(register, "/api/auth/register", { phoneNumber: "+380671230003", password: "my-strong-password", name: "Марія" });
        expect(res.status).toBe(403);
    });

    it("requires a name for new accounts and a strong-enough password", async () => {
        const noName = await call(register, "/api/auth/register", { phoneNumber: PHONE, password: "my-strong-password" });
        expect(noName.status).toBe(400);
        const weak = await call(register, "/api/auth/register", { phoneNumber: PHONE, password: "short", name: "Марія" });
        expect(weak.status).toBe(400);
        expect((await weak.json()).field).toBe("password");
        const long = await call(register, "/api/auth/register", { phoneNumber: PHONE, password: "x".repeat(73), name: "Марія" });
        expect(long.status).toBe(400);
    });

    it("rejects malformed bodies and phones with 400 (never 500)", async () => {
        const bad = await sendOtp(new Request("http://localhost/api/auth/send-otp", { method: "POST", body: "{nope" }) as NextRequest);
        expect(bad.status).toBe(400);
        expect((await call(sendOtp, "/api/auth/send-otp", { phoneNumber: "abc" })).status).toBe(400);
        expect((await call(sendOtp, "/api/auth/send-otp", {})).status).toBe(400);
        expect((await call(sendOtp, "/api/auth/send-otp", { phoneNumber: PHONE, purpose: "hack" })).status).toBe(400);
        expect(sendSMS).not.toHaveBeenCalled();
    });

    it("a manager-created pending account is claimed through the same flow, keeping its name", async () => {
        await User.create({ name: "Гість з прийому", phoneNumber: PHONE, role: "client" });
        const res = await fullRegistration(PHONE, "my-strong-password", null);
        expect(res.status).toBe(201);
        const user = await User.findOne({ phoneNumber: PHONE }).lean();
        expect(user!.name).toBe("Гість з прийому");
        expect(user!.password).toBeTruthy();
        expect(await User.countDocuments({ phoneNumber: PHONE })).toBe(1);
    });

    it("cannot hijack an existing account with a password", async () => {
        await makeUser(PHONE, "client");
        const sms = vi.mocked(sendSMS);
        const res = await call(sendOtp, "/api/auth/send-otp", { phoneNumber: PHONE, purpose: "register" });
        expect(res.status).toBe(200); // same generic answer…
        expect(sms).not.toHaveBeenCalled(); // …but no code was sent
    });
});

describe("no account-existence oracle", () => {
    it("send-otp answers identically for known and unknown phones, for both purposes", async () => {
        await makeUser(PHONES.client, "client");
        const answers: unknown[] = [];
        for (const [phone, purpose] of [[PHONES.client, "register"], ["+380671239999", "register"], [PHONES.client, "forgot-password"], ["+380671239998", "forgot-password"]] as const) {
            const res = await call(sendOtp, "/api/auth/send-otp", { phoneNumber: phone, purpose }, { "x-forwarded-for": `1.1.1.${answers.length}` });
            answers.push([res.status, await res.json()]);
        }
        expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
    });
});

describe("send-otp abuse limits", () => {
    it("limits SMS per phone (bombing a victim from many IPs) and per IP (bombing many victims)", async () => {
        const statuses: number[] = [];
        for (let i = 0; i < 4; i++) statuses.push((await call(sendOtp, "/api/auth/send-otp", { phoneNumber: PHONE }, { "x-forwarded-for": `5.5.5.${i}` })).status);
        expect(statuses).toEqual([200, 200, 200, 429]);
        expect(vi.mocked(sendSMS)).toHaveBeenCalledTimes(3);

        vi.mocked(sendSMS).mockClear();
        const ipStatuses: number[] = [];
        for (let i = 0; i < 4; i++) ipStatuses.push((await call(sendOtp, "/api/auth/send-otp", { phoneNumber: `+38067123100${i}` }, { "x-forwarded-for": "6.6.6.6" })).status);
        expect(ipStatuses).toEqual([200, 200, 200, 429]);
    });

    it("reports a gateway failure as 502 without leaking the provider error", async () => {
        vi.mocked(sendSMS).mockRejectedValueOnce(new Error("Kyivstar token request failed (403): secret details"));
        vi.spyOn(console, "error").mockImplementation(() => {});
        const res = await call(sendOtp, "/api/auth/send-otp", { phoneNumber: PHONE });
        expect(res.status).toBe(502);
        expect(JSON.stringify(await res.json())).not.toContain("Kyivstar");
    });
});

describe("verify-otp", () => {
    it("reports remaining attempts, then locks", async () => {
        await call(sendOtp, "/api/auth/send-otp", { phoneNumber: PHONE });
        const code = lastCode();
        const wrong = code === "000000" ? "111111" : "000000";
        const first = await call(verifyOtp, "/api/auth/verify-otp", { phoneNumber: PHONE, otp: wrong });
        expect(first.status).toBe(400);
        expect((await first.json()).message).toContain("4");
        for (let i = 0; i < 4; i++) await call(verifyOtp, "/api/auth/verify-otp", { phoneNumber: PHONE, otp: wrong });
        const afterLock = await call(verifyOtp, "/api/auth/verify-otp", { phoneNumber: PHONE, otp: code });
        expect(afterLock.status).toBe(400);
    });

    it("requires exactly six digits", async () => {
        expect((await call(verifyOtp, "/api/auth/verify-otp", { phoneNumber: PHONE, otp: "123" })).status).toBe(400);
    });
});

describe("password reset", () => {
    it("resets only after OTP verification and logs it", async () => {
        await makeUser(PHONES.client, "client");
        await call(sendOtp, "/api/auth/send-otp", { phoneNumber: PHONES.client, purpose: "forgot-password" });
        expect(vi.mocked(sendSMS).mock.calls[0][1]).toContain("відновлення");
        const premature = await call(resetPassword, "/api/auth/reset-password", { phoneNumber: PHONES.client, password: "brand-new-password" });
        expect(premature.status).toBe(403);
        await call(verifyOtp, "/api/auth/verify-otp", { phoneNumber: PHONES.client, otp: lastCode(), purpose: "forgot-password" });
        const ok = await call(resetPassword, "/api/auth/reset-password", { phoneNumber: PHONES.client, password: "brand-new-password" });
        expect(ok.status).toBe(200);
        const user = await User.findOne({ phoneNumber: PHONES.client }).lean();
        expect(await bcrypt.compare("brand-new-password", user!.password!)).toBe(true);
        expect(await AuditLog.countDocuments({ action: "auth.password_reset" })).toBe(1);
        const replay = await call(resetPassword, "/api/auth/reset-password", { phoneNumber: PHONES.client, password: "yet-another-password" });
        expect(replay.status).toBe(403);
    });

    it("a register-purpose verification cannot be used to reset a password", async () => {
        await makeUser(PHONES.client, "client");
        await call(sendOtp, "/api/auth/send-otp", { phoneNumber: "+380671230077" });
        await call(verifyOtp, "/api/auth/verify-otp", { phoneNumber: "+380671230077", otp: lastCode() });
        const res = await call(resetPassword, "/api/auth/reset-password", { phoneNumber: PHONES.client, password: "brand-new-password" });
        expect(res.status).toBe(403);
    });

    it("does not reset deactivated accounts", async () => {
        await makeUser(PHONES.client, "client", "X", { active: false });
        await call(sendOtp, "/api/auth/send-otp", { phoneNumber: PHONES.client, purpose: "forgot-password" });
        expect(vi.mocked(sendSMS)).not.toHaveBeenCalled();
    });
});

describe("activation link", () => {
    it("sets the first password once, then the link is dead", async () => {
        await User.create({ name: "Гість", phoneNumber: PHONE, role: "client" });
        const token = (await issueActivationToken(PHONE))!;
        const ok = await call(activate, "/api/auth/activate", { token, password: "my-strong-password" });
        expect(ok.status).toBe(200);
        const again = await call(activate, "/api/auth/activate", { token, password: "my-strong-password" });
        expect(again.status).toBe(400);
        expect((await User.findOne({ phoneNumber: PHONE }).lean())!.password).toBeTruthy();
    });

    it("rejects malformed tokens and weak passwords before touching the DB", async () => {
        expect((await call(activate, "/api/auth/activate", { token: "short", password: "my-strong-password" })).status).toBe(400);
        expect((await call(activate, "/api/auth/activate", { token: "a".repeat(32), password: "x" })).status).toBe(400);
        expect((await call(activate, "/api/auth/activate", { token: "a".repeat(32), password: "my-strong-password" })).status).toBe(400);
    });

    it("limits guessing per IP", async () => {
        const statuses: number[] = [];
        for (let i = 0; i < 12; i++) statuses.push((await call(activate, "/api/auth/activate", { token: "a".repeat(32), password: "my-strong-password" }, { "x-forwarded-for": "7.7.7.7" })).status);
        expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
        expect(statuses.slice(10)).toEqual([429, 429]);
    });
});
