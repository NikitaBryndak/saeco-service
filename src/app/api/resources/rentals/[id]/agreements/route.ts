import { jsonResponse, parseBody } from "@/lib/api-validation";
import { RESOURCE_SCOPES, resourceRoute, type ResourceParams } from "@/lib/resources/http";
import { checkoutInput, returnInput } from "@/lib/resources/schemas";
import { checkoutRental, listAgreements, returnRental } from "@/lib/resources/service";

export function GET(request: Request, { params }: ResourceParams) {
    return resourceRoute(request, RESOURCE_SCOPES, async () => jsonResponse(await listAgreements((await params).id, new URL(request.url).searchParams.get("before") ?? undefined)));
}

export function POST(request: Request, { params }: ResourceParams) {
    return resourceRoute(request, RESOURCE_SCOPES, async (actor) => {
        const body = await parseBody(request, checkoutInput);
        return body.ok ? jsonResponse(await checkoutRental((await params).id, body.data, actor), 201) : body.response;
    });
}

export function PATCH(request: Request, { params }: ResourceParams) {
    return resourceRoute(request, RESOURCE_SCOPES, async (actor) => {
        const body = await parseBody(request, returnInput);
        return body.ok ? jsonResponse(await returnRental((await params).id, body.data, actor)) : body.response;
    });
}
