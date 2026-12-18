import { TIMEZONE } from "@/config/constants";

const clock = new Intl.DateTimeFormat("sv-SE", {
    timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function kyivMinute(date: Date): string {
    return clock.format(date).replace(" ", "T");
}

/** Parse a date/time entered in the service desk's Kyiv clock, not the browser or server time zone. */
export function parseKyivMinute(value: string): Date | null {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
    const nominal = Date.parse(`${value}:00Z`);
    if (!Number.isFinite(nominal)) return null;
    const offset = Date.parse(`${kyivMinute(new Date(nominal))}:00Z`) - nominal;
    const date = new Date(nominal - offset);
    return kyivMinute(date) === value ? date : null;
}

export function reportDays(now: Date, from?: string, to?: string) {
    const today = kyivMinute(now).slice(0, 10);
    return { from: from || `${today.slice(0, 8)}01`, to: to || today };
}

export function reportBounds(from: string, to: string) {
    const start = parseKyivMinute(`${from}T00:00`);
    const endDay = parseKyivMinute(`${to}T00:00`);
    if (!start || !endDay || from > to) return null;
    const nextDay = new Date(`${to}T12:00Z`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    const end = parseKyivMinute(`${nextDay.toISOString().slice(0, 10)}T00:00`);
    return end ? { start, end } : null;
}
