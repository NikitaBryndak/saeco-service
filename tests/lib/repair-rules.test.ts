import { describe, it, expect } from "vitest";
import { ACTION_NAMES, availableActions, evaluateAction, isClientOf, type EvalContext, type JobState, type RepairActor } from "@/lib/repair/rules";
import type { ActionInput, ActionName } from "@/lib/repair/schemas";
import { actionSchema } from "@/lib/repair/schemas";
import { REPAIR_STATUSES, type RepairStatus } from "@/config/repair";

const NOW = new Date("2026-03-04T10:00:00Z"); // a Wednesday
const ctx = (extra: Partial<EvalContext> = {}): EvalContext => ({ now: NOW, ...extra });
const CLIENT = "+380670000006";
const MASTER = "+380670000004";

const actors = {
    client: { phone: CLIENT, name: "Клієнт", role: "client", scopes: ["my-orders"] },
    otherClient: { phone: "+380670000007", name: "Інший клієнт", role: "client", scopes: ["my-orders"] },
    token: { phone: "", name: "Клієнт (посилання)", role: "client", scopes: ["my-orders"], via: "token" },
    manager: { phone: "+380670000002", name: "Ольга", role: "manager", scopes: ["front-jobs"] },
    directorOps: { phone: "+380670000013", name: "Операційний директор", role: "director", scopes: ["director-ops"] },
    master: { phone: MASTER, name: "Петро", role: "master", scopes: ["workshop-queue"] },
    otherMaster: { phone: "+380670000005", name: "Андрій", role: "master", scopes: ["workshop-queue"] },
    admin: { phone: "+380670000001", name: "Адмін", role: "admin", scopes: ["my-orders", "front-jobs", "workshop-queue", "director-review", "resources", "books", "users", "audit-log"] },
    books: { phone: "+380670000010", name: "Бухгалтер", role: "accountant", scopes: ["books"] },
    director: { phone: "+380670000012", name: "Директор", role: "reviewer", scopes: ["front-jobs", "director-review"] },
    nobody: { phone: "+380670000011", name: "Ніхто", role: "none", scopes: [] },
} satisfies Record<string, RepairActor>;
type Who = keyof typeof actors;

const lines = [{ kind: "labour" as const, label: "Заміна насоса", quantity: 1, unitKop: 45000 }];
const writeup = { lines: [{ kind: "work" as const, title: "Заміна насоса", qty: 1, unitPriceKop: 45000 }], workNote: "Замінено насос" };
const validUntil = new Date(NOW.getTime() + 3 * 86_400_000);

function job(status: RepairStatus, extra: Partial<JobState> = {}): JobState {
    const needsMaster: RepairStatus[] = ["diagnosing", "quoted", "approved", "in_repair", "waiting_parts", "qa", "ready", "paid", "closed"];
    const hasQuote: RepairStatus[] = ["quoted", "approved", "in_repair", "waiting_parts", "qa", "ready", "paid", "closed"];
    return {
        status,
        urgency: "normal",
        assignedMaster: needsMaster.includes(status) ? MASTER : null,
        clientPhone: CLIENT,
        cancelled: false,
        hasDiagnosis: status === "diagnosing",
        quote: hasQuote.includes(status) ? { version: 1, validUntil } : null,
        ...extra,
    };
}

