import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonResponse, parseBody } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { deleteAttachment, readAttachment, streamOf, updateAttachment } from "@/lib/repair/attachments";
import { handleError } from "@/lib/repair/http";
import { ATTACHMENT_KINDS } from "@/config/repair";

const SCOPES = ["front-jobs", "workshop-queue", "my-orders"] as const;
const patchSchema = z
    .object({ caption: z.string().trim().max(200).optional(), clientVisible: z.boolean().optional(), kind: z.enum(ATTACHMENT_KINDS).optional() })
    .refine((v) => Object.keys(v).length > 0, { message: "Нічого змінювати" });

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; aid: string }> }) {
    try {
        const access = await requireAccess(req, { scopes: SCOPES, area: "jobs" });
        if (!access.ok) return access.response;
        const { id, aid } = await params;
        const file = await readAttachment(id, aid, access.actor);
        return new Response(streamOf(file.bytes), {
            headers: {
                "Content-Type": file.contentType,
                "Content-Length": String(file.bytes.length),
                "Content-Disposition": "inline",
                "X-Content-Type-Options": "nosniff",
                "Content-Security-Policy": "default-src 'none'; sandbox",
                "Cache-Control": "private, max-age=300",
            },
        });
    } catch (error) {
        return handleError(error);
    }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string; aid: string }> }) {
    try {
        const access = await requireAccess(req, { scopes: ["front-jobs"], area: "jobs" });
        if (!access.ok) return access.response;
        const body = await parseBody(req, patchSchema);
        if (!body.ok) return body.response;
        const { id, aid } = await params;
        return jsonResponse(await updateAttachment(id, aid, body.data, access.actor));
    } catch (error) {
        return handleError(error);
    }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string; aid: string }> }) {
    try {
        const access = await requireAccess(req, { scopes: ["front-jobs", "workshop-queue"], area: "jobs" });
        if (!access.ok) return access.response;
        const { id, aid } = await params;
        return jsonResponse(await deleteAttachment(id, aid, access.actor));
    } catch (error) {
        return handleError(error);
    }
}
