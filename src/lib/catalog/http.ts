import { jsonResponse } from "@/lib/api-validation";
import { CatalogAccessDenied } from "./service";

export function catalogError(error: unknown) {
    if (error instanceof CatalogAccessDenied) return jsonResponse({ message: "Forbidden" }, 403);
    // Do not log database messages with values or connection details, or reveal them in the response.
    console.error("Catalog request failed:", error instanceof Error ? error.name : "Unknown error");
    return jsonResponse({ message: "Внутрішня помилка сервера" }, 500);
}