/** A valid payload for each action, so a failure can only come from the rules, not from input shape. */
const payloads: Record<ActionName, (who: Who) => ActionInput> = {
    register: () => ({ action: "register", device: { brand: "Saeco", model: "Xelsis", serial: "" } }),
    claim: () => ({ action: "claim" }),
    start_work: () => ({ action: "start_work" }),
    assign: () => ({ action: "assign", masterPhone: MASTER }),
    start_bench: () => ({ action: "start_bench" }),
    submit_findings: () => ({ action: "submit_findings", diagnosis: "Насос не качає воду" }),
    issue_quote: () => ({ action: "issue_quote", lines, discountPercent: 0 }),
    approve_quote: (who) => ({ action: "approve_quote", version: 1, ...(["manager", "director", "admin"].includes(who) ? { channel: "phone" as const } : {}) }),
    decline_quote: (who) => ({ action: "decline_quote", version: 1, ...(["manager", "director", "admin"].includes(who) ? { channel: "phone" as const } : {}) }),
    start_repair: () => ({ action: "start_repair" }),
    request_part: () => ({ action: "request_part", note: "Насос Ulka" }),
    parts_arrived: () => ({ action: "parts_arrived" }),
    submit_qa: () => ({ action: "submit_qa", labourMinutes: 40, workNote: "Замінено насос" }),
    qa_reject: () => ({ action: "qa_reject", reason: "Тече з'єднання" }),
    qa_accept: () => ({ action: "qa_accept" }),
    submit_writeup: () => ({ action: "submit_writeup", ...writeup }),
    revise_writeup: () => ({ action: "revise_writeup", ...writeup, jobVersion: 3 }),
    approve_writeup: () => ({ action: "approve_writeup", ...writeup, jobVersion: 3 }),
    reject_writeup: () => ({ action: "reject_writeup", reason: "Уточніть роботи", jobVersion: 3 }),
    mark_paid: () => ({ action: "mark_paid" }),
    close: () => ({ action: "close" }),
    cancel: () => ({ action: "cancel", reason: "Клієнт передумав" }),
    undo_cancel: () => ({ action: "undo_cancel" }),
};

/**
 * The permission design, written independently of RULES: for each action, which actors may perform it and
 * in which statuses. This table is the regression pin — change a rule and this test must be updated on purpose.
 */
const EXPECTED: Record<ActionName, { who: Who[]; from: RepairStatus[] }> = {
    register: { who: ["manager", "director", "admin"], from: ["pool"] },
    claim: { who: ["master", "otherMaster", "admin"], from: ["received"] },
    start_work: { who: ["master", "admin"], from: ["diagnosing"] },
    assign: { who: ["manager", "director", "admin"], from: ["received", "diagnosing"] },
    start_bench: { who: ["master"], from: ["diagnosing"] },
    submit_findings: { who: ["master", "admin"], from: ["diagnosing"] },
    issue_quote: { who: ["manager", "director", "admin"], from: ["diagnosing", "quoted"] },
    approve_quote: { who: ["client", "token", "manager", "director", "admin"], from: ["quoted"] },
    decline_quote: { who: ["client", "token", "manager", "director", "admin"], from: ["quoted"] },
    start_repair: { who: ["master", "admin"], from: ["approved"] },
    request_part: { who: ["master", "admin"], from: ["in_repair"] },
    parts_arrived: { who: ["manager", "director", "admin"], from: ["waiting_parts"] },
    submit_qa: { who: ["master", "admin"], from: ["in_repair"] },
    qa_reject: { who: ["director", "admin"], from: ["qa"] },
    qa_accept: { who: ["director", "admin"], from: ["qa"] },
    submit_writeup: { who: ["master", "admin"], from: ["diagnosing", "in_repair"] },
    revise_writeup: { who: ["director", "admin"], from: ["qa"] },
    approve_writeup: { who: ["director", "admin"], from: ["qa"] },
    reject_writeup: { who: ["director", "admin"], from: ["qa"] },
    mark_paid: { who: [], from: [] },
    close: { who: [], from: [] },
    cancel: { who: ["manager", "director", "admin"], from: ["pool", "received", "diagnosing", "quoted", "approved", "in_repair", "waiting_parts", "qa", "ready"] },
    undo_cancel: { who: [], from: [] }, // covered separately: needs a cancelled job
};

