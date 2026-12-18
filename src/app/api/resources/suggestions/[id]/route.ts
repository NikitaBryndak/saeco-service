import { jsonResponse } from "@/lib/api-validation";
import { SUGGESTION_SCOPES, resourceRoute, type ResourceParams } from "@/lib/resources/http";
import { suggestionsFor } from "@/lib/resources/suggestions";

export function GET(request: Request, { params }: ResourceParams) {
    return resourceRoute(request, SUGGESTION_SCOPES, async (actor) => jsonResponse({ items: await suggestionsFor((await params).id, actor) }));
}
