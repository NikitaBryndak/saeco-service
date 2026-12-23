import { z } from "zod";
import { MAX_NAME_LENGTH, MAX_PASSWORD_LENGTH, MIN_NAME_LENGTH, MIN_PASSWORD_LENGTH, OTP_LENGTH, OTP_PURPOSES } from "@/config/constants";

export const phoneField = z.string({ error: "Номер телефону обов'язковий" }).min(1, "Номер телефону обов'язковий").max(30, "Невірний формат номера телефону");

export const passwordField = z
    .string({ error: "Пароль обов'язковий" })
    .min(MIN_PASSWORD_LENGTH, `Пароль має містити щонайменше ${MIN_PASSWORD_LENGTH} символів`)
    .max(MAX_PASSWORD_LENGTH, `Пароль має містити не більше ${MAX_PASSWORD_LENGTH} символів`);

export const nameField = z
    .string({ error: "Ім'я обов'язкове" })
    .trim()
    .min(MIN_NAME_LENGTH, "Ім'я занадто коротке")
    .max(MAX_NAME_LENGTH, "Ім'я занадто довге");

const namePartField = (label: string) =>
    z.string({ error: `${label} обов'язкове` })
        .trim()
        .min(MIN_NAME_LENGTH, `${label} занадто коротке`)
        .max(MAX_NAME_LENGTH / 2, `${label} занадто довге`)
        .transform((value) => value.replace(/\s+/g, " "));

/** Everything a client needs to be registered. `fullName` is what gets stored and printed. */
export const clientFields = { firstName: namePartField("Ім'я"), lastName: namePartField("Прізвище"), phoneNumber: phoneField };
export const clientSchema = z.object(clientFields);
export const fullName = (client: { firstName: string; lastName: string }) => `${client.firstName} ${client.lastName}`;

export const purposeField = z.enum(OTP_PURPOSES, { error: "Некоректна мета коду" });

export const sendOtpSchema = z.object({ phoneNumber: phoneField, purpose: purposeField.optional() });
export const verifyOtpSchema = z.object({
    phoneNumber: phoneField,
    otp: z.string({ error: "Код підтвердження обов'язковий" }).min(1, "Код підтвердження обов'язковий").max(20),
    purpose: purposeField.optional(),
});
export const registerSchema = z.object({ phoneNumber: phoneField, password: passwordField, name: nameField.optional() });
export const resetPasswordSchema = z.object({ phoneNumber: phoneField, password: passwordField });
export const activateSchema = z.object({
    token: z.string({ error: "Посилання недійсне" }).regex(/^[0-9a-f]{32}$/, "Посилання недійсне"),
    password: passwordField,
});
export { OTP_LENGTH };
