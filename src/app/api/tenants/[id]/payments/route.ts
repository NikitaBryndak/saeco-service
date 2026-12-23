import { jsonResponse, parseBody } from "@/lib/api-validation";
import { tenantRoute } from "@/lib/tenants/http";
import { tenantPayment } from "@/lib/tenants/schemas";
import { payRent } from "@/lib/tenants/service";

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
    return tenantRoute(request, async (actor) => {
        const body = await parseBody(request, tenantPayment);
        return body.ok ? jsonResponse(await payRent((await params).id, body.data, actor), 201) : body.response;
    });
}
