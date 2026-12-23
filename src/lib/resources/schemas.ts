import { z } from "zod";
import { LIMITS } from "@/config/repair";
import { normalizePhone } from "@/lib/phone";
import { CATALOG_KINDS, MAX_STOCK, SERVICE_TYPES, STOCK_PLACES } from "@/lib/resources/types";

const text = (max: number, label: string) => z.string().trim().min(1, `${label}: заповніть поле.`).max(max, `${label}: не більше ${max} символів.`);
const code = text(40, "Код").transform((s) => s.toUpperCase());
const money = z.number({ error: "Укажіть суму." }).int("Використовуйте цілі копійки.").min(0, "Сума не може бути від’ємною.").max(LIMITS.maxUnitKop, "Сума завелика.");
const version = z.number().int().nonnegative();
const id = z.string().regex(/^[0-9a-f]{24}$/i, "Некоректний ідентифікатор.");

const optionalText = z.string().trim().max(60, "Не більше 60 символів.").optional();
const catalogFields = z.strictObject({ name: text(LIMITS.lineLabel.max, "Назва"), code, price: money, minimumStock: z.number().int().min(0).max(MAX_STOCK).optional(), category: optionalText, brand: optionalText });
export const isServiceType = (category: string) => (SERVICE_TYPES as readonly string[]).includes(category);
export const catalogCreate = catalogFields.extend({ kind: z.enum(CATALOG_KINDS), code: code.optional() })
    .refine((item) => item.kind === "part" || item.minimumStock === undefined, "Мінімальний залишок доступний лише для запчастин.")
    .refine((item) => item.kind !== "work" || !item.category || isServiceType(item.category), "Оберіть тип послуги зі списку.")
    .refine((item) => item.kind !== "work" || !item.brand, "ТМ вказують лише для запчастин і товарів.");
export const catalogPatch = catalogFields.partial().extend({ active: z.boolean().optional(), version })
    .refine((fields) => Object.keys(fields).some((key) => key !== "version"), "Укажіть, що потрібно змінити.");

const pieces = z.number().int().max(MAX_STOCK, "Кількість завелика.");
const moved = pieces.min(1, "Укажіть кількість від 1 шт.");
const place = z.enum(STOCK_PLACES, { error: "Оберіть місце зберігання." });
const movement = { version, reference: text(160, "Підстава") };
export const movementInput = z.discriminatedUnion("kind", [
    z.strictObject({ ...movement, kind: z.enum(["receive", "issue", "return"]), quantity: moved, unitCostKop: money.optional() }),
    z.strictObject({ ...movement, kind: z.literal("writeoff"), quantity: moved, from: place }),
    z.strictObject({ ...movement, kind: z.literal("transfer"), quantity: moved, from: place, to: place })
        .refine((input) => input.from !== input.to, "Оберіть різні місця для переміщення."),
    z.strictObject({ ...movement, kind: z.literal("inventory"), quantity: pieces.min(0, "Кількість не може бути від’ємною."), from: place }),
]);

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
