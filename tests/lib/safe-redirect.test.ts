import { describe, it, expect } from "vitest";
import { safeCallback } from "@/lib/safe-redirect";

describe("safeCallback (post-login redirect target)", () => {
    it("keeps same-site relative paths, including query strings", () => {
        expect(safeCallback("/dashboard/front")).toBe("/dashboard/front");
        expect(safeCallback("/dashboard/front?status=ready&page=2")).toBe("/dashboard/front?status=ready&page=2");
    });
    it("falls back for empty or missing values", () => {
        expect(safeCallback(null)).toBe("/dashboard");
        expect(safeCallback(undefined)).toBe("/dashboard");
        expect(safeCallback("")).toBe("/dashboard");
        expect(safeCallback("", "/x")).toBe("/x");
    });
    it.each([
        ["https://evil.example"], ["http://evil.example/x"], ["//evil.example"], ["///evil.example"], ["/\\evil.example"], ["\\\\evil.example"],
        ["javascript:alert(1)"], ["data:text/html,hi"], ["evil.example"], ["/%0d%0a" + "\r\nhttps://evil.example"], ["/\t/evil.example"], ["/\n//evil.example"],
    ])("rejects %j (open redirect)", (value) => {
        expect(safeCallback(value)).toBe("/dashboard");
    });
});
