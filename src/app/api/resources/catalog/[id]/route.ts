import { jsonResponse, parseBody } from "@/lib/api-validation";
import { RESOURCE_SCOPES, resourceRoute, type ResourceParams } from "@/lib/resources/http";
import { catalogPatch } from "@/lib/resources/schemas";
import { updateCatalogItem } from "@/lib/resources/service";

export function PATCH(request: Request, { params }: ResourceParams) {
    return resourceRoute(request, RESOURCE_SCOPES, async () => {
        const body = await parseBody(request, catalogPatch);
        return body.ok ? jsonResponse({ item: await updateCatalogItem((await params).id, body.data) }) : body.response;
    });
}
