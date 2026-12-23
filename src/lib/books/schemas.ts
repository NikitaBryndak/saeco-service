import { z } from "zod";
import { BOOKS_ACCOUNTS, BOOKS_QUEUES, CONTACT_OUTCOMES, EXPENSE_CATEGORIES } from "@/lib/books/types";
import { parseKyivMinute } from "@/lib/books/dates";

const amount = z.number().int().positive();
const version = z.number().int().nonnegative();
const shortText = z.string().trim().min(1).max(120);
const note = z.string().trim().max(500).optional();

export const jobCommand = z.discriminatedUnion("action", [
    z.object({ action: z.literal("contact"), version, outcome: z.enum(CONTACT_OUTCOMES), note, appointment: z.string().refine((value) => parseKyivMinute(value) !== null, "Вкажіть дійсний час за Києвом.").optional() }),
    z.object({ action: z.literal("cash"), version, amountKop: amount, reference: shortText.optional() }),
    z.object({ action: z.literal("bank"), version, reference: shortText.optional() }),
    z.object({ action: z.literal("confirm_bank"), version, amountKop: amount, statementReference: shortText.optional() }),
    z.object({ action: z.literal("reject_bank"), version, reason: shortText }),
    z.object({ action: z.literal("no_charge"), version }),
    z.object({ action: z.literal("handover"), version, recipient: shortText, physicallyHandedOver: z.literal(true), note }),
]);
export type JobCommand = z.output<typeof jobCommand>;

export const expenseCommand = z.object({
    account: z.enum(BOOKS_ACCOUNTS),
    category: z.enum(EXPENSE_CATEGORIES),
    amountKop: amount,
    note: z.string().trim().min(1).max(500),
    reference: shortText.optional(),
});
export type ExpenseCommand = z.output<typeof expenseCommand>;
export const cashDeduction = expenseCommand.pick({ category: true, amountKop: true }).strict();
export const cashIncome = z.strictObject({ amountKop: amount, note: z.string().trim().min(1, "Вкажіть, за що прийнято готівку.").max(500) });

const page = z.coerce.number().int().min(1).max(100_000).default(1);
export const queueQuery = z.object({ tab: z.enum([...BOOKS_QUEUES, "active", "transfers"]).default("contact"), q: z.string().trim().max(80).default(""), page });
export const reportQuery = z.object({ from: z.string().optional(), to: z.string().optional(), account: z.enum(BOOKS_ACCOUNTS).optional(), kind: z.literal("expense").optional(), page });
