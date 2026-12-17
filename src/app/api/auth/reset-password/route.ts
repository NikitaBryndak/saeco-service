import type { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/user";
import { consumeVerifiedOtp } from "@/lib/otp";
import { normalizePhone } from "@/lib/phone";
import { requireRateLimit, getServerIp } from "@/lib/rate-limit";
import { jsonResponse, badRequest, parseBody } from "@/lib/api-validation";
import { resetPasswordSchema } from "@/lib/auth-schemas";
import { logAudit } from "@/lib/audit";
import { BCRYPT_SALT_ROUNDS } from "@/config/constants";

export async function POST(req: NextRequest) {
    try {
        const body = await parseBody(req, resetPasswordSchema);
        if (!body.ok) return body.response;
        const phone = normalizePhone(body.data.phoneNumber);
        if (!phone) return badRequest("Невірний формат номера телефону", "phoneNumber");

        const ip = getServerIp(req);
        const limited = await requireRateLimit("reset-password", ip);
        if (!limited.ok) return limited.response;

        await connectToDatabase();
        if (!(await consumeVerifiedOtp(phone, "forgot-password"))) {
            return jsonResponse({ message: "Спочатку підтвердіть номер телефону." }, 403);
        }
        const password = await bcrypt.hash(body.data.password, BCRYPT_SALT_ROUNDS);
        const user = await User.findOneAndUpdate({ phoneNumber: phone, password: { $exists: true }, active: { $ne: false } }, { $set: { password } });
        if (!user) return jsonResponse({ message: "Не вдалося змінити пароль." }, 400);
        await logAudit({ action: "auth.password_reset", entityType: "auth", userId: phone, userPhone: phone, ip });
        return jsonResponse({ message: "Пароль змінено. Тепер ви можете увійти." });
    } catch (error) {
        console.error("Reset password error:", error);
        return jsonResponse({ message: "Внутрішня помилка сервера" }, 500);
    }
}
