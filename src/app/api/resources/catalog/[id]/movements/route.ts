import { jsonResponse, parseBody } from "@/lib/api-validation";
import { RESOURCE_SCOPES, resourceRoute, type ResourceParams } from "@/lib/resources/http";
import { movementInput } from "@/lib/resources/schemas";
import { listMovements, recordMovement } from "@/lib/resources/service";

export function GET(request: Request, { params }: ResourceParams) {
    return resourceRoute(request, RESOURCE_SCOPES, async () => jsonResponse(await listMovements((await params).id, new URL(request.url).searchParams.get("before") ?? undefined)));
}

export function POST(request: Request, { params }: ResourceParams) {
    return resourceRoute(request, RESOURCE_SCOPES, async (actor) => {
        const body = await parseBody(request, movementInput);
        return body.ok ? jsonResponse(await recordMovement((await params).id, body.data, actor), 201) : body.response;
    });
}