describe("permission matrix: every actor × every action × every status", () => {
    it("covers exactly the actions implemented by the state machine", () => {
        expect([...ACTION_NAMES].sort()).toEqual(Object.keys(EXPECTED).sort());
    });
    for (const action of (Object.keys(EXPECTED) as ActionName[]).filter((a) => a !== "undo_cancel")) {
        for (const status of REPAIR_STATUSES) {
            for (const who of Object.keys(actors) as Who[]) {
                const shouldPass = EXPECTED[action].who.includes(who) && EXPECTED[action].from.includes(status);
                it(`${who} ${shouldPass ? "CAN" : "cannot"} ${action} on ${status}`, () => {
                    const reviewed = action === "revise_writeup" || action === "approve_writeup" || action === "reject_writeup";
                    const state = job(status, reviewed ? { version: 3, repairWriteup: { from: "diagnosing" } } : action === "start_bench" ? { hasDiagnosis: false } : {});
                    if (action === "start_bench") expect(availableActions(state, actors[who]).includes(action)).toBe(shouldPass);
                    const result = evaluateAction(state, payloads[action](who), actors[who], ctx({ master: { phone: MASTER, name: "Петро" } }));
                    expect(result.ok, result.ok ? "" : `${result.code}: ${result.message}`).toBe(shouldPass);
                });
            }
        }
    }
});

describe("start_bench", () => {
    const input = { action: "start_bench" } as const;
    const awaiting = job("diagnosing", { hasDiagnosis: false });

    it("accepts an action with no client-supplied timestamp or assignee", () => {
        expect(actionSchema.parse(input)).toEqual(input);
        expect(actionSchema.parse({ ...input, benchStartedAt: NOW, assignedMaster: MASTER })).toEqual(input);
    });

    it("records only the first diagnostic milestone and an internal event", () => {
        expect(evaluateAction(awaiting, input, actors.master, ctx())).toEqual({
            ok: true,
            plan: { to: "diagnosing", set: { benchStartedAt: NOW }, unset: [], event: {
                kind: "start_bench", text: expect.any(String), publicLabel: null, data: {},
            } },
        });
    });

    it.each([
        [awaiting, actors.admin, false, 403, "not_assigned"],
        [{ ...awaiting, assignedMaster: null }, actors.admin, false, 403, "not_assigned"],
        [{ ...awaiting, assignedMaster: actors.admin.phone }, actors.admin, true, null, null],
        [awaiting, { ...actors.master, via: "token" }, false, 403, "forbidden"],
        [awaiting, { ...actors.master, scopes: [] }, false, 403, "forbidden"],
        [{ ...awaiting, hasDiagnosis: true }, actors.master, false, 409, "findings_already_recorded"],
        [{ ...awaiting, benchStartedAt: NOW }, actors.master, false, 409, "bench_already_started"],
        [{ ...awaiting, cancelled: true }, actors.master, false, 409, "cancelled"],
    ] satisfies [JobState, RepairActor, boolean, number | null, string | null][])("keeps eligibility and evaluation aligned (%#)", (state, actor, ok, status, code) => {
        expect(availableActions(state, actor).includes(input.action)).toBe(ok);
        const result = evaluateAction(state, input, actor, ctx());
        expect(result).toMatchObject(ok ? { ok } : { ok, status, code });
    });
});

describe("a cancelled job is frozen", () => {
    for (const status of REPAIR_STATUSES) {
        it(`blocks every action except undo on ${status}`, () => {
            for (const action of ACTION_NAMES.filter((a) => a !== "undo_cancel")) {
                for (const who of ["manager", "master", "admin", "client", "books"] as Who[]) {
                    const r = evaluateAction(job(status, { cancelled: true }), payloads[action](who), actors[who], ctx({ master: { phone: MASTER, name: "Петро" } }));
                    expect(r.ok).toBe(false);
                    if (!r.ok) expect(r.code).toBe("cancelled");
                }
            }
        });
    }

    it("only the administrator can undo, and only when cancelled", () => {
        const cancelled = job("in_repair", { cancelled: true });
        expect(evaluateAction(cancelled, { action: "undo_cancel" }, actors.admin, ctx()).ok).toBe(true);
        for (const who of ["manager", "master", "client", "token", "books", "nobody"] as Who[]) {
            expect(evaluateAction(cancelled, { action: "undo_cancel" }, actors[who], ctx()).ok, who).toBe(false);
        }
        const live = evaluateAction(job("in_repair"), { action: "undo_cancel" }, actors.admin, ctx());
        expect(live.ok).toBe(false);
        if (!live.ok) expect(live.code).toBe("not_cancelled");
    });

    it("undo restores the same status and clears the cancellation", () => {
        const r = evaluateAction(job("qa", { cancelled: true }), { action: "undo_cancel" }, actors.admin, ctx());
        expect(r.ok && r.plan.to).toBe("qa");
        expect(r.ok && r.plan.unset).toEqual(["cancellation"]);
    });

    it("cancel and decline keep the status where it was (annulment is a flag, not a status)", () => {
        const c = evaluateAction(job("in_repair"), { action: "cancel", reason: "Причина" }, actors.manager, ctx());
        expect(c.ok && c.plan.to).toBe("in_repair");
        const d = evaluateAction(job("quoted"), { action: "decline_quote", version: 1 }, actors.client, ctx());
        expect(d.ok && d.plan.to).toBe("quoted");
        expect(d.ok && (d.plan.set.cancellation as { kind: string }).kind).toBe("declined");
    });
});

