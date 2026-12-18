import type { NextRequest } from "next/server";
import { jsonResponse, parseBody } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { actionSchema } from "@/lib/repair/schemas";
import { performAction } from "@/lib/repair/service";
import { handleError } from "@/lib/repair/http";

/** Every state change goes through here. The state machine (lib/repair/rules.ts) decides who may do what. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const access = await requireAccess(req, { scopes: ["front-jobs", "workshop-queue", "my-orders", "director-review"], area: "jobs" });
        if (!access.ok) return access.response;
        const body = await parseBody(req, actionSchema);
        if (!body.ok) return body.response;
        const { id } = await params;
        return jsonResponse(await performAction(id, body.data, access.actor));
    } catch (error) {
        return handleError(error);
    }
}
