/**
 * Money is stored as integer kopiyky (1 UAH = 100 kop). No floats are ever persisted or summed.
 * Pure module: safe to import from client components.
 */

/** Round half away from zero after dropping float noise (15 significant digits): 1.005 * 100 = 100.49999999999999 → 101. */
function roundHalfAway(x: number): number {
    const cleaned = Number(Math.abs(x).toPrecision(15));
    const r = Math.sign(x) * Math.round(cleaned);
    return r === 0 ? 0 : r; // never -0
}

/** Parse a UAH amount (number or "1 234,50") to integer kopiyky. Returns null for non-finite input. */
export function uahToKop(input: number | string): number | null {
    const text = typeof input === "number" ? null : String(input).replace(/\s/g, "").replace(",", ".");
    if (text === "") return null;
    const n = text === null ? (input as number) : Number(text);
    if (!Number.isFinite(n)) return null;
    return roundHalfAway(n * 100);
}

export function isKop(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value);
}

/** 125050 → "1 250,50 ₴"; whole amounts drop the decimals: 125000 → "1 250 ₴". */
export function formatKop(kop: number): string {
    const negative = kop < 0;
    const abs = Math.abs(kop);
    const whole = Math.floor(abs / 100);
    const frac = abs % 100;
    const wholeText = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
    const text = frac === 0 ? wholeText : `${wholeText},${String(frac).padStart(2, "0")}`;
    return `${negative ? "−" : ""}${text}\u00a0₴`;
}

/** Percentage of an integer amount, rounded half-up to a whole kopiyka. percent may have decimals (e.g. 12.5). */
export function percentOfKop(kop: number, percent: number): number {
    return roundHalfAway((kop * percent) / 100);
}
