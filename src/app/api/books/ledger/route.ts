import { jsonResponse, parseBody, parseWith } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { handleError } from "@/lib/repair/http";
import { booksReport } from "@/lib/books/queries";
import { expenseCommand, reportQuery } from "@/lib/books/schemas";
import { recordExpense } from "@/lib/books/service";

export async function GET(req: Request) {
    try {
        const access = await requireAccess(req, { scopes: ["books"], area: "jobs", adminBypass: true, adminOnly: true });
        if (!access.ok) return access.response;
        const query = parseWith(reportQuery, Object.fromEntries(new URL(req.url).searchParams));
        if (!query.ok) return query.response;
        return jsonResponse(await booksReport(access.actor, query.data));
    } catch (error) {
        return handleError(error);
    }
}

export async function POST(req: Request) {
    try {
        const access = await requireAccess(req, { scopes: ["books"], area: "jobs", adminBypass: true, adminOnly: true });
        if (!access.ok) return access.response;
        const body = await parseBody(req, expenseCommand);
        if (!body.ok) return body.response;
        return jsonResponse(await recordExpense(body.data, access.actor), 201);
    } catch (error) {
        return handleError(error);
    }
}
