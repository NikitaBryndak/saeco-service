import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import PhoneVerification, { type OtpPurpose } from "@/models/phoneVerification";
import { connectToDatabase } from "@/lib/mongodb";
import { OTP_EXPIRY_MS, OTP_LENGTH, OTP_MAX_ATTEMPTS, OTP_VERIFIED_TTL_MS } from "@/config/constants";

const hashCode = (code: string): string => createHash("sha256").update(code).digest("hex");

function hashesEqual(a: string, b: string): boolean {
    const ba = Buffer.from(a, "hex");
    const bb = Buffer.from(b, "hex");
    return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Creates a fresh code for the phone (replacing any unverified one) and returns it in clear for sending. */
export async function issueOtp(phoneNumber: string, purpose: OtpPurpose): Promise<string> {
    await connectToDatabase();
    await PhoneVerification.deleteMany({ phoneNumber, purpose, verified: false });
    const code = String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, "0");
    await PhoneVerification.create({ phoneNumber, purpose, otpHash: hashCode(code), expiresAt: new Date(Date.now() + OTP_EXPIRY_MS) });
    return code;
}

export type OtpVerifyResult =
    | { status: "verified" }
    | { status: "not_found" | "expired" | "locked" }
    | { status: "invalid"; remaining: number };

/**
 * Checks a code. The attempt is counted with a single conditional update BEFORE the comparison, so parallel
 * guesses can never exceed OTP_MAX_ATTEMPTS in total.
 */
export async function verifyOtp(phoneNumber: string, code: string, purpose: OtpPurpose, now = new Date()): Promise<OtpVerifyResult> {
    await connectToDatabase();
    const latest = await PhoneVerification.findOne({ phoneNumber, purpose, verified: false }).sort({ createdAt: -1 }).lean();
    if (!latest) return { status: "not_found" };
    if (latest.expiresAt <= now) {
        await PhoneVerification.deleteOne({ _id: (latest as { _id: unknown })._id });
        return { status: "expired" };
    }
    const id = (latest as { _id: unknown })._id;
    const counted = await PhoneVerification.findOneAndUpdate(
        { _id: id, verified: false, attempts: { $lt: OTP_MAX_ATTEMPTS } },
        { $inc: { attempts: 1 } },
        { new: true },
    ).lean();
    if (!counted) {
        await PhoneVerification.deleteOne({ _id: id });
        return { status: "locked" };
    }
    if (!hashesEqual(counted.otpHash, hashCode(code))) {
        const remaining = Math.max(0, OTP_MAX_ATTEMPTS - counted.attempts);
        if (remaining === 0) await PhoneVerification.deleteOne({ _id: id });
        return { status: "invalid", remaining };
    }
    const marked = await PhoneVerification.findOneAndUpdate({ _id: id, verified: false }, { $set: { verified: true, verifiedAt: now } });
    return marked ? { status: "verified" } : { status: "not_found" };
}

/** Atomically consumes a verified code (single use). True if one existed and was still fresh. */
export async function consumeVerifiedOtp(phoneNumber: string, purpose: OtpPurpose, now = new Date()): Promise<boolean> {
    await connectToDatabase();
    const doc = await PhoneVerification.findOneAndDelete({
        phoneNumber,
        purpose,
        verified: true,
        verifiedAt: { $gte: new Date(now.getTime() - OTP_VERIFIED_TTL_MS) },
    });
    return !!doc;
}
