import type { NextResponse } from "next/server";
import { jsonResponse } from "@/lib/api-validation";
import { RepairError } from "@/lib/repair/service";

/** Maps domain errors to HTTP; anything unexpected is logged and answered with a generic 500 (no internals leak). */
export function handleError(error: unknown): NextResponse {
    if (error instanceof RepairError) return jsonResponse({ message: error.message, code: error.code }, error.status);
    console.error("Unhandled API error:", error);
    return jsonResponse({ message: "Внутрішня помилка сервера" }, 500);
}
