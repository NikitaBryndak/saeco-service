import type { NextRequest } from "next/server";
import { jsonResponse } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { jobStats } from "@/lib/repair/stats";
import { handleError } from "@/lib/repair/http";

/** Counters for the overview screens, scoped to what the caller may see. */
export async function GET(req: NextRequest) {
    try {
        const access = await requireAccess(req, { scopes: ["front-jobs", "workshop-queue"], area: "jobs" });
        if (!access.ok) return access.response;
        return jsonResponse(await jobStats(access.actor));
    } catch (error) {
        return handleError(error);
    }
}
