import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonResponse, parseWith } from "@/lib/api-validation";
import { parseCreationBody } from "@/lib/repair/creation-http";
import { requireAccess } from "@/lib/guards";
import { walkInSchema } from "@/lib/repair/schemas";
import { createWalkIn, listJobs } from "@/lib/repair/service";
import { handleError } from "@/lib/repair/http";
import { REPAIR_STATUSES } from "@/config/repair";
import { FOCUSES, SORTS } from "@/lib/repair/filters";

const ALL_JOB_SCOPES = ["front-jobs", "workshop-queue", "my-orders", "director-review"] as const;

const listQuerySchema = z.object({
    status: z.enum(REPAIR_STATUSES).optional(),
    q: z.string().max(80).optional(),
    master: z.string().max(32).optional(),
    client: z.string().max(32).optional(),
    scope: z.enum(["open", "all", "archive"]).optional(),
    focus: z.enum(FOCUSES).optional(),
    sort: z.enum(SORTS).optional(),
    page: z.coerce.number().int().min(1).max(10_000).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(30),
});

export async function GET(req: NextRequest) {
    try {
        const access = await requireAccess(req, { scopes: ALL_JOB_SCOPES, area: "jobs" });
        if (!access.ok) return access.response;
        const query = parseWith(listQuerySchema, Object.fromEntries(new URL(req.url).searchParams));
        if (!query.ok) return query.response;
        return jsonResponse(await listJobs(access.actor, query.data));
    } catch (error) {
        return handleError(error);
    }
}

/** Multipart for physical intake with a photo; JSON for a phone enquiry without one. */
export async function POST(req: NextRequest) {
    try {
        const access = await requireAccess(req, { scopes: ["front-jobs"], area: "jobs" });
        if (!access.ok) return access.response;
        const body = await parseCreationBody(req, walkInSchema);
        if (!body.ok) return body.response;
        const { input, photo } = body.data;
        return jsonResponse(await createWalkIn(access.actor, input, { baseUrl: process.env.NEXTAUTH_URL, photo }), 201);
    } catch (error) {
        return handleError(error);
    }
}
