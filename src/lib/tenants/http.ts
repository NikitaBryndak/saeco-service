import type { NextResponse } from "next/server";
import { requireAccess, type Actor } from "@/lib/guards";
import { handleError } from "@/lib/repair/http";

export async function tenantRoute(request: Request, operate: (actor: Actor) => Promise<NextResponse>) {
    try {
        const access = await requireAccess(request, { scopes: ["tenants"], area: "jobs", adminBypass: true });
        return access.ok ? await operate(access.actor) : access.response;
    } catch (error) {
        return handleError(error);
    }
}
