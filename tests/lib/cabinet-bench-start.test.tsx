import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ActionForm } from "@/components/cabinet/Actions";
import JobDrawer from "@/components/cabinet/JobDrawer";
import type { BoardMode, Detail } from "@/components/cabinet/types";
import { useJobDetail } from "@/components/cabinet/job-detail";

vi.mock(import("@/components/cabinet/job-detail"), async (original) => ({ ...await original(), useJobDetail: vi.fn() }));

const AT = "2026-03-04T10:00:00.123Z";
const noop = () => {};

function drawer(extra: Partial<Detail> = {}, mode: BoardMode = "workshop", gate: { benchBlocked: boolean; error: string | null } = { benchBlocked: false, error: null }) {
    const data: Detail = {
        id: "job", number: "R-000001", status: "diagnosing", statusLabel: "Діагностика", urgency: "normal",
        device: { brand: "Saeco", model: "Xelsis" }, description: "Не заварює каву", quote: null,
        createdAt: AT, updatedAt: AT, benchStartedAt: null, timeline: [], actions: [], ...extra,
    };
    vi.mocked(useJobDetail).mockReturnValue({ detail: data, reload: noop, ...gate });
    return renderToStaticMarkup(<JobDrawer jobId={data.id} mode={mode} masters={[]} onClose={noop} onChanged={noop} />);
}

describe("cabinet diagnostic bench start", () => {
    it("offers the small diagnostic button only when the server lists it, distinct from repair", () => {
        const awaiting = drawer({ actions: ["start_bench", "submit_findings"] });
        expect(awaiting).toContain('class="btn s o" aria-expanded="false">Почати діагностику</button>');
        expect(awaiting).not.toContain("Почати ремонт");
        expect(drawer({ actions: ["submit_findings"] })).not.toContain("Почати діагностику");
        const approved = drawer({ status: "approved", actions: ["start_repair"] });
        expect(approved).toContain(">Почати ремонт</button>");
        expect(approved).not.toContain("Почати діагностику");
    });

    it("keeps the first diagnostic start separate from the work session and repair write-up", () => {
        const html = drawer({ actions: ["start_bench", "start_work", "submit_writeup"] });
        expect(html).toContain(">Почати діагностику</button>");
        expect(html).toContain(">Почати роботу</button>");
        expect(html).toContain(">Подати звіт про ремонт</button>");
    });

    it("asks staff to confirm a start now, not the assignment", () => {
        const html = renderToStaticMarkup(<ActionForm name="start_bench" onClose={noop} ctx={{
            jobId: "job", quoteVersion: null, isStaff: true, masters: [],
            defaults: { brand: "Saeco", model: "Xelsis", serial: "", urgency: "normal", faultCategory: "" }, onDone: noop,
        }} />);
        expect(html).toContain("Підтвердьте, що починаєте діагностику зараз.");
        expect(html).toContain("Призначення майстра не фіксує початок.");
        expect(html).toContain(">Підтвердити</button>");
        expect(html).toContain('tabindex="-1"'); // focus the confirmation, not the affirmative button
    });

    it.each([null, "Запит не завершився"])("keeps unrelated front-scope actions available while bench detail is stale (%s)", (error) => {
        const html = drawer({ actions: ["start_bench", "assign"] }, "front", { benchBlocked: true, error });
        expect(html).not.toContain("Почати діагностику");
        expect(html).toContain(">Призначити майстра</button>");
        expect(html).toContain(error ? ">Оновити заявку</button>" : 'role="status"');
    });

    it("shows a job-level first start or an honest unknown, separately from current assignment", () => {
        const unknown = drawer({ assignedMasterName: "Новий майстер" });
        expect(unknown).toContain("<dt>Початок діагностики</dt><dd>Не зафіксовано</dd>");
        expect(unknown).not.toContain("<time");
        const recorded = drawer({ assignedMasterName: "Новий майстер", benchStartedAt: AT });
        expect(recorded).toContain("<dt>Майстер</dt><dd>Новий майстер</dd>");
        expect(recorded).toContain(`<dt>Початок діагностики</dt><dd><time dateTime="${AT}">04.03.2026`);
        expect(drawer({ status: "received" })).not.toContain("Початок діагностики");
    });

    it("does not render the staff action or date in client mode", () => {
        const html = drawer({ benchStartedAt: AT, actions: ["start_bench"] }, "client");
        expect(html).not.toContain("Почати діагностику");
        expect(html).not.toContain("Початок діагностики");
        expect(html).not.toContain("<time");
    });
});
