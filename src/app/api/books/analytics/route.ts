import { jsonResponse, parseWith } from "@/lib/api-validation";
import { booksReport } from "@/lib/books/queries";
import { reportQuery } from "@/lib/books/schemas";
import { requireAccess } from "@/lib/guards";
import { handleError } from "@/lib/repair/http";

export async function GET(req: Request) {
    try {
        const access = await requireAccess(req, { scopes: ["finance-analytics"], area: "jobs", adminBypass: true });
        if (!access.ok) return access.response;
        const query = parseWith(reportQuery.pick({ from: true, to: true }), Object.fromEntries(new URL(req.url).searchParams));
        if (!query.ok) return query.response;
        return jsonResponse(await booksReport(access.actor, { ...query.data, page: 1, summaryOnly: true }));
    } catch (error) {
        return handleError(error);
    }
}
