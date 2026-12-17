import { badRequest, jsonResponse, parseBody } from "@/lib/api-validation";
import { catalogError } from "@/lib/catalog/http";
import { catalogId, catalogUpdateSchema } from "@/lib/catalog/schemas";
import { CATALOG_ADMIN, updateCatalogItem } from "@/lib/catalog/service";
import { requireAccess } from "@/lib/guards";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
        const access = await requireAccess(request, CATALOG_ADMIN);
        if (!access.ok) return access.response;
        const id = catalogId.safeParse((await context.params).id);
        if (!id.success) return badRequest("Некоректний ідентифікатор позиції.", "id");
        const body = await parseBody(request, catalogUpdateSchema);
        if (!body.ok) return body.response;
        const result = await updateCatalogItem(id.data, body.data, access.actor);
        if (result.kind === "missing") return jsonResponse({ message: "Позицію не знайдено." }, 404);
        if (result.kind === "archived") return jsonResponse({ message: "Позицію вже архівовано." }, 409);
        return jsonResponse(result.item);
    } catch (error) {
        return catalogError(error);
    }
}
