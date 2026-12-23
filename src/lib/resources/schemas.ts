import { z } from "zod";
import { LIMITS } from "@/config/repair";
import { normalizePhone } from "@/lib/phone";
import { CATALOG_KINDS, MAX_STOCK, MOVEMENT_KINDS } from "@/lib/resources/types";

const text = (max: number, label: string) => z.string().trim().min(1, `${label}: заповніть поле.`).max(max, `${label}: не більше ${max} символів.`);
const code = text(40, "Код").transform((s) => s.toUpperCase());
const money = z.number({ error: "Укажіть суму." }).int("Використовуйте цілі копійки.").min(0, "Сума не може бути від’ємною.").max(LIMITS.maxUnitKop, "Сума завелика.");
const version = z.number().int().nonnegative();
const id = z.string().regex(/^[0-9a-f]{24}$/i, "Некоректний ідентифікатор.");

const catalogFields = z.strictObject({ name: text(LIMITS.lineLabel.max, "Назва"), code, price: money, minimumStock: z.number().int().min(0).max(MAX_STOCK).optional() });
export const catalogCreate = catalogFields.extend({ kind: z.enum(CATALOG_KINDS), code: code.optional() }).refine((item) => item.kind === "part" || item.minimumStock === undefined, "Мінімальний залишок доступний лише для запчастин.");
export const catalogPatch = catalogFields.partial().extend({ active: z.boolean().optional(), version })
    .refine(({ name, code, price, active, minimumStock }) => name !== undefined || code !== undefined || price !== undefined || active !== undefined || minimumStock !== undefined, "Укажіть, що потрібно змінити.");
export const movementInput = z.strictObject({
    kind: z.enum(MOVEMENT_KINDS), version,
    quantity: z.number().int().min(1, "Укажіть кількість від 1 шт.").max(MAX_STOCK, "Кількість завелика."),
    reference: text(160, "Підстава"), unitCostKop: money.optional(),
});

export const rentalCreate = z.strictObject({
    code, brand: text(60, "Бренд"), model: text(60, "Модель"), serial: text(60, "Серійний номер"),
    condition: text(500, "Стан"), equipment: text(500, "Комплектність"), needsInspection: z.boolean().default(false),
});
export const rentalPatch = rentalCreate.omit({ needsInspection: true }).partial().extend({ version, needsInspection: z.boolean().optional() })
    .refine((fields) => Object.keys(fields).some((key) => key !== "version"), "Укажіть, що потрібно змінити.");

export const checkoutInput = z.strictObject({
    version,
    clientPhone: z.string({ error: "Спочатку оберіть клієнта." }).transform((value) => normalizePhone(value)).pipe(z.string({ error: "Спочатку оберіть клієнта." })),
    repairNumber: text(40, "Номер ремонту").transform((s) => s.toUpperCase()).optional(),
    dueOn: z.iso.date({ error: "Укажіть дату повернення." }), depositKop: money,
    condition: text(500, "Стан при видачі"), equipment: text(500, "Комплект при видачі"),
    signedRef: text(120, "Посилання на підписаний договір або його номер"),
});
export const returnInput = z.strictObject({
    agreementId: id, version,
    returnCondition: text(500, "Стан при поверненні"), returnEquipment: text(500, "Комплект при поверненні"),
    needsInspection: z.boolean(),
});
