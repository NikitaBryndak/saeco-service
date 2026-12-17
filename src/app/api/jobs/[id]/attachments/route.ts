import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonResponse } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { listAttachments, uploadAttachment } from "@/lib/repair/attachments";
import { handleError } from "@/lib/repair/http";
import { ATTACHMENT_KINDS, ATTACHMENT_LIMITS } from "@/config/repair";

const SCOPES = ["front-jobs", "workshop-queue", "my-orders"] as const;
const metaSchema = z.object({
    kind: z.enum(ATTACHMENT_KINDS).catch("other"),
    caption: z.string().trim().max(200).catch(""),
    clientVisible: z.enum(["true", "false"]).catch("false").transform((v) => v === "true"),
});

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const access = await requireAccess(req, { scopes: SCOPES, area: "jobs" });
        if (!access.ok) return access.response;
        return jsonResponse(await listAttachments((await params).id, access.actor));
    } catch (error) {
        return handleError(error);
    }
}

/** multipart/form-data: `file` (image) + optional `kind`, `caption`, `clientVisible`. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const access = await requireAccess(req, { scopes: ["front-jobs", "workshop-queue"], area: "jobs" });
        if (!access.ok) return access.response;
        // Reject oversized bodies before reading them.
        const declared = Number(req.headers.get("content-length") ?? 0);
        if (declared > ATTACHMENT_LIMITS.maxBytes + 200_000) return jsonResponse({ message: "Файл завеликий.", code: "too_large" }, 413);
        let form: FormData;
        try {
            form = await req.formData();
        } catch {
            return jsonResponse({ message: "Очікується multipart/form-data." }, 400);
        }
        const file = form.get("file");
        if (!(file instanceof File)) return jsonResponse({ message: "Додайте файл у полі «file».", field: "file" }, 400);
        const meta = metaSchema.parse({ kind: form.get("kind") ?? undefined, caption: form.get("caption") ?? undefined, clientVisible: form.get("clientVisible") ?? undefined });
        const created = await uploadAttachment((await params).id, { bytes: Buffer.from(await file.arrayBuffer()), name: file.name }, meta, access.actor);
        return jsonResponse(created, 201);
    } catch (error) {
        return handleError(error);
    }
}
