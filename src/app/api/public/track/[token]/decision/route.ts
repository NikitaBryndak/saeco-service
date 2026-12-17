import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonResponse, parseBody } from "@/lib/api-validation";
import { getServerIp, requireRateLimit } from "@/lib/rate-limit";
import { decideByToken } from "@/lib/repair/service";
import { handleError } from "@/lib/repair/http";
import { sameOrigin } from "@/lib/guards";
import { LIMITS } from "@/config/repair";

const schema = z.object({
    decision: z.enum(["approve", "decline"], { error: "Некоректне рішення" }),
    version: z.number({ error: "Вкажіть версію кошторису" }).int().min(1),
    reason: z.string().trim().max(LIMITS.reason.max).optional(),
});

/** The client approves or declines the quote through the secret tracking link (the link is the credential). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
    try {
        if (!sameOrigin(req)) return jsonResponse({ message: "Forbidden" }, 403);
        const body = await parseBody(req, schema);
        if (!body.ok) return body.response;
        const { token } = await params;
        const limited = await requireRateLimit("track-decision", `${token}:${getServerIp(req)}`);
        if (!limited.ok) return limited.response;
        return jsonResponse(await decideByToken(token, body.data.decision, body.data.version, body.data.reason));
    } catch (error) {
        return handleError(error);
    }
}
