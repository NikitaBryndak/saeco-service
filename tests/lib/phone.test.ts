import { describe, it, expect } from "vitest";
import { normalizePhone } from "@/lib/phone";

describe("normalizePhone", () => {
    it.each([
        ["+380689070070", "+380689070070"],
        ["+38 068 90 700 70", "+380689070070"],
        ["380689070070", "+380689070070"],
        ["+38 (068) 907-00-70", "+380689070070"],
        ["0689070070", "+380689070070"], // national format
        ["80689070070", "+380689070070"], // legacy 8-0 prefix
    ])("normalizes %s", (input, expected) => {
        expect(normalizePhone(input)).toBe(expected);
    });

    it.each([[""], ["abc"], ["123"], ["+01234567890"], ["+3806890700701234567"], [null], [undefined], [380689070070], [{}]])("rejects %j", (input) => {
        expect(normalizePhone(input)).toBeNull();
    });

    it("maps every format of one number to the same key (one rate-limit bucket, one account)", () => {
        const forms = ["+380689070070", "0689070070", "380 68 907 00 70", "+38(068)9070070"];
        expect(new Set(forms.map(normalizePhone)).size).toBe(1);
    });
});
