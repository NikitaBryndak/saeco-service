import type { NextRequest } from "next/server";
import { jsonResponse } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { getJobForActor } from "@/lib/repair/service";
import { handleError } from "@/lib/repair/http";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const access = await requireAccess(req, { scopes: ["front-jobs", "workshop-queue", "my-orders", "director-review"], area: "jobs" });
        if (!access.ok) return access.response;
        const { id } = await params;
        return jsonResponse(await getJobForActor(id, access.actor));
    } catch (error) {
        return handleError(error);
    }
}
