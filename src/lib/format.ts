/** Display helpers (pure; Ukrainian). */

/** Ukrainian plural: plural(1, ["година","години","годин"]) → "година"; 2–4 → "години"; 5–20, 0 → "годин"; 21 → "година". */
export function plural(n: number, forms: readonly [string, string, string]): string {
    const abs = Math.abs(Math.trunc(n));
    const mod10 = abs % 10;
    const mod100 = abs % 100;
    if (mod10 === 1 && mod100 !== 11) return forms[0];
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
    return forms[2];
}

/** "щойно", "5 хв тому", "3 год тому", "2 дн тому"; older than 30 days falls back to the date. */
export function timeAgo(date: string | Date, now: Date = new Date()): string {
    const d = typeof date === "string" ? new Date(date) : date;
    const sec = Math.round((now.getTime() - d.getTime()) / 1000);
    if (!Number.isFinite(sec)) return "—";
    if (sec < 45) return "щойно";
    const min = Math.round(sec / 60);
    if (min < 60) return `${min} хв тому`;
    const hours = Math.round(min / 60);
    if (hours < 24) return `${hours} год тому`;
    const days = Math.round(hours / 24);
    if (days <= 30) return `${days} дн тому`;
    return d.toLocaleDateString("uk-UA", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", year: "numeric" });
}

/** Hours as a short span: null → "—", under one hour → "<1 год", under two days → "N год", else "N дн". */
export function formatHours(hours: number | null | undefined): string {
    if (hours === null || hours === undefined || !Number.isFinite(hours)) return "—";
    if (hours < 1) return "<1 год";
    if (hours < 48) return `${Math.round(hours)} год`;
    return `${Math.round(hours / 24)} дн`;
}

export function initials(name: string): string {
    const letters = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "");
    return letters.join("") || "•";
}
