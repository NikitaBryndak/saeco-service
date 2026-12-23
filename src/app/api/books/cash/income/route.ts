import { jsonResponse, parseBody } from "@/lib/api-validation";
import { cashIncome } from "@/lib/books/schemas";
import { recordCashIncome } from "@/lib/books/service";
import { requireAccess } from "@/lib/guards";
import { handleError } from "@/lib/repair/http";

export async function POST(req: Request) {
    try {
        const access = await requireAccess(req, { scopes: ["cash-operations"], area: "jobs", adminBypass: true });
        if (!access.ok) return access.response;
        const body = await parseBody(req, cashIncome);
        if (!body.ok) return body.response;
        await recordCashIncome(body.data, access.actor);
        return jsonResponse({ saved: true }, 201);
    } catch (error) {
        return handleError(error);
    }
}
