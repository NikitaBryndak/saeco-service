import { jsonResponse, parseWith } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { handleError } from "@/lib/repair/http";
import { booksQueue } from "@/lib/books/queries";
import { queueQuery } from "@/lib/books/schemas";

export async function GET(req: Request) {
    try {
        const access = await requireAccess(req, { scopes: ["books"], area: "jobs", adminBypass: true });
        if (!access.ok) return access.response;
        const query = parseWith(queueQuery, Object.fromEntries(new URL(req.url).searchParams));
        if (!query.ok) return query.response;
        return jsonResponse(await booksQueue(access.actor, query.data));
    } catch (error) {
        return handleError(error);
    }
}
