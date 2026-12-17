import { describe, it, expect } from "vitest";
import { uahToKop, formatKop, percentOfKop, isKop } from "@/shared/money";

describe("uahToKop", () => {
    it.each([
        [1250, 125000],
        ["1 250,50", 125050],
        ["0.1", 10],
        [0.29, 29], // 0.29 * 100 = 28.999999999999996 in floats
        [1.005, 101], // rounds half up at the kopiyka
        ["19,99", 1999],
    ])("converts %s to %i kop", (input, expected) => {
        expect(uahToKop(input as string | number)).toBe(expected);
    });
    it("rejects non-numeric input", () => {
        expect(uahToKop("abc")).toBeNull();
        expect(uahToKop("")).toBeNull();
        expect(uahToKop("  ")).toBeNull();
        expect(uahToKop(Number.NaN)).toBeNull();
        expect(uahToKop(Infinity)).toBeNull();
    });
    it("never returns negative zero", () => {
        expect(Object.is(uahToKop(-0.001), 0)).toBe(true);
    });
});

describe("formatKop", () => {
    it("drops decimals for whole amounts and groups thousands", () => {
        expect(formatKop(125000)).toBe("1\u00a0250\u00a0₴");
        expect(formatKop(0)).toBe("0\u00a0₴");
    });
    it("keeps two decimals otherwise", () => {
        expect(formatKop(125050)).toBe("1\u00a0250,50\u00a0₴");
        expect(formatKop(5)).toBe("0,05\u00a0₴");
    });
    it("formats negatives with a minus sign", () => {
        expect(formatKop(-2500)).toBe("−25\u00a0₴");
    });
});

describe("percentOfKop", () => {
    it("rounds half up to whole kopiyky", () => {
        expect(percentOfKop(10000, 10)).toBe(1000);
        expect(percentOfKop(333, 10)).toBe(33);
        expect(percentOfKop(335, 10)).toBe(34);
        expect(percentOfKop(10000, 12.5)).toBe(1250);
    });
});

describe("isKop", () => {
    it("accepts only safe integers", () => {
        expect(isKop(100)).toBe(true);
        expect(isKop(1.5)).toBe(false);
        expect(isKop("100")).toBe(false);
        expect(isKop(Number.MAX_SAFE_INTEGER + 2)).toBe(false);
    });
});
