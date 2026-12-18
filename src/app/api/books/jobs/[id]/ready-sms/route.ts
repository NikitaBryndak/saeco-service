import { jsonResponse } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { handleError } from "@/lib/repair/http";
import { readySms } from "@/lib/repair/ready-sms";

type Context = { params: Promise<{ id: string }> };

async function handle(request: Request, { params }: Context) {
    try {
        const access = await requireAccess(request, { scopes: ["books"], area: "jobs", adminBypass: true });
        if (!access.ok) return access.response;
        return jsonResponse(await readySms((await params).id, request.method === "POST" ? access.actor.phone : undefined));
    } catch (error) {
        return handleError(error);
    }
}

export { handle as GET, handle as POST };
