import { PHONE_REGEX } from "@/config/constants";

/**
 * Normalizes a user-supplied phone number to canonical "+<digits>" form.
 * Ukrainian national formats are completed: "0689070070" → "+380689070070", "80689070070" → "+380689070070".
 * Returns null on malformed input — callers must treat that as invalid with a uniform error (no existence oracle).
 */
export function normalizePhone(input: unknown): string | null {
    if (typeof input !== "string") return null;
    let digits = input.replace(/\D/g, "");
    if (/^0\d{9}$/.test(digits)) digits = `38${digits}`;
    else if (/^80\d{9}$/.test(digits)) digits = `3${digits}`;
    const canonical = `+${digits}`;
    return PHONE_REGEX.test(canonical) ? canonical : null;
}
