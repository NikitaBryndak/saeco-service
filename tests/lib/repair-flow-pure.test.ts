import { describe, it, expect } from "vitest";
import { ballWith, nextStep, clientStepIndex, needsFollowUp, isOverdue, normalizeBrand, normalizeSerial, hoursSince, CLIENT_STEP_COUNT, type FlowJob } from "@/lib/repair/flow";
import { REPAIR_STATUSES, CLIENT_STEPS, KNOWN_BRANDS, type RepairStatus } from "@/config/repair";

const job = (status: RepairStatus, extra: Partial<FlowJob> = {}): FlowJob => ({ status, assignedMaster: null, cancelled: false, hasDiagnosis: false, ...extra });

describe("ballWith: whose move is it?", () => {
    // Written out by hand from the workflow description, independent of the implementation.
    const expected: Array<[RepairStatus, Partial<FlowJob>, string]> = [
        ["pool", {}, "manager"],
        ["received", {}, "workshop"],
        ["received", { assignedMaster: "+380670000004" }, "workshop"],
        ["diagnosing", { hasDiagnosis: false }, "workshop"],
        ["diagnosing", { hasDiagnosis: true }, "manager"],
        ["quoted", {}, "client"],
        ["approved", {}, "workshop"],
        ["in_repair", {}, "workshop"],
        ["waiting_parts", {}, "manager"],
        ["qa", {}, "manager"],
        ["ready", {}, "client"],
        ["paid", {}, "manager"],
        ["closed", {}, "none"],
    ];
    for (const [status, extra, ball] of expected) {
        it(`${status} ${JSON.stringify(extra)} → ${ball}`, () => expect(ballWith(job(status, extra))).toBe(ball));
    }
    it("a cancelled job is nobody's move, in every status", () => {
        for (const s of REPAIR_STATUSES) expect(ballWith(job(s, { cancelled: true }))).toBe("none");
    });
    it("covers every status (a new status must be placed on purpose)", () => {
        expect(new Set(expected.map((e) => e[0]))).toEqual(new Set(REPAIR_STATUSES));
    });
});

describe("nextStep", () => {
    it("returns the ball and a Ukrainian line for every status", () => {
        for (const s of REPAIR_STATUSES) {
            const n = nextStep(job(s));
            expect(n.ball).toBe(ballWith(job(s)));
            expect(n.label.length).toBeGreaterThan(2);
        }
    });
    it("distinguishes an unassigned job and a diagnosed one", () => {
        expect(nextStep(job("received")).label).toBe("Потрібен майстер");
        expect(nextStep(job("received", { assignedMaster: "+380670000004" })).label).toBe("Очікує майстра");
        expect(nextStep(job("diagnosing")).label).toBe("Діагностика");
        expect(nextStep(job("diagnosing", { hasDiagnosis: true })).label).toBe("Скласти кошторис");
        expect(nextStep(job("in_repair", { cancelled: true })).label).toBe("Скасовано");
    });
});

describe("clientStepIndex", () => {
    it("never goes backwards along the happy path and stays inside the five steps", () => {
        const path: RepairStatus[] = ["pool", "received", "diagnosing", "quoted", "approved", "in_repair", "waiting_parts", "qa", "ready", "paid", "closed"];
        let prev = 0;
        for (const s of path) {
            const i = clientStepIndex(s);
            expect(i).toBeGreaterThanOrEqual(prev);
            expect(i).toBeLessThan(CLIENT_STEP_COUNT);
            prev = i;
        }
        expect(CLIENT_STEPS).toHaveLength(5);
        expect(clientStepIndex("pool")).toBe(0);
        expect(clientStepIndex("ready")).toBe(4);
        expect(clientStepIndex("closed")).toBe(4);
    });
});

describe("aging helpers", () => {
    const now = new Date("2026-03-10T12:00:00Z");
    const aging = (o: Partial<Parameters<typeof needsFollowUp>[0]> = {}) => ({ status: "quoted" as RepairStatus, urgency: "normal" as const, updatedAt: new Date("2026-03-09T11:00:00Z"), slaDueAt: null, cancelled: false, ...o });

    it("hoursSince is never negative", () => {
        expect(hoursSince(new Date("2026-03-10T10:00:00Z"), now)).toBe(2);
        expect(hoursSince(new Date("2026-03-11T10:00:00Z"), now)).toBe(0);
    });
    it("a quote is flagged for follow-up after 24 h of silence, not before, and only while quoted", () => {
        expect(needsFollowUp(aging(), now)).toBe(true); // 25 h
        expect(needsFollowUp(aging({ updatedAt: new Date("2026-03-09T12:00:01Z") }), now)).toBe(false); // 23h59
        expect(needsFollowUp(aging({ updatedAt: new Date("2026-03-09T12:00:00Z") }), now)).toBe(true); // exactly 24h
        expect(needsFollowUp(aging({ status: "approved" }), now)).toBe(false);
        expect(needsFollowUp(aging({ cancelled: true }), now)).toBe(false);
    });
    it("overdue means a missed SLA on a live job that has not reached 'ready'", () => {
        const late = new Date("2026-03-10T11:59:59Z");
        expect(isOverdue(aging({ status: "in_repair", slaDueAt: late }), now)).toBe(true);
        expect(isOverdue(aging({ status: "in_repair", slaDueAt: new Date("2026-03-10T12:00:01Z") }), now)).toBe(false);
        for (const s of ["ready", "paid", "closed"] as const) expect(isOverdue(aging({ status: s, slaDueAt: late }), now)).toBe(false);
        expect(isOverdue(aging({ status: "in_repair", slaDueAt: late, cancelled: true }), now)).toBe(false);
        expect(isOverdue(aging({ status: "in_repair", slaDueAt: null }), now)).toBe(false);
    });
});

describe("normalizeBrand", () => {
    it.each([
        ["saeco", "Saeco"], ["SAECO", "Saeco"], ["  Saeco  ", "Saeco"], ["delonghi", "DeLonghi"], ["De'Longhi", "DeLonghi"], ["de longhi", "DeLonghi"], ["DE-LONGHI", "DeLonghi"], ["De`Longhi", "DeLonghi"],
        ["філіпс", "Philips"], ["Делонги", "DeLonghi"], ["Саеко", "Saeco"], ["PHILIPS", "Philips"], ["jura", "Jura"],
    ])("%s → %s", (input, expected) => expect(normalizeBrand(input)).toBe(expected));
    it("keeps unknown brands as typed, only trimming and collapsing spaces", () => {
        expect(normalizeBrand("  Some   Brand ")).toBe("Some Brand");
        expect(normalizeBrand("Zyx")).toBe("Zyx");
    });
    it("maps every known brand to itself, in any case", () => {
        for (const b of KNOWN_BRANDS) {
            expect(normalizeBrand(b)).toBe(b);
            expect(normalizeBrand(b.toUpperCase())).toBe(b);
            expect(normalizeBrand(b.toLowerCase())).toBe(b);
        }
    });
    it("empty and blank input stay empty", () => {
        expect(normalizeBrand("")).toBe("");
        expect(normalizeBrand("   ")).toBe("");
    });
});

describe("normalizeSerial", () => {
    it("trims, collapses spaces and upper-cases so one machine has one spelling", () => {
        expect(normalizeSerial("  sn 123  abc ")).toBe("SN 123 ABC");
        expect(normalizeSerial("")).toBe("");
        expect(normalizeSerial("ab12")).toBe(normalizeSerial("AB12 "));
    });
});
