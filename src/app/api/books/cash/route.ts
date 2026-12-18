import { jsonResponse, parseBody } from "@/lib/api-validation";
import { cashBalance } from "@/lib/books/queries";
import { cashDeduction } from "@/lib/books/schemas";
import { recordExpense } from "@/lib/books/service";
import { EXPENSE_LABELS } from "@/lib/books/types";
import { requireAccess } from "@/lib/guards";
import { handleError } from "@/lib/repair/http";

async function handle(req: Request) {
    try {
        const access = await requireAccess(req, { scopes: ["cash-operations"], area: "jobs", adminBypass: true });
        if (!access.ok) return access.response;
        if (req.method === "GET") return jsonResponse({ cashBalanceKop: await cashBalance() });
        const body = await parseBody(req, cashDeduction);
        if (!body.ok) return body.response;
        await recordExpense({ ...body.data, account: "cash", note: EXPENSE_LABELS[body.data.category] }, access.actor);
        return jsonResponse({ saved: true }, 201);
    } catch (error) {
        return handleError(error);
    }
}

export { handle as GET, handle as POST };
