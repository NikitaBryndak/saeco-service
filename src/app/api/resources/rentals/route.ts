import { jsonResponse, parseBody } from "@/lib/api-validation";
import { RESOURCE_SCOPES, resourceRoute } from "@/lib/resources/http";
import { rentalCreate } from "@/lib/resources/schemas";
import { createRentalItem, listRentalItems } from "@/lib/resources/service";

export function GET(request: Request) {
    return resourceRoute(request, RESOURCE_SCOPES, async () => jsonResponse({ items: await listRentalItems() }));
}

export function POST(request: Request) {
    return resourceRoute(request, RESOURCE_SCOPES, async () => {
        const body = await parseBody(request, rentalCreate);
        return body.ok ? jsonResponse({ item: await createRentalItem(body.data) }, 201) : body.response;
    });
}
