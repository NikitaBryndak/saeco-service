import mongoose from "mongoose";
import { jsonResponse, parseBody } from "@/lib/api-validation";
import { catalogError } from "@/lib/catalog/http";
import { catalogCreateSchema } from "@/lib/catalog/schemas";
import { CATALOG_ADMIN, CatalogCodeIndexUnavailable, createCatalogItem } from "@/lib/catalog/service";
import { requireAccess } from "@/lib/guards";

export async function POST(request: Request) {
    try {
        const access = await requireAccess(request, CATALOG_ADMIN);
        if (!access.ok) return access.response;
        const body = await parseBody(request, catalogCreateSchema);
        if (!body.ok) return body.response;
        return jsonResponse(await createCatalogItem(body.data, access.actor), 201);
    } catch (error) {
        if (error instanceof CatalogCodeIndexUnavailable) {
            return jsonResponse({ message: "Запис позицій із кодом тимчасово недоступний." }, 503);
        }
        if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000 && error.keyPattern?.type === 1 && error.keyPattern?.code === 1) {
            return jsonResponse({ message: "Цей код уже використовується для цього типу позиції.", field: "code" }, 409);
        }
        return catalogError(error);
    }
}
