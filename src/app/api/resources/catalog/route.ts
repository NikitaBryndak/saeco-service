import { jsonResponse, parseBody } from "@/lib/api-validation";
import { CATALOG_READ_SCOPES, CATALOG_SCOPES, resourceRoute } from "@/lib/resources/http";
import { catalogCreate } from "@/lib/resources/schemas";
import { createCatalogItem, listCatalog } from "@/lib/resources/service";

export function GET(request: Request) {
    return resourceRoute(request, CATALOG_READ_SCOPES, async (actor) => {
        const includeArchived = actor.scopes.some((scope) => CATALOG_SCOPES.includes(scope)) && new URL(request.url).searchParams.get("archived") === "1";
        return jsonResponse({ items: await listCatalog(includeArchived) });
    });
}

export function POST(request: Request) {
    return resourceRoute(request, CATALOG_SCOPES, async () => {
        const body = await parseBody(request, catalogCreate);
        return body.ok ? jsonResponse({ item: await createCatalogItem(body.data) }, 201) : body.response;
    });
}
