import { jsonResponse, parseBody } from "@/lib/api-validation";
import { cashBook } from "@/lib/books/queries";
import { cashDeduction } from "@/lib/books/schemas";
import { recordExpense } from "@/lib/books/service";
import { EXPENSE_LABELS } from "@/lib/books/types";
import { requireAccess } from "@/lib/guards";
import { handleError } from "@/lib/repair/http";

async function handle(req: Request) {
    try {
        const access = await requireAccess(req, { scopes: ["cash-operations"], area: "jobs", adminBypass: true });
        if (!access.ok) return access.response;
        if (req.method === "GET") {
            const page = Number(new URL(req.url).searchParams.get("page") ?? 1);
            return jsonResponse(await cashBook(Number.isSafeInteger(page) && page > 0 ? page : 1));
        }
        const body = await parseBody(req, cashDeduction);
        if (!body.ok) return body.response;
        await recordExpense({ ...body.data, account: "cash", note: EXPENSE_LABELS[body.data.category] }, access.actor);
        return jsonResponse({ saved: true }, 201);
    } catch (error) {
        return handleError(error);
    }
}

export { handle as GET, handle as POST };
