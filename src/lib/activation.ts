import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import User from "@/models/user";
import { connectToDatabase } from "@/lib/mongodb";
import { ACTIVATION_TOKEN_TTL_MS, BCRYPT_SALT_ROUNDS } from "@/config/constants";

/**
 * Magic-link onboarding for clients registered in person by a manager: a pending account (no password) is created and
 * the client receives an SMS link. Only the SHA-256 of the 128-bit token is stored; the link works until the password
 * is set or it expires, and is single-use (setting the password clears it).
 */
export const generateActivationToken = (): string => randomBytes(16).toString("hex");
export const hashActivationToken = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

export function buildActivationLink(baseUrl: string | undefined, token: string): string {
    const base = (baseUrl || "http://localhost:3000").replace(/\/$/, "");
    let origin = base;
    try {
        origin = new URL(base).origin;
    } catch {
        /* keep as given */
    }
    return `${origin}/activate?token=${token}`;
}

/** Issues (or re-issues) an activation token for a pending user; returns the clear token for the SMS. */
export async function issueActivationToken(phoneNumber: string, now = new Date()): Promise<string | null> {
    await connectToDatabase();
    const token = generateActivationToken();
    const updated = await User.findOneAndUpdate(
        { phoneNumber, password: { $exists: false } },
        { $set: { activationTokenHash: hashActivationToken(token), activationExpiresAt: new Date(now.getTime() + ACTIVATION_TOKEN_TTL_MS) }, $push: { activationSends: now } },
        { new: true },
    );
    return updated ? token : null;
}

export type ActivationResult = { ok: true; phoneNumber: string } | { ok: false; reason: "invalid" | "expired" };

/** Sets the password for the pending account owning the token. Atomic: a token can be used exactly once. */
export async function activateWithToken(token: string, password: string, now = new Date()): Promise<ActivationResult> {
    await connectToDatabase();
    const hash = hashActivationToken(token);
    const pending = await User.findOne({ activationTokenHash: hash, password: { $exists: false } }).lean();
    if (!pending) return { ok: false, reason: "invalid" };
    if (!pending.activationExpiresAt || pending.activationExpiresAt <= now) return { ok: false, reason: "expired" };
    const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
    const done = await User.findOneAndUpdate(
        { activationTokenHash: hash, password: { $exists: false }, activationExpiresAt: { $gt: now } },
        { $set: { password: passwordHash }, $unset: { activationTokenHash: "", activationExpiresAt: "" } },
        { new: true },
    );
    return done ? { ok: true, phoneNumber: done.phoneNumber } : { ok: false, reason: "invalid" };
}
