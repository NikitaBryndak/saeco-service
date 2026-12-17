/** Only same-site relative paths may be used as a post-login destination (no open redirect via callbackUrl). */
export function safeCallback(value: string | null | undefined, fallback = "/dashboard"): string {
    if (!value) return fallback;
    if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
    // control characters (newlines, tabs) can be used to smuggle a scheme past the checks above
    if (/[\u0000-\u001f\u007f]/.test(value)) return fallback;
    return value;
}