describe("ownership", () => {
    it("a master may act only on their own job; the admin may act on any", () => {
        for (const action of ["submit_findings", "start_repair", "request_part", "submit_qa"] as const) {
            const status = ({ submit_findings: "diagnosing", start_repair: "approved", request_part: "in_repair", submit_qa: "in_repair" } as const)[action];
            const other = evaluateAction(job(status), payloads[action]("otherMaster"), actors.otherMaster, ctx());
            expect(other.ok).toBe(false);
            if (!other.ok) expect(other.code).toBe("not_assigned");
            expect(evaluateAction(job(status), payloads[action]("admin"), actors.admin, ctx()).ok).toBe(true);
        }
    });

    it("a client may decide only on their own job (by phone), the link holder via the token", () => {
        const j = job("quoted");
        expect(isClientOf(j, actors.client)).toBe(true);
        expect(isClientOf(j, actors.otherClient)).toBe(false);
        expect(isClientOf(j, actors.token)).toBe(true);
        const r = evaluateAction(j, { action: "approve_quote", version: 1 }, actors.otherClient, ctx());
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.code).toBe("forbidden");
    });

    it("a client cannot use a forged channel to pass as staff", () => {
        const r = evaluateAction(job("quoted"), { action: "approve_quote", version: 1, channel: "in_person" }, actors.client, ctx());
        expect(r.ok && (r.plan.set["quote.approvalChannel"] as string)).toBe("portal"); // channel is derived, never trusted
        const t = evaluateAction(job("quoted"), { action: "approve_quote", version: 1, channel: "phone" }, actors.token, ctx());
        expect(t.ok && (t.plan.set["quote.approvalChannel"] as string)).toBe("track_link");
    });
});

describe("claim", () => {
    it("fails when someone already holds the job, even in 'received'", () => {
        const r = evaluateAction(job("received", { assignedMaster: MASTER }), { action: "claim" }, actors.otherMaster, ctx());
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.code).toBe("already_assigned");
    });
    it("records who claimed it and moves to diagnosing", () => {
        const r = evaluateAction(job("received"), { action: "claim" }, actors.master, ctx());
        expect(r.ok && r.plan.to).toBe("diagnosing");
        expect(r.ok && r.plan.set).toMatchObject({ assignedMaster: MASTER, assignedMasterName: "Петро" });
    });
});

describe("assign", () => {
    it("requires a verified workshop user (the service supplies it)", () => {
        const none = evaluateAction(job("received"), { action: "assign", masterPhone: MASTER }, actors.manager, ctx({ master: null }));
        expect(none.ok).toBe(false);
        if (!none.ok) expect(none.code).toBe("invalid_master");
        const national = evaluateAction(job("received"), { action: "assign", masterPhone: "0670000004" }, actors.manager, ctx({ master: { phone: MASTER, name: "Петро" } }));
        expect(national.ok && national.plan.set.assignedMaster).toBe(MASTER); // the verified, normalized phone is what gets stored
    });
    it("from 'received' it starts diagnosing publicly; reassigning during diagnosis is internal", () => {
        const first = evaluateAction(job("received"), { action: "assign", masterPhone: MASTER }, actors.manager, ctx({ master: { phone: MASTER, name: "Петро" } }));
        expect(first.ok && first.plan.event.publicLabel).toBeTruthy();
        const again = evaluateAction(job("diagnosing"), { action: "assign", masterPhone: MASTER }, actors.manager, ctx({ master: { phone: MASTER, name: "Петро" } }));
        expect(again.ok && again.plan.to).toBe("diagnosing");
        expect(again.ok && again.plan.event.publicLabel).toBeNull();
    });
});

