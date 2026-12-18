import { jsonResponse, parseBody } from "@/lib/api-validation";
import { RESOURCE_SCOPES, resourceRoute, type ResourceParams } from "@/lib/resources/http";
import { rentalPatch } from "@/lib/resources/schemas";
import { updateRentalItem } from "@/lib/resources/service";

export function PATCH(request: Request, { params }: ResourceParams) {
    return resourceRoute(request, RESOURCE_SCOPES, async () => {
        const body = await parseBody(request, rentalPatch);
        return body.ok ? jsonResponse({ item: await updateRentalItem((await params).id, body.data) }) : body.response;
    });
}
