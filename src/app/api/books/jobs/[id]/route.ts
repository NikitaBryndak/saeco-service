import { jsonResponse, parseBody } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { handleError } from "@/lib/repair/http";
import { jobCommand } from "@/lib/books/schemas";
import { updateBooksJob } from "@/lib/books/service";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const access = await requireAccess(req, { scopes: ["books"], area: "jobs", adminBypass: true });
        if (!access.ok) return access.response;
        const body = await parseBody(req, jobCommand);
        if (!body.ok) return body.response;
        return jsonResponse(await updateBooksJob((await params).id, body.data, access.actor));
    } catch (error) {
        return handleError(error);
    }
}
