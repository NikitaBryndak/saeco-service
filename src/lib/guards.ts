import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getRoleBySlug } from "@/lib/role-cache";
import { canAccessPage, hasAnyScope } from "@/lib/role-eval";
import { requireRateLimit } from "@/lib/rate-limit";
import { SECURITY_HEADERS, type RateLimitNamespace } from "@/config/constants";
import { ALL_PAGE_SLUGS } from "@/config/access";
import type { IRole } from "@/models/role";

/** The authenticated caller, as seen by services. Authorisation decisions use `scopes` (page grants), not role names. */
export interface Actor {
    phone: string;
    name: string;
    role: string;
    scopes: string[];
}

export function actorFor(phone: string, name: string, role: IRole | null): Actor {
    const scopes = role ? ALL_PAGE_SLUGS.filter((s) => canAccessPage(role, s)) : [];
    return { phone, name, role: role?.slug ?? "", scopes };
}

const deny = (status: 401 | 403, message: string) => NextResponse.json({ message }, { status, headers: SECURITY_HEADERS });

/** Origin header (browsers send it on same-site writes too) must match the request host — CSRF defence for cookie auth. */
export function sameOrigin(request: Request): boolean {
    const origin = request.headers.get("origin");
    if (!origin) return request.headers.get("sec-fetch-site") === "same-origin";
    const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").toLowerCase();
    try {
        return new URL(origin).host.toLowerCase() === host;
    } catch {
        return false;
    }
}

export type GuardResult = { ok: true; actor: Actor; role: IRole } | { ok: false; response: NextResponse };

/**
 * Single guard for API areas: session → active account → role grants at least one of `scopes` → same-origin on writes
 * → per-user rate limit (reads and writes are counted separately). Responses are never cacheable.
 */
export async function requireAccess(request: Request, opts: { scopes: readonly string[]; area: "jobs" | "admin"; adminOnly?: boolean; adminBypass?: boolean }): Promise<GuardResult> {
    const session = await getServerSession(authOptions);
    if (!session?.user?.phoneNumber || session.user.disabled) return { ok: false, response: deny(401, "Unauthorized") };

    const role = await getRoleBySlug(session.user.role);
    if (!role || (opts.adminOnly && role.slug !== "admin") || (!(opts.adminBypass && role.slug === "admin") && !hasAnyScope(role, opts.scopes))) {
        return { ok: false, response: deny(403, "Forbidden") };
    }

    const write = !["GET", "HEAD"].includes(request.method);
    if (write && !sameOrigin(request)) return { ok: false, response: deny(403, "Forbidden") };

    const namespace = `${opts.area}-${write ? "write" : "read"}` as RateLimitNamespace;
    const limited = await requireRateLimit(namespace, session.user.phoneNumber);
    if (!limited.ok) return limited;

    return { ok: true, actor: actorFor(session.user.phoneNumber, session.user.name ?? "", role), role };
}