describe("quote", () => {
    it("computes totals server-side from the lines and starts at version 1", () => {
        const r = evaluateAction(job("diagnosing"), { action: "issue_quote", lines: [{ kind: "labour", label: "A", quantity: 2, unitKop: 10000 }, { kind: "part", label: "B", quantity: 1, unitKop: 5050 }], discountPercent: 0 }, actors.manager, ctx());
        expect(r.ok).toBe(true);
        if (r.ok) {
            const q = r.plan.set.quote as Record<string, unknown>;
            expect(q).toMatchObject({ version: 1, subtotalKop: 25050, discountPercent: 0, discountKop: 0, totalKop: 25050, issuedBy: actors.manager.phone });
            expect((q.validUntil as Date).getTime()).toBe(NOW.getTime() + 7 * 86_400_000);
        }
    });

    it("revising a quote bumps the version and stays quoted", () => {
        const r = evaluateAction(job("quoted"), { action: "issue_quote", lines, discountPercent: 0 }, actors.manager, ctx());
        expect(r.ok && r.plan.to).toBe("quoted");
        expect(r.ok && (r.plan.set.quote as { version: number }).version).toBe(2);
    });

    it("approving a superseded quote version is refused (the client must see the new price)", () => {
        const r = evaluateAction(job("quoted", { quote: { version: 2, validUntil } }), { action: "approve_quote", version: 1 }, actors.client, ctx());
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.code).toBe("stale_quote");
        const d = evaluateAction(job("quoted", { quote: { version: 2, validUntil } }), { action: "decline_quote", version: 1 }, actors.client, ctx());
        expect(d.ok).toBe(false);
    });

    it("an expired quote cannot be approved, but can still be declined", () => {
        const expired = job("quoted", { quote: { version: 1, validUntil: new Date(NOW.getTime() - 1) } });
        const a = evaluateAction(expired, { action: "approve_quote", version: 1 }, actors.client, ctx());
        expect(a.ok).toBe(false);
        if (!a.ok) expect(a.code).toBe("quote_expired");
        expect(evaluateAction(expired, { action: "decline_quote", version: 1 }, actors.client, ctx()).ok).toBe(true);
    });

    it("staff recording a client's decision must say how it was received (phone / in person)", () => {
        const none = evaluateAction(job("quoted"), { action: "approve_quote", version: 1 }, actors.manager, ctx());
        expect(none.ok).toBe(false);
        if (!none.ok) expect(none.code).toBe("channel_required");
        const portal = evaluateAction(job("quoted"), { action: "approve_quote", version: 1, channel: "portal" }, actors.manager, ctx());
        expect(portal.ok).toBe(false); // staff cannot pretend the client used the portal
        const ok = evaluateAction(job("quoted"), { action: "approve_quote", version: 1, channel: "in_person" }, actors.manager, ctx());
        expect(ok.ok && ok.plan.set["quote.approvalChannel"]).toBe("in_person");
    });

    it("an approved job gets approval metadata and the public timeline label", () => {
        const r = evaluateAction(job("quoted"), { action: "approve_quote", version: 1 }, actors.client, ctx());
        expect(r.ok && r.plan.set).toMatchObject({ "quote.approvedVersion": 1, "quote.approvedBy": CLIENT });
        expect(r.ok && r.plan.event.publicLabel).toBe("Кошторис погоджено");
    });
});

