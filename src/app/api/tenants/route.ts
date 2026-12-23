import { jsonResponse, parseBody } from "@/lib/api-validation";
import { tenantRoute } from "@/lib/tenants/http";
import { tenantCreate } from "@/lib/tenants/schemas";
import { createTenant, listTenants } from "@/lib/tenants/service";

export function GET(request: Request) {
    return tenantRoute(request, async () => jsonResponse(await listTenants()));
}

export function POST(request: Request) {
    return tenantRoute(request, async () => {
        const body = await parseBody(request, tenantCreate);
        return body.ok ? jsonResponse(await createTenant(body.data), 201) : body.response;
    });
}
