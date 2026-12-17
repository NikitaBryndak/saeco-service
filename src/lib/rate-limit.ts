import { NextResponse } from "next/server";
import { connectToDatabase } from "./mongodb";
import RateLimit from "@/models/rateLimit";
import { RATE_LIMITS, type RateLimitNamespace } from "@/config/constants";

/**
 * DB-backed fixed-window rate limiter. Counters live in MongoDB so limits hold across serverless instances;
 * a TTL index removes expired windows. The increment is a single conditional update, so concurrent requests
 * can never exceed `maxRequests` within one window.
 */
export interface RateLimitResult {
    allowed: boolean;
    retryAfterMs?: number;
}

export async function checkRateLimit(namespace: string, identifier: string, maxRequests: number, windowMs: number): Promise<RateLimitResult> {
    const key = `${namespace}:${identifier}`;
    await connectToDatabase();

    for (;;) {
        const now = new Date();
        const active = await RateLimit.findOneAndUpdate(
            { key, resetAt: { $gt: now }, count: { $lt: maxRequests } },
            { $inc: { count: 1 } },
            { new: true },
        ).lean();
        if (active) return { allowed: true };

        const reset = await RateLimit.updateOne({ key, resetAt: { $lte: now } }, { $set: { count: 1, resetAt: new Date(now.getTime() + windowMs) } });
        if (reset.modifiedCount > 0) return { allowed: true };

        const existing = (await RateLimit.findOne({ key }).select("count resetAt").lean()) as { count: number; resetAt: Date } | null;
        if (existing && existing.resetAt > now && existing.count >= maxRequests) {
            return { allowed: false, retryAfterMs: Math.max(0, existing.resetAt.getTime() - now.getTime()) };
        }
        if (existing) continue;

        try {
            const inserted = await RateLimit.updateOne({ key }, { $setOnInsert: { count: 1, resetAt: new Date(now.getTime() + windowMs) } }, { upsert: true });
            if (inserted.upsertedCount === 1) return { allowed: true };
        } catch (error) {
            // Another request won the unique-key insert; retry against its counter.
            if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) throw error;
        }
    }
}

/** One-call guard: looks up the namespace preset; on denial returns a ready-to-return 429 with Retry-After. */
export async function requireRateLimit(namespace: RateLimitNamespace, identifier: string): Promise<{ ok: true } | { ok: false; response: NextResponse }> {
    const preset = RATE_LIMITS[namespace];
    const result = await checkRateLimit(namespace, identifier, preset.max, preset.windowMs);
    if (result.allowed) return { ok: true };
    const retryAfter = Math.max(1, Math.ceil((result.retryAfterMs ?? 1000) / 1000));
    return { ok: false, response: NextResponse.json({ message: "Забагато запитів. Спробуйте пізніше." }, { status: 429, headers: { "Retry-After": String(retryAfter) } }) };
}

/** Client IP: Vercel puts the real client first in x-forwarded-for; x-real-ip is the fallback for other hosts. */
export function getServerIp(request: Request): string {
    const forwardedFor = request.headers.get("x-forwarded-for");
    if (forwardedFor) return forwardedFor.split(",")[0].trim() || "unknown";
    return request.headers.get("x-real-ip") || "unknown";
}