describe("urgent SLA", () => {
    it("register sets an SLA of one working day for urgent jobs and clears it otherwise", () => {
        const urgent = evaluateAction(job("pool", { urgency: "urgent" }), { action: "register", device: { brand: "Saeco", model: "", serial: "" } }, actors.manager, ctx());
        expect(urgent.ok && (urgent.plan.set.slaDueAt as Date).toISOString()).toBe("2026-03-05T10:00:00.000Z");
        const normal = evaluateAction(job("pool"), { action: "register", device: { brand: "Saeco", model: "", serial: "" } }, actors.manager, ctx());
        expect(normal.ok && "slaDueAt" in normal.plan.set).toBe(false);
        expect(normal.ok && normal.plan.unset).toContain("slaDueAt");
    });
    it("a request made urgent at intake gets the SLA even if it was submitted as normal", () => {
        const r = evaluateAction(job("pool"), { action: "register", device: { brand: "Saeco", model: "", serial: "" }, urgency: "urgent" }, actors.manager, ctx());
        expect(r.ok && r.plan.set.slaDueAt).toBeInstanceOf(Date);
    });
});

describe("internal vs public events", () => {
    it("diagnosis findings and notes never produce a public label", () => {
        const r = evaluateAction(job("diagnosing"), { action: "submit_findings", diagnosis: "внутрішня нотатка" }, actors.master, ctx());
        expect(r.ok && r.plan.event.publicLabel).toBeNull();
    });
    it("free text typed by staff never appears in a public label", () => {
        const probes: Array<[JobState, ActionInput, Who]> = [
            [job("in_repair"), { action: "request_part", note: "СЕКРЕТНА-НОТАТКА" }, "master"],
            [job("qa"), { action: "qa_reject", reason: "СЕКРЕТНА-НОТАТКА" }, "admin"],
            [job("in_repair"), { action: "cancel", reason: "СЕКРЕТНА-НОТАТКА" }, "manager"],
            [job("qa", { version: 3, repairWriteup: { from: "diagnosing" } }), { action: "reject_writeup", reason: "СЕКРЕТНА-НОТАТКА", jobVersion: 3 }, "director"],
        ];
        for (const [j, input, who] of probes) {
            const r = evaluateAction(j, input, actors[who], ctx());
            expect(r.ok).toBe(true);
            if (r.ok) {
                expect(r.plan.event.publicLabel ?? "").not.toContain("СЕКРЕТНА");
                expect(r.plan.event.text).toContain("СЕКРЕТНА");
            }
        }
    });
});

describe("availableActions (drives the UI buttons)", () => {
    const set = (j: JobState, who: Who) => availableActions(j, actors[who]).sort();
    it("matches what evaluateAction would allow, by access (payload-independent)", () => {
        expect(set(job("pool"), "manager")).toEqual(["cancel", "register"]);
        expect(set(job("received"), "master")).toEqual(["claim"]);
        expect(set(job("received", { assignedMaster: MASTER }), "otherMaster")).toEqual([]);
        expect(set(job("diagnosing", { hasDiagnosis: false }), "master")).toEqual(["start_bench", "start_work", "submit_findings", "submit_writeup"]);
        expect(set(job("diagnosing", { hasDiagnosis: false, repairStartedAt: NOW }), "master")).toEqual(["start_bench", "submit_findings", "submit_writeup"]);
        expect(set(job("diagnosing", { hasDiagnosis: false, benchStartedAt: NOW }), "master")).toEqual(["start_work", "submit_findings", "submit_writeup"]);
        expect(set(job("quoted"), "client")).toEqual(["approve_quote", "decline_quote"]);
        expect(set(job("quoted"), "otherClient")).toEqual([]);
        expect(set(job("ready"), "client")).toEqual([]);
        expect(set(job("closed"), "manager")).toEqual([]);
    });
    it("offers nothing to an actor without scopes", () => {
        for (const status of REPAIR_STATUSES) expect(availableActions(job(status), actors.nobody)).toEqual([]);
    });
    it("offers only undo on a cancelled job, and only to the admin", () => {
        expect(set(job("qa", { cancelled: true }), "admin")).toEqual(["undo_cancel"]);
        expect(set(job("qa", { cancelled: true }), "manager")).toEqual([]);
    });
    it("hides approve/decline until a quote exists", () => {
        expect(set(job("quoted", { quote: null }), "client")).toEqual([]);
    });
});
