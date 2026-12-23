import { z } from "zod";
import { LIMITS } from "@/config/repair";
import { PAYMENT_ACCOUNTS } from "@/lib/books/types";

const name = z.string().trim().min(1, "Вкажіть назву орендаря.").max(120, "Назва: не більше 120 символів.");
const amount = z.number({ error: "Вкажіть суму." }).int("Використовуйте цілі копійки.").positive("Сума має бути більшою за нуль.").max(LIMITS.maxUnitKop, "Сума завелика.");
const amountsKop = z.array(amount).min(1, "Вкажіть щомісячну суму.").max(12, "Не більше 12 платежів на місяць.");
const month = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, "Вкажіть місяць.");

export const tenantCreate = z.strictObject({ name, amountsKop, startMonth: month });
export const tenantPatch = z.strictObject({ name: name.optional(), amountsKop: amountsKop.optional(), lastMonth: month.optional(), version: z.number().int().nonnegative() })
    .refine((input) => input.lastMonth === undefined || input.amountsKop === undefined, "Змініть суму або завершіть оренду окремо.");
export const tenantPayment = z.strictObject({ month, amountKop: amount, account: z.enum(PAYMENT_ACCOUNTS) });
