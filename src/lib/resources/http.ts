import type { NextResponse } from "next/server";
import { requireAccess, type Actor } from "@/lib/guards";
import { handleError } from "@/lib/repair/http";

export const RESOURCE_SCOPES = ["resources"];
export const CATALOG_READ_SCOPES = ["resources", "workshop-queue", "front-jobs", "director-review"];
export const SUGGESTION_SCOPES = ["front-jobs", "workshop-queue", "director-review"];
export type ResourceParams = { params: Promise<{ id: string }> };

export async function resourceRoute(request: Request, scopes: readonly string[], operate: (actor: Actor) => Promise<NextResponse>) {
    try {
        const access = await requireAccess(request, { scopes, area: "jobs" });
        return access.ok ? await operate(access.actor) : access.response;
    } catch (error) {
        return handleError(error);
    }
}
