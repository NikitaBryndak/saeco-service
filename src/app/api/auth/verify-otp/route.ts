import type { NextRequest } from "next/server";
import { verifyOtp } from "@/lib/otp";
import { normalizePhone } from "@/lib/phone";
import { requireRateLimit, getServerIp } from "@/lib/rate-limit";
import { jsonResponse, badRequest, parseBody } from "@/lib/api-validation";
import { verifyOtpSchema } from "@/lib/auth-schemas";
import { OTP_LENGTH } from "@/config/constants";

export async function POST(req: NextRequest) {
    try {
        const body = await parseBody(req, verifyOtpSchema);
        if (!body.ok) return body.response;
        const phone = normalizePhone(body.data.phoneNumber);
        if (!phone) return badRequest("Невірний формат номера телефону", "phoneNumber");
        const code = body.data.otp.replace(/\D/g, "");
        if (code.length !== OTP_LENGTH) return badRequest(`Код підтвердження повинен містити ${OTP_LENGTH} цифр`, "otp");

        const limited = await requireRateLimit("verify-otp", getServerIp(req));
        if (!limited.ok) return limited.response;

        const result = await verifyOtp(phone, code, body.data.purpose ?? "register");
        switch (result.status) {
            case "verified":
                return jsonResponse({ verified: true, message: "Номер телефону підтверджено." });
            case "invalid":
                return jsonResponse({ message: result.remaining > 0 ? `Невірний код. Залишилось спроб: ${result.remaining}` : "Забагато невдалих спроб. Запросіть новий код." }, 400);
            case "expired":
                return jsonResponse({ message: "Код підтвердження закінчився. Запросіть новий код." }, 400);
            case "locked":
                return jsonResponse({ message: "Забагато невдалих спроб. Запросіть новий код." }, 400);
            default:
                return jsonResponse({ message: "Код підтвердження не знайдено. Запросіть новий код." }, 400);
        }
    } catch (error) {
        console.error("Verify OTP error:", error);
        return jsonResponse({ message: "Внутрішня помилка сервера" }, 500);
    }
}
