import type { NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { jsonResponse, parseBody } from "@/lib/api-validation";
import { publicRequestSchema } from "@/lib/repair/schemas";
import { normalizePhone } from "@/lib/phone";
import { getServerIp, requireRateLimit } from "@/lib/rate-limit";
import { createPublicRequest } from "@/lib/repair/service";
import { handleError } from "@/lib/repair/http";

/** Public repair request form → a job in the manager pool. */
export async function POST(req: NextRequest) {
    try {
        const body = await parseBody(req, publicRequestSchema);
        if (!body.ok) return body.response;
        const phone = normalizePhone(body.data.phoneNumber);
        if (!phone) return jsonResponse({ message: "Невірний формат номера телефону", field: "phoneNumber" }, 400);

        // Honeypot: a filled hidden field means a bot. Answer like a success so it learns nothing, and create nothing.
        if (body.data.website && body.data.website.trim() !== "") {
            return jsonResponse({ message: "Заявку отримано", number: "R-000000", trackPath: `/track/${randomBytes(16).toString("hex")}`, duplicate: false }, 201);
        }

        const byIp = await requireRateLimit("public-request-ip", getServerIp(req));
        if (!byIp.ok) return byIp.response;
        const byPhone = await requireRateLimit("public-request-phone", phone);
        if (!byPhone.ok) return byPhone.response;

        const result = await createPublicRequest(body.data);
        return jsonResponse({ message: "Заявку отримано", number: result.number, trackPath: `/track/${result.publicToken}`, duplicate: result.duplicate }, result.duplicate ? 200 : 201);
    } catch (error) {
        return handleError(error);
    }
}
