import { describe, it, expect } from "vitest";
import { plural, timeAgo, formatHours, initials } from "@/lib/format";
import { STAGES, STATUS_CHIP } from "@/lib/repair/presentation";
import { REPAIR_STATUSES } from "@/config/repair";

describe("plural (Ukrainian)", () => {
    const f = ["година", "години", "годин"] as const;
    it.each([[0, "годин"], [1, "година"], [2, "години"], [4, "години"], [5, "годин"], [11, "годин"], [12, "годин"], [14, "годин"], [21, "година"], [22, "години"], [25, "годин"], [101, "година"], [111, "годин"], [112, "годин"]])("%i → %s", (n, word) => expect(plural(n, f)).toBe(word));
});

describe("timeAgo", () => {
    const now = new Date("2026-03-10T12:00:00Z");
    const ago = (ms: number) => new Date(now.getTime() - ms);
    it("buckets sensibly", () => {
        expect(timeAgo(ago(10_000), now)).toBe("щойно");
        expect(timeAgo(ago(5 * 60_000), now)).toBe("5 хв тому");
        expect(timeAgo(ago(3 * 3_600_000), now)).toBe("3 год тому");
        expect(timeAgo(ago(2 * 86_400_000), now)).toBe("2 дн тому");
        expect(timeAgo(ago(40 * 86_400_000), now)).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
    });
    it("accepts ISO strings and survives garbage and the future", () => {
        expect(timeAgo(ago(7 * 60_000).toISOString(), now)).toBe("7 хв тому");
        expect(timeAgo("not a date", now)).toBe("—");
        expect(timeAgo(new Date(now.getTime() + 60_000), now)).toBe("щойно");
    });
});

describe("formatHours / initials", () => {
    it("formats spans", () => {
        expect(formatHours(null)).toBe("—");
        expect(formatHours(undefined)).toBe("—");
        expect(formatHours(Number.NaN)).toBe("—");
        expect(formatHours(0.4)).toBe("<1 год");
        expect(formatHours(5.4)).toBe("5 год");
        expect(formatHours(47)).toBe("47 год");
        expect(formatHours(72)).toBe("3 дн");
    });
    it("takes up to two initials", () => {
        expect(initials("Менеджер Ольга")).toBe("МО");
        expect(initials("  марія  ")).toBe("М");
        expect(initials("")).toBe("•");
        expect(initials("A B C")).toBe("AB");
    });
});

describe("board presentation", () => {
    it("every status sits in exactly one kanban stage and has a badge colour", () => {
        const all = STAGES.flatMap((s) => [...s.statuses]);
        expect(new Set(all).size).toBe(all.length);
        expect(new Set(all)).toEqual(new Set(REPAIR_STATUSES.filter((s) => s !== "closed")));
        for (const s of REPAIR_STATUSES) expect(s in STATUS_CHIP).toBe(true);
    });
});
