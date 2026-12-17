import { describe, expect, it } from "vitest";
import ServiceJob from "@/models/serviceJob";
import type { RepairActor } from "@/lib/repair/rules";
import { clientView, listItem, staffView, trackView, type JobDoc } from "@/lib/repair/views";

const manager: RepairActor = { phone: "+380****0002", name: "Менеджер", role: "manager", scopes: ["front-jobs"] };
const master: RepairActor = { phone: "+380****0004", name: "Майстер", role: "master", scopes: ["workshop-queue"] };
const client: RepairActor = { phone: "+380****0006", name: "Клієнт", role: "client", scopes: ["my-orders"] };

function job(overrides: Partial<JobDoc> = {}): JobDoc {
    return new ServiceJob({
        number: "R-000001", publicToken: "test-tracking-token", clientName: client.name, clientPhone: client.phone,
        description: "Не заварює каву", status: "received", receivedAt: new Date("2026-03-27T21:55:00Z"),
        createdAt: new Date("2026-03-01T00:00:00Z"), updatedAt: new Date("2026-03-31T18:00:00Z"),
        ...overrides,
    }).toObject();
}

const now = new Date("2026-03-31T21:00:00Z"); // 1 April, 00:00 in Kyiv

function detailAt(value: JobDoc, actor: RepairActor, clock: Date) {
    return staffView(value, [], actor, [], clock);
}

describe("staff physical intake age", () => {
    it.each([
        ["2026-03-27T21:59:59.999Z", 0, "normal"], // same Kyiv date as receipt
        ["2026-03-27T22:00:00Z", 1, "normal"], // next date after only five minutes
        ["2026-03-29T20:59:59.999Z", 2, "normal"],
        ["2026-03-29T21:00:00Z", 3, "amber"], // spring DST changed local midnight from 22:00Z to 21:00Z
        ["2026-03-31T20:59:59.999Z", 4, "amber"],
        ["2026-03-31T21:00:00Z", 5, "red"],
    ])("at %s the list and drawer report %i Kyiv calendar days (%s)", (iso, days, tone) => {
        const value = job();
        const clock = new Date(iso);
        expect(listItem(value, manager, clock)).toHaveProperty("intakeAge", { days, tone });
        expect(detailAt(value, manager, clock)).toHaveProperty("intakeAge", { days, tone });
    });

    it("uses Kyiv local dates even when five calendar days span more than 120 hours at fall DST", () => {
        const value = job({ receivedAt: new Date("2026-10-21T21:10:00Z") }); // 22 Oct 00:10 EEST
        expect(listItem(value, manager, new Date("2026-10-26T21:59:59Z"))).toHaveProperty("intakeAge", { days: 4, tone: "amber" });
        expect(listItem(value, manager, new Date("2026-10-26T22:00:00Z"))).toHaveProperty("intakeAge", { days: 5, tone: "red" });
    });

    it.each(["received", "ready", "paid"] as const)("does not guess a receipt for a legacy %s job", (status) => {
        const value = job({ status, receivedAt: undefined });
        expect(listItem(value, manager, now)).toHaveProperty("intakeAge", { days: null, tone: "unknown" });
        expect(detailAt(value, manager, now)).toMatchObject({ receivedAt: null, intakeAge: { days: null, tone: "unknown" } });
    });

    it("does not signal custody for a phone enquiry without a device", () => {
        expect(listItem(job({ status: "pool", source: "phone", receivedAt: undefined }), manager, now)).toHaveProperty("intakeAge", null);
    });

    it("does not count down or show a known age when the recorded receipt is in the future", () => {
        expect(listItem(job({ receivedAt: new Date("2026-03-31T21:01:00Z") }), manager, now)).toHaveProperty("intakeAge", { days: null, tone: "unknown" });
    });

    it.each(["quoted", "waiting_parts", "ready", "paid"] as const)("continues calendar age in %s without treating work or payment as pickup", (status) => {
        expect(listItem(job({ status, labourMinutes: 45 }), manager, now)).toHaveProperty("intakeAge", { days: 5, tone: "red" });
    });

    it("shows no live intake indicator after handover or on existing cancelled archive entries", () => {
        expect(listItem(job({ status: "closed" }), manager, now)).toHaveProperty("intakeAge", null);
        expect(listItem(job({ status: "paid", closedAt: now }), manager, now)).toHaveProperty("intakeAge", null);
        expect(listItem(job({ cancellation: { kind: "manager", at: now, reason: "", by: manager.phone, byName: manager.name } }), manager, now)).toHaveProperty("intakeAge", null);
    });

    it("keeps the existing SLA independent of calendar age", () => {
        expect(listItem(job(), manager, now)).toMatchObject({ overdue: false, intakeAge: { days: 5, tone: "red" } });
        const slaDueAt = new Date("2026-03-31T20:59:59Z");
        const receivedAt = new Date("2026-03-31T21:00:00Z");
        expect(listItem(job({ urgency: "urgent", slaDueAt, receivedAt }), manager, now)).toMatchObject({ overdue: true, intakeAge: { days: 0, tone: "normal" } });
        for (const status of ["ready", "paid"] as const) {
            expect(listItem(job({ status, urgency: "urgent", slaDueAt }), manager, now)).toMatchObject({ overdue: false, intakeAge: { days: 5, tone: "red" } });
        }
    });

    it("allows front desk and workshop without adding phone data to the workshop", () => {
        expect(listItem(job(), manager, now)).toHaveProperty("clientPhone", client.phone);
        const item = listItem(job(), master, now);
        expect(item).toHaveProperty("intakeAge", { days: 5, tone: "red" });
        expect(item).not.toHaveProperty("clientPhone");
        const detail = detailAt(job(), master, now);
        expect(detail).toHaveProperty("intakeAge", { days: 5, tone: "red" });
        expect(detail).not.toHaveProperty("clientPhone");
    });

    it("omits receipt and intake age from client list, client detail and public tracking", () => {
        const value = job();
        expect(detailAt(value, manager, now)).toHaveProperty("receivedAt", value.receivedAt);
        for (const exposed of [listItem(value, client, now), clientView(value, [], []), trackView(value, [], [])]) {
            expect(exposed).not.toHaveProperty("receivedAt");
            expect(exposed).not.toHaveProperty("intakeAge");
        }
    });
});
