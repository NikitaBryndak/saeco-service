import { describe, it, expect } from "vitest";
import { computeQuote, quoteLinesSchema } from "@/lib/repair/quote";
import { addWorkingDays } from "@/lib/working-days";
import { actionSchema, publicRequestSchema, walkInSchema } from "@/lib/repair/schemas";
import { ACTION_NAMES } from "@/lib/repair/rules";
import { PUBLIC_EVENT_LABELS } from "@/config/repair";

describe("computeQuote", () => {
    it("sums quantity × unit price exactly in kopiyky", () => {
        expect(computeQuote([{ kind: "part", label: "x", quantity: 7, unitKop: 1999 }, { kind: "other", label: "y", quantity: 3, unitKop: 1 }]))
            .toEqual({ subtotalKop: 13996, discountKop: 0, totalKop: 13996 });
    });
});

describe("quote validation", () => {
    const line = { kind: "labour", label: "Робота", quantity: 1, unitKop: 100 };
    it("accepts a valid line and rejects every bad field", () => {
        expect(quoteLinesSchema.safeParse([line]).success).toBe(true);
        for (const bad of [
            { ...line, kind: "gift" }, { ...line, label: "" }, { ...line, label: "x".repeat(121) }, { ...line, quantity: 0 }, { ...line, quantity: 1.5 }, { ...line, quantity: 1001 },
            { ...line, unitKop: -1 }, { ...line, unitKop: 10.5 }, { ...line, unitKop: 100_000_001 }, { ...line, unitKop: "100" }, { ...line, unitKop: Number.NaN },
        ]) {
            expect(quoteLinesSchema.safeParse([bad]).success, JSON.stringify(bad)).toBe(false);
        }
    });
    it("needs at least one and at most 30 lines", () => {
        expect(quoteLinesSchema.safeParse([]).success).toBe(false);
        expect(quoteLinesSchema.safeParse(Array.from({ length: 30 }, () => line)).success).toBe(true);
        expect(quoteLinesSchema.safeParse(Array.from({ length: 31 }, () => line)).success).toBe(false);
    });
});

describe("addWorkingDays", () => {
    const iso = (d: Date) => d.toISOString();
    it("adds calendar days inside the week", () => {
        expect(iso(addWorkingDays(new Date("2026-03-04T10:00:00Z"), 1))).toBe("2026-03-05T10:00:00.000Z"); // Wed → Thu
    });
    it("skips the weekend: Friday + 1 working day = Monday", () => {
        expect(iso(addWorkingDays(new Date("2026-03-06T15:30:00Z"), 1))).toBe("2026-03-09T15:30:00.000Z");
    });
    it("from Saturday or Sunday the next working day is Monday", () => {
        expect(iso(addWorkingDays(new Date("2026-03-07T09:00:00Z"), 1))).toBe("2026-03-09T09:00:00.000Z");
        expect(iso(addWorkingDays(new Date("2026-03-08T09:00:00Z"), 1))).toBe("2026-03-09T09:00:00.000Z");
    });
    it("zero days is the same instant and the input is not mutated", () => {
        const d = new Date("2026-03-04T10:00:00Z");
        expect(addWorkingDays(d, 0).getTime()).toBe(d.getTime());
        addWorkingDays(d, 5);
        expect(d.toISOString()).toBe("2026-03-04T10:00:00.000Z");
    });
    it("five working days is exactly one calendar week", () => {
        expect(iso(addWorkingDays(new Date("2026-03-04T10:00:00Z"), 5))).toBe("2026-03-11T10:00:00.000Z");
    });
});

describe("action schema ↔ state machine consistency", () => {
    it("every action the machine knows has a schema, and vice versa", () => {
        const schemaActions = actionSchema.options.map((o) => o.shape.action.value).sort();
        expect(schemaActions).toEqual([...ACTION_NAMES].sort());
    });
    it("only actions that show something to the client have a public label", () => {
        for (const key of Object.keys(PUBLIC_EVENT_LABELS)) expect([...ACTION_NAMES, "created"]).toContain(key);
        expect(PUBLIC_EVENT_LABELS.submit_findings).toBeUndefined();
    });
    it("rejects unknown actions and missing required fields", () => {
        expect(actionSchema.safeParse({ action: "delete_everything" }).success).toBe(false);
        expect(actionSchema.safeParse({ action: "submit_qa", labourMinutes: 0, workNote: "ok ok" }).success).toBe(false);
        expect(actionSchema.safeParse({ action: "submit_qa", labourMinutes: 1.5, workNote: "ok ok" }).success).toBe(false);
        expect(actionSchema.safeParse({ action: "submit_qa", labourMinutes: 1441, workNote: "ok ok" }).success).toBe(false);
        expect(actionSchema.safeParse({ action: "approve_quote" }).success).toBe(false); // version required
        expect(actionSchema.safeParse({ action: "register", device: { brand: "" } }).success).toBe(false);
        expect(actionSchema.safeParse({ action: "cancel", reason: "x" }).success).toBe(false);
    });
    it("strips unknown fields so they cannot reach the update", () => {
        const parsed = actionSchema.parse({ action: "cancel", reason: "Причина", status: "closed", $set: { x: 1 } });
        expect(parsed).toEqual({ action: "cancel", reason: "Причина" });
    });
});

describe("request schemas", () => {
    const base = { firstName: "Марія", lastName: "Коваль", phoneNumber: "0689070070", description: "Не заварює каву" };
    it("accept the minimal public request and default the device", () => {
        expect(publicRequestSchema.safeParse(base).success).toBe(true);
    });
    it("reject short descriptions and bad names", () => {
        expect(publicRequestSchema.safeParse({ ...base, description: "ні" }).success).toBe(false);
        expect(publicRequestSchema.safeParse({ ...base, firstName: "М" }).success).toBe(false);
        expect(publicRequestSchema.safeParse({ ...base, lastName: "  " }).success).toBe(false);
        expect(publicRequestSchema.safeParse({ ...base, description: "x".repeat(1001) }).success).toBe(false);
        expect(publicRequestSchema.safeParse({ ...base, urgency: "asap" }).success).toBe(false);
    });
    it("walk-in requires a device brand", () => {
        const intake = { clientPhone: "+380689070070", description: base.description };
        expect(walkInSchema.safeParse({ ...intake, device: { brand: "", model: "" } }).success).toBe(false);
        expect(walkInSchema.safeParse({ ...intake, device: { brand: "Saeco" } }).success).toBe(true);
        expect(walkInSchema.safeParse({ description: base.description, device: { brand: "Saeco" } }).success).toBe(false);
    });
});
