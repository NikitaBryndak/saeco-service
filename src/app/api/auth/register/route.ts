import type { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/user";
import { consumeVerifiedOtp } from "@/lib/otp";
import { normalizePhone } from "@/lib/phone";
import { requireRateLimit, getServerIp } from "@/lib/rate-limit";
import { jsonResponse, badRequest, parseBody } from "@/lib/api-validation";
import { registerSchema } from "@/lib/auth-schemas";
import { logAudit } from "@/lib/audit";
import { BCRYPT_SALT_ROUNDS } from "@/config/constants";

/**
 * Self-registration of a client. Requires a previously verified OTP for the phone (single use).
 * A manager-created pending account (no password) is claimed by the same flow: the OTP proves phone ownership.
 */
export async function POST(req: NextRequest) {
    try {
        const body = await parseBody(req, registerSchema);
        if (!body.ok) return body.response;
        const phone = normalizePhone(body.data.phoneNumber);
        if (!phone) return badRequest("Невірний формат номера телефону", "phoneNumber");

        const ip = getServerIp(req);
        const limited = await requireRateLimit("register", ip);
        if (!limited.ok) return limited.response;

        await connectToDatabase();
        const existing = await User.findOne({ phoneNumber: phone }, { password: 1, name: 1 }).lean();
        if (existing?.password) return jsonResponse({ message: "Не вдалося завершити реєстрацію. Спробуйте відновити пароль." }, 409);
        if (!existing && !body.data.name) return badRequest("Ім'я обов'язкове", "name");

        if (!(await consumeVerifiedOtp(phone, "register"))) {
            return jsonResponse({ message: "Спочатку підтвердіть номер телефону." }, 403);
        }

        const password = await bcrypt.hash(body.data.password, BCRYPT_SALT_ROUNDS);
        if (existing) {
            // Claim of a pending account: keep its name unless a new one was given; drop any outstanding activation link.
            const claimed = await User.findOneAndUpdate(
                { phoneNumber: phone, password: { $exists: false } },
                { $set: { password, ...(body.data.name ? { name: body.data.name } : {}) }, $unset: { activationTokenHash: "", activationExpiresAt: "" } },
            );
            if (!claimed) return jsonResponse({ message: "Не вдалося завершити реєстрацію. Спробуйте відновити пароль." }, 409);
        } else {
            try {
                await User.create({ name: body.data.name, phoneNumber: phone, password, role: "client" });
            } catch (error) {
                if (error && typeof error === "object" && "code" in error && error.code === 11000) {
                    return jsonResponse({ message: "Не вдалося завершити реєстрацію. Спробуйте відновити пароль." }, 409);
                }
                throw error;
            }
        }
        await logAudit({ action: "auth.register", entityType: "auth", userId: phone, userPhone: phone, ip });
        return jsonResponse({ message: "Акаунт створено. Тепер ви можете увійти." }, 201);
    } catch (error) {
        console.error("Register error:", error);
        return jsonResponse({ message: "Внутрішня помилка сервера" }, 500);
    }
}
