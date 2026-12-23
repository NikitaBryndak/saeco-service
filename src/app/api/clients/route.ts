import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonResponse, parseBody, parseWith } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { clientSchema, fullName } from "@/lib/auth-schemas";
import { ensureClient, searchClients } from "@/lib/clients/service";
import { normalizePhone } from "@/lib/phone";
import { logAudit } from "@/lib/audit";
import { handleError } from "@/lib/repair/http";

/** Everyone who records a repair or hands out a loaner has to find or register the client first. */
const ACCESS = { scopes: ["clients", "front-jobs", "resources"], area: "jobs" } as const;

const listSchema = z.object({
    q: z.string().max(80).optional().default(""),
    page: z.coerce.number().int().min(1).max(10_000).optional().default(1),
});

export async function GET(req: NextRequest) {
    try {
        const access = await requireAccess(req, ACCESS);
        if (!access.ok) return access.response;
        const query = parseWith(listSchema, Object.fromEntries(new URL(req.url).searchParams));
        if (!query.ok) return query.response;
        return jsonResponse(await searchClients(query.data.q, query.data.page));
    } catch (error) {
        return handleError(error);
    }
}

/** Register a client. A phone that is already on record returns that record (`existing: true`) unchanged. */
export async function POST(req: NextRequest) {
    try {
        const access = await requireAccess(req, ACCESS);
        if (!access.ok) return access.response;
        const body = await parseBody(req, clientSchema);
        if (!body.ok) return body.response;
        const phone = normalizePhone(body.data.phoneNumber);
        if (!phone) return jsonResponse({ message: "Невірний формат номера телефону", field: "phoneNumber" }, 400);
        const { created, ...client } = await ensureClient(phone, fullName(body.data));
        if (created) {
            await logAudit({ action: "client.created", entityType: "user", entityId: phone, userId: access.actor.phone, userPhone: access.actor.phone, userName: access.actor.name, details: { phone } });
        }
        return jsonResponse({ ...client, existing: !created }, created ? 201 : 200);
    } catch (error) {
        return handleError(error);
    }
}
