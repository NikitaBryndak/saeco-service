import { z } from "zod";
import { LIMITS, QUOTE_LINE_KINDS } from "@/config/repair";

export interface QuoteLine {
    kind: (typeof QUOTE_LINE_KINDS)[number];
    label: string;
    quantity: number;
    unitKop: number;
}

export const quoteLineSchema = z.object({
    kind: z.enum(QUOTE_LINE_KINDS, { error: "Некоректний тип позиції" }),
    label: z.string({ error: "Назва позиції обов'язкова" }).trim().min(1, "Назва позиції обов'язкова").max(LIMITS.lineLabel.max, "Назва позиції занадто довга"),
    quantity: z.number({ error: "Кількість має бути числом" }).int("Кількість має бути цілою").min(1, "Кількість має бути не менше 1").max(LIMITS.maxQuantity, "Кількість занадто велика"),
    unitKop: z.number({ error: "Ціна має бути числом" }).int("Ціна має бути в копійках (ціле число)").min(0, "Ціна не може бути від'ємною").max(LIMITS.maxUnitKop, "Ціна занадто велика"),
});

export const quoteLinesSchema = z.array(quoteLineSchema).min(1, "Додайте хоча б одну позицію").max(LIMITS.maxLines, "Занадто багато позицій");

export interface QuoteTotals {
    subtotalKop: number;
    discountKop: number;
    totalKop: number;
}

/** Totals are always computed server-side from the lines; a client-supplied total is never trusted. */
export function computeQuote(lines: readonly QuoteLine[]): QuoteTotals {
    const subtotalKop = lines.reduce((sum, l) => sum + l.quantity * l.unitKop, 0);
    return { subtotalKop, discountKop: 0, totalKop: subtotalKop };
}
