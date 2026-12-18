import type { z } from "zod";
import { ATTACHMENT_LIMITS } from "@/config/repair";
import { badRequest, jsonResponse, parseBody, parseWith, type ValidationOutcome } from "@/lib/api-validation";

/** JSON for photo-free submissions; multipart carries the same JSON payload and one image. */
export async function parseCreationBody<T extends z.ZodType>(req: Request, schema: T): Promise<ValidationOutcome<{ input: z.output<T>; photo?: File }>> {
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) {
        const parsed = await parseBody(req, schema);
        return parsed.ok ? { ok: true, data: { input: parsed.data } } : parsed;
    }
    if (Number(req.headers.get("content-length")) > ATTACHMENT_LIMITS.maxBytes + 200_000) {
        return { ok: false, response: jsonResponse({ message: "Файл завеликий.", code: "too_large", field: "file" }, 413) };
    }
    let form: FormData;
    let input: unknown;
    try {
        form = await req.formData();
        const raw = form.get("data");
        if (typeof raw !== "string") throw new Error("Missing data field");
        input = JSON.parse(raw);
    } catch {
        return { ok: false, response: badRequest("Некоректний формат даних запиту.") };
    }
    const parsed = parseWith(schema, input);
    if (!parsed.ok) return parsed;
    const files = form.getAll("file");
    if (files.length > 1 || typeof files[0] === "string") return { ok: false, response: badRequest("Додайте одне фото.", "file") };
    return { ok: true, data: { input: parsed.data, photo: files[0] } };
}
