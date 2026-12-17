import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import JobCard from "@/components/cabinet/JobCard";
import JobDrawer from "@/components/cabinet/JobDrawer";
import type { BoardMode, Detail, ListItem } from "@/components/cabinet/types";
import { useJobDetail } from "@/components/cabinet/job-detail";

vi.mock(import("@/components/cabinet/job-detail"), async (original) => ({ ...await original(), useJobDetail: vi.fn() }));

type IntakeFixture = { days: number; tone: "normal" | "amber" | "red" } | { days: null; tone: "unknown" } | null;
const receipt = "2026-03-27T21:55:00.000Z";
const base = {
    id: "test-job", number: "R-000001", status: "waiting_parts", statusLabel: "Очікує запчастину", urgency: "urgent",
    device: { brand: "Saeco", model: "Xelsis" }, createdAt: receipt, updatedAt: receipt,
} as const;
const noop = () => {};

function card(intakeAge: IntakeFixture, mode: BoardMode = "front") {
    const job: ListItem & { intakeAge: IntakeFixture } = {
        ...base, cancelled: false, clientName: "Клієнт", totalKop: null, overdue: true, followUp: false,
        next: { ball: "manager", label: "Очікуємо запчастину" }, idleHours: 1, slaDueAt: receipt,
        faultCategory: "", step: 3, intakeAge,
    };
    return renderToStaticMarkup(<JobCard job={job} mode={mode} selected={false} masters={[]} onOpen={noop} onChanged={noop} />);
}

function drawer(intakeAge: IntakeFixture, receivedAt: string | null, mode: BoardMode = "workshop") {
    const data: Detail & { intakeAge: IntakeFixture; receivedAt: string | null } = {
        ...base, description: "Не заварює каву", quote: null, actions: [], timeline: [], intakeAge, receivedAt,
    };
    vi.mocked(useJobDetail).mockReturnValue({ detail: data, reload: noop, benchBlocked: false, error: null });
    return renderToStaticMarkup(<JobDrawer jobId={data.id} mode={mode} isAdmin={false} masters={[]} onClose={noop} onChanged={noop} />);
}

describe("staff cabinet intake-age presentation", () => {
    it.each([
        [{ days: 1, tone: "normal" }, "ok", "У сервісі: 1 день · норма"],
        [{ days: 3, tone: "amber" }, "warn", "У сервісі: 3 дні · увага"],
        [{ days: 5, tone: "red" }, "bad", "У сервісі: 5 днів · тривалий строк"],
    ] satisfies Array<[IntakeFixture, string, string]>)("renders %j with text and color in both staff views", (age, css, label) => {
        expect(card(age)).toContain(`<span class="chip ${css}">${label}</span>`);
        const detail = drawer(age, receipt);
        expect(detail).toContain(`<span class="chip ${css}">${label}</span>`);
        expect(detail).toContain(`<time dateTime="${receipt}">27.03.2026`);
    });

    it("shows unknown age without inventing a receipt date", () => {
        const age = { days: null, tone: "unknown" } as const;
        expect(card(age)).toContain("Строк від приймання невідомий");
        const detail = drawer(age, null);
        expect(detail).toContain("Строк від приймання невідомий");
        expect(detail).not.toContain("<time");
    });

    it("keeps the overdue SLA and intake-age labels separate on a card", () => {
        const html = card({ days: 5, tone: "red" });
        expect(html).toContain(">Прострочено</span>");
        expect(html).toContain(">У сервісі: 5 днів · тривалий строк</span>");
    });

    it("does not render staff intake UI in client mode", () => {
        const age = { days: 5, tone: "red" } as const;
        expect(card(age, "client")).not.toContain("У сервісі:");
        const html = drawer(age, receipt, "client");
        expect(html).not.toContain("У сервісі:");
        expect(html).not.toContain("<time");
    });
});
