import { DIRECTOR_SCOPE } from "@/config/access";
import { badRequest, jsonResponse, parseWith } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { handleError } from "@/lib/repair/http";
import { operationsQuerySchema } from "@/lib/repair/operation-filters";
import { listDirectorOperations } from "@/lib/repair/operations";

export async function GET(request: Request) {
    if (request.method !== "GET") return jsonResponse({ message: "Method Not Allowed" }, 405, { Allow: "GET" });
    try {
        const access = await requireAccess(request, { scopes: [DIRECTOR_SCOPE], area: "jobs" });
        if (!access.ok) return access.response;
        const params = [...new URL(request.url).searchParams];
        if (params.length > 4 || new Set(params.map(([key]) => key)).size !== params.length) {
            return badRequest("Некоректні параметри черги.");
        }
        const query = parseWith(operationsQuerySchema, Object.fromEntries(params));
        if (!query.ok) return query.response;
        return jsonResponse(await listDirectorOperations(query.data, access.actor));
    } catch (error) {
        return handleError(error);
    }
}
