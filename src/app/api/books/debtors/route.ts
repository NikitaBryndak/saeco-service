import { jsonResponse } from "@/lib/api-validation";
import { debtors } from "@/lib/books/debtors";
import { requireAccess } from "@/lib/guards";
import { handleError } from "@/lib/repair/http";

export async function GET(req: Request) {
    try {
        const access = await requireAccess(req, { scopes: ["debtors"], area: "jobs", adminBypass: true });
        if (!access.ok) return access.response;
        return jsonResponse(await debtors());
    } catch (error) {
        return handleError(error);
    }
}
