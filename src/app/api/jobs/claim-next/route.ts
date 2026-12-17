import type { NextRequest } from "next/server";
import { jsonResponse } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { claimNext } from "@/lib/repair/service";
import { handleError } from "@/lib/repair/http";

/** "Give me the next job": urgent first, then earliest SLA, then oldest. */
export async function POST(req: NextRequest) {
    try {
        const access = await requireAccess(req, { scopes: ["workshop-queue"], area: "jobs" });
        if (!access.ok) return access.response;
        return jsonResponse(await claimNext(access.actor));
    } catch (error) {
        return handleError(error);
    }
}
