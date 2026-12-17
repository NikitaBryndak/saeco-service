import type { NextRequest } from "next/server";
import { jsonResponse } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { relatedJobs } from "@/lib/repair/service";
import { handleError } from "@/lib/repair/http";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const access = await requireAccess(req, { scopes: ["front-jobs"], area: "jobs" });
        if (!access.ok) return access.response;
        return jsonResponse(await relatedJobs((await params).id, access.actor));
    } catch (error) {
        return handleError(error);
    }
}
