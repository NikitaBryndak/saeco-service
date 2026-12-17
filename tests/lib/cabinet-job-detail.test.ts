import { describe, expect, it } from "vitest";
import { initialJobDetail, jobDetail, needsBenchRefresh } from "@/components/cabinet/job-detail";
import type { Detail } from "@/components/cabinet/types";

const visible = (id: string, actions = ["start_bench", "assign"]) => ({
    ok: true, status: 200, data: { id, actions } as Detail,
});
const denied = (status: number, code?: string) => ({ ok: false, status, data: { ...visible("a").data, code } });
const setup = () => jobDetail(initialJobDetail("a"), { type: "loaded", request: 0, result: visible("a") });

describe("job drawer details after bench confirmation", () => {
    it.each([[200, undefined], [409, "conflict"], [404, undefined], [403, "not_assigned"]] as const)(
        "requires a fresh detail after action response %s %s", (status, code) => {
            expect(needsBenchRefresh({ ok: status === 200, status, data: { code } })).toBe(true);
        },
    );

    it("leaves ordinary errors in the confirmation rather than treating them as stale state", () => {
        expect(needsBenchRefresh(denied(500))).toBe(false);
        expect(needsBenchRefresh(denied(403, "forbidden"))).toBe(false);
    });

    it("keeps other controls available while ignoring stale responses and a fast failed refresh", () => {
        const before = jobDetail(setup(), { type: "reload" }); // another GET already in flight
        const blocked = jobDetail(before, { type: "reload", afterBench: true });
        expect(blocked).toMatchObject({ benchBlocked: true, detail: { actions: ["start_bench", "assign"] } });
        expect(jobDetail(blocked, { type: "loaded", request: before.request, result: visible("a") })).toBe(blocked);
        const failed = jobDetail(blocked, { type: "loaded", request: blocked.request, result: denied(0) });
        expect(failed).toMatchObject({ benchBlocked: true, error: expect.any(String), detail: { actions: ["start_bench", "assign"] } });
        const retry = jobDetail(failed, { type: "reload" });
        expect(retry.benchBlocked).toBe(true);
        const fresh = jobDetail(retry, { type: "loaded", request: retry.request, result: visible("a", ["assign"]) });
        expect(fresh).toMatchObject({ benchBlocked: false, error: null, detail: { actions: ["assign"] } });
    });

    it("drops inaccessible details and cannot use a response from a different job to unblock", () => {
        const blocked = jobDetail(setup(), { type: "reload", afterBench: true });
        const invisible = jobDetail(blocked, { type: "loaded", request: blocked.request, result: denied(404) });
        expect(invisible).toMatchObject({ benchBlocked: true, detail: null });
        const other = initialJobDetail("b");
        expect(jobDetail(other, { type: "loaded", request: other.request, result: visible("a") }).detail).toBeNull();
        expect(jobDetail(other, { type: "loaded", request: other.request, result: visible("b") })).toMatchObject({ benchBlocked: false, detail: { id: "b" } });
    });
});
