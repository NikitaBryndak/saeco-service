import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonResponse, parseWith } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { connectToDatabase } from "@/lib/mongodb";
import AuditLog, { ENTITY_TYPES } from "@/models/auditLog";
import { handleError } from "@/lib/repair/http";

const querySchema = z.object({
    entityType: z.enum(ENTITY_TYPES).optional(),
    entityId: z.string().max(80).optional(),
    userPhone: z.string().max(20).optional(),
    action: z.string().max(60).optional(),
    page: z.coerce.number().int().min(1).max(10_000).optional().default(1),
    limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});

export async function GET(req: NextRequest) {
    try {
        const access = await requireAccess(req, { scopes: ["audit-log"], area: "admin", adminOnly: true });
        if (!access.ok) return access.response;
        const query = parseWith(querySchema, Object.fromEntries(new URL(req.url).searchParams));
        if (!query.ok) return query.response;
        await connectToDatabase();
        const { entityType, entityId, userPhone, action, page, limit } = query.data;
        const filter = { ...(entityType ? { entityType } : {}), ...(entityId ? { entityId } : {}), ...(userPhone ? { userPhone } : {}), ...(action ? { action } : {}) };
        const [items, total] = await Promise.all([
            AuditLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
            AuditLog.countDocuments(filter),
        ]);
        return jsonResponse({ total, page, limit, items });
    } catch (error) {
        return handleError(error);
    }
}
