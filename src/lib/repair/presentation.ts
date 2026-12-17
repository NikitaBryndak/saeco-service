import type { RepairStatus } from "@/config/repair";

/** Colour family of a status badge (maps to .chip variants in cabinet.css). Status colours are for data only. */
export type ChipKind = "" | "ac" | "ok" | "warn" | "bad" | "info";

export const STATUS_CHIP: Record<RepairStatus, ChipKind> = {
    pool: "ac",
    received: "warn",
    diagnosing: "info",
    quoted: "warn",
    approved: "ok",
    in_repair: "info",
    waiting_parts: "warn",
    qa: "info",
    ready: "ok",
    paid: "ok",
    closed: "",
};

/** Kanban columns: every status belongs to exactly one stage (tested), so no card can disappear from the board. */
export const STAGES: ReadonlyArray<{ key: string; label: string; statuses: readonly RepairStatus[] }> = [
    { key: "new", label: "Нові", statuses: ["pool"] },
    { key: "queue", label: "Очікують майстра", statuses: ["received"] },
    { key: "diag", label: "Діагностика", statuses: ["diagnosing"] },
    { key: "quote", label: "Кошторис", statuses: ["quoted"] },
    { key: "work", label: "У ремонті", statuses: ["approved", "in_repair", "waiting_parts"] },
    { key: "finish", label: "Перевірка і видача", statuses: ["qa", "ready", "paid"] },
];
