import { z } from "zod";
import { ACCESSORIES, APPROVAL_CHANNELS, FAULT_CATEGORIES, LIMITS, URGENCIES } from "@/config/repair";
import { discountSchema, quoteLinesSchema } from "@/lib/repair/quote";
import { nameField, phoneField } from "@/lib/auth-schemas";

const text = (min: number, max: number, what: string) =>
    z.string({ error: `${what} обов'язкове` }).trim().min(min, `${what} занадто коротке`).max(max, `${what} занадто довге`);

const deviceField = z.string().trim().max(LIMITS.deviceField.max, "Занадто довге значення");

export const deviceSchema = z.object({
    brand: deviceField.optional().default(""),
    model: deviceField.optional().default(""),
    serial: deviceField.optional().default(""),
});

const faultField = z.enum(FAULT_CATEGORIES, { error: "Некоректна категорія несправності" });
const accessoriesField = z.array(z.enum(ACCESSORIES, { error: "Некоректна комплектація" })).max(ACCESSORIES.length).transform((a) => [...new Set(a)]);

/** At receipt the device must at least have a brand. */
const receivedDeviceSchema = deviceSchema.refine((d) => d.brand.length > 0, { message: "Вкажіть марку пристрою", path: ["brand"] });

/** Public request form. `website` is a honeypot: humans never see or fill it. */
export const publicRequestSchema = z.object({
    name: nameField,
    phoneNumber: phoneField,
    description: text(LIMITS.description.min, LIMITS.description.max, "Опис несправності"),
    device: deviceSchema.optional(),
    urgency: z.enum(URGENCIES).optional(),
    faultCategory: faultField.optional(),
    website: z.string().max(200).optional(),
});

export const noteSchema = z.object({ text: text(LIMITS.note.min, LIMITS.note.max, "Нотатка") });

/** Manager registers a walk-in or phone customer; the job starts as "received". */
export const walkInSchema = z.object({
    name: nameField,
    phoneNumber: phoneField,
    description: text(LIMITS.description.min, LIMITS.description.max, "Опис несправності"),
    device: receivedDeviceSchema,
    urgency: z.enum(URGENCIES).optional(),
    faultCategory: faultField.optional(),
    accessories: accessoriesField.optional(),
    source: z.enum(["walk_in", "phone"]).optional(),
    sendActivationLink: z.boolean().optional(),
    idempotencyKey: z.uuid().toLowerCase().optional(),
});

const version = z.number({ error: "Вкажіть версію кошторису" }).int().min(1);

export const actionSchema = z.discriminatedUnion("action", [
    z.object({
        action: z.literal("register"),
        device: receivedDeviceSchema,
        urgency: z.enum(URGENCIES).optional(),
        faultCategory: faultField.optional(),
        accessories: accessoriesField.optional(),
        note: text(0, LIMITS.note.max, "Нотатка").optional(),
    }),
    z.object({ action: z.literal("claim") }),
    z.object({ action: z.literal("assign"), masterPhone: phoneField }),
    z.object({ action: z.literal("start_bench") }),
    z.object({ action: z.literal("submit_findings"), diagnosis: text(LIMITS.note.min, LIMITS.note.max, "Діагноз"), proposedLines: quoteLinesSchema.optional() }),
    z.object({
        action: z.literal("issue_quote"),
        lines: quoteLinesSchema,
        discountPercent: discountSchema.optional().default(0),
        clientNote: text(0, LIMITS.clientNote.max, "Коментар").optional(),
        validDays: z.number().int().min(1).max(60).optional(),
    }),
    z.object({ action: z.literal("approve_quote"), version, channel: z.enum(APPROVAL_CHANNELS).optional() }),
    z.object({ action: z.literal("decline_quote"), version, reason: text(0, LIMITS.reason.max, "Причина").optional(), channel: z.enum(APPROVAL_CHANNELS).optional() }),
    z.object({ action: z.literal("start_repair") }),
    z.object({ action: z.literal("request_part"), note: text(LIMITS.reason.min, LIMITS.reason.max, "Опис запчастини") }),
    z.object({ action: z.literal("parts_arrived"), note: text(0, LIMITS.reason.max, "Нотатка").optional() }),
    z.object({
        action: z.literal("submit_qa"),
        labourMinutes: z.number({ error: "Вкажіть витрачений час" }).int("Час — ціле число хвилин").min(1, "Час має бути не менше 1 хв").max(LIMITS.maxLabourMinutes, "Занадто великий час"),
        workNote: text(LIMITS.note.min, LIMITS.note.max, "Опис виконаних робіт"),
    }),
    z.object({ action: z.literal("qa_reject"), reason: text(LIMITS.reason.min, LIMITS.reason.max, "Причина") }),
    z.object({ action: z.literal("qa_accept") }),
    z.object({ action: z.literal("mark_paid") }),
    z.object({ action: z.literal("close"), handoverNote: text(0, LIMITS.note.max, "Нотатка").optional() }),
    z.object({ action: z.literal("cancel"), reason: text(LIMITS.reason.min, LIMITS.reason.max, "Причина") }),
    z.object({ action: z.literal("undo_cancel") }),
]);

export type ActionInput = z.output<typeof actionSchema>;
export type ActionName = ActionInput["action"];
export type PublicRequestInput = z.output<typeof publicRequestSchema>;
export type WalkInInput = z.output<typeof walkInSchema>;
