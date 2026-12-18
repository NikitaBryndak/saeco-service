import { expect, it } from "vitest";
import { kyivMinute, parseKyivMinute, reportBounds, reportDays } from "@/lib/books/dates";

it("uses inclusive calendar days in Kyiv, including the spring clock change", () => {
    const bounds = reportBounds("2026-03-29", "2026-03-29");
    expect(bounds?.start.toISOString()).toBe("2026-03-28T22:00:00.000Z");
    expect(bounds?.end.toISOString()).toBe("2026-03-29T21:00:00.000Z");
    expect(reportDays(new Date("2026-06-30T21:05Z"))).toEqual({ from: "2026-07-01", to: "2026-07-01" });
});

it("round-trips an appointment in summer time and rejects an impossible date", () => {
    const value = "2026-07-16T17:25";
    const date = parseKyivMinute(value);
    expect(date?.toISOString()).toBe("2026-07-16T14:25:00.000Z");
    expect(date && kyivMinute(date)).toBe(value);
    expect(parseKyivMinute("2026-02-31T14:30")).toBeNull();
    expect(reportBounds("2026-03-30", "2026-03-29")).toBeNull();
});
