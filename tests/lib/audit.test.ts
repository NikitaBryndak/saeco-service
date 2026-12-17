import { describe, it, expect, vi } from "vitest";
import AuditLog from "@/models/auditLog";
import { logAudit } from "@/lib/audit";

describe("logAudit", () => {
    it("persists the event with defaults and drops undefined details", async () => {
        await logAudit({ action: "user.created", entityType: "user", entityId: "u1", userId: "+380670000001", details: { a: 1, b: undefined } });
        const doc = (await AuditLog.findOne({ action: "user.created" }).lean()) as Record<string, unknown>;
        expect(doc).toMatchObject({ entityType: "user", entityId: "u1", userId: "+380670000001", source: "application", details: { a: 1 } });
        expect(doc.eventId).toMatch(/^[0-9a-f-]{36}$/);
        expect("b" in (doc.details as object)).toBe(false);
    });

    it("never throws, even when the write fails (an audit outage must not break the business action)", async () => {
        const err = vi.spyOn(console, "error").mockImplementation(() => {});
        // entityType outside the enum fails validation
        await expect(logAudit({ action: "x", entityType: "nope" as never, userId: "u" })).resolves.toBeUndefined();
        expect(err).toHaveBeenCalled();
        err.mockRestore();
    });

    it("gives every event a unique id", async () => {
        await Promise.all(Array.from({ length: 5 }, () => logAudit({ action: "same", entityType: "system", userId: "u" })));
        const ids = (await AuditLog.find({ action: "same" }).lean()).map((d) => (d as unknown as { eventId: string }).eventId);
        expect(new Set(ids).size).toBe(5);
    });
});
