import { jsonResponse, parseBody } from "@/lib/api-validation";
import { tenantRoute } from "@/lib/tenants/http";
import { tenantPatch } from "@/lib/tenants/schemas";
import { deleteTenant, updateTenant } from "@/lib/tenants/service";

type Params = { params: Promise<{ id: string }> };

export function PATCH(request: Request, { params }: Params) {
    return tenantRoute(request, async () => {
        const body = await parseBody(request, tenantPatch);
        return body.ok ? jsonResponse(await updateTenant((await params).id, body.data)) : body.response;
    });
}

export function DELETE(request: Request, { params }: Params) {
    return tenantRoute(request, async () => jsonResponse(await deleteTenant((await params).id)));
}
