import type { NextRequest } from "next/server";
import { jsonResponse } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { workload } from "@/lib/repair/stats";
import { handleError } from "@/lib/repair/http";

/** How much each master is carrying (manager's view for assigning work). */
export async function GET(req: NextRequest) {
    try {
        const access = await requireAccess(req, { scopes: ["front-jobs"], area: "jobs" });
        if (!access.ok) return access.response;
        return jsonResponse({ items: await workload(access.actor) });
    } catch (error) {
        return handleError(error);
    }
}
