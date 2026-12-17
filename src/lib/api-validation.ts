import { NextResponse } from "next/server";
import { z } from "zod";
import { SECURITY_HEADERS } from "@/config/constants";

export type ValidationOutcome<T> = { ok: true; data: T } | { ok: false; response: NextResponse };

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): NextResponse {
    return NextResponse.json(body, { status, headers: { ...SECURITY_HEADERS, ...headers } });
}

export function badRequest(message: string, field?: string): NextResponse {
    return jsonResponse(field ? { message, field } : { message }, 400);
}

/** Validate a payload against a schema; on failure the first issue (its custom message) becomes a 400. */
export function parseWith<T extends z.ZodType>(schema: T, data: unknown): ValidationOutcome<z.output<T>> {
    const parsed = schema.safeParse(data);
    if (parsed.success) return { ok: true, data: parsed.data };
    const issue = parsed.error.issues[0];
    const field = issue?.path.length ? String(issue.path[0]) : undefined;
    return { ok: false, response: badRequest(issue?.message ?? "Некоректні вхідні дані.", field) };
}

/** Read + validate a JSON body. Malformed JSON is a 400, not a thrown 500. */
export async function parseBody<T extends z.ZodType>(request: Request, schema: T): Promise<ValidationOutcome<z.output<T>>> {
    let raw: unknown;
    try {
        raw = await request.json();
    } catch {
        return { ok: false, response: badRequest("Некоректний формат даних запиту.") };
    }
    return parseWith(schema, raw);
}
