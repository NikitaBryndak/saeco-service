import { badRequest, jsonResponse, parseWith } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { catalogError } from "@/lib/catalog/http";
import { catalogSearchSchema } from "@/lib/catalog/schemas";
import { CATALOG_READ, searchCatalog } from "@/lib/catalog/service";

export async function GET(request: Request) {
    try {
        const access = await requireAccess(request, CATALOG_READ);
        if (!access.ok) return access.response;
        const params = [...new URL(request.url).searchParams];
        if (params.length > 3 || new Set(params.map(([key]) => key)).size !== params.length) {
            return badRequest("Некоректні параметри пошуку.");
        }
        const query = parseWith(catalogSearchSchema, Object.fromEntries(params));
        if (!query.ok) return query.response;
        return jsonResponse(await searchCatalog(query.data, access.actor));
    } catch (error) {
        return catalogError(error);
    }
}
