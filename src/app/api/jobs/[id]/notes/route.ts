import type { NextRequest } from "next/server";
import { jsonResponse, parseBody } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { noteSchema } from "@/lib/repair/schemas";
import { addNote } from "@/lib/repair/service";
import { handleError } from "@/lib/repair/http";

/** Internal note on a job (staff only; never shown to the client). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const access = await requireAccess(req, { scopes: ["front-jobs", "workshop-queue"], area: "jobs" });
        if (!access.ok) return access.response;
        const body = await parseBody(req, noteSchema);
        if (!body.ok) return body.response;
        return jsonResponse(await addNote((await params).id, body.data.text, access.actor));
    } catch (error) {
        return handleError(error);
    }
}
