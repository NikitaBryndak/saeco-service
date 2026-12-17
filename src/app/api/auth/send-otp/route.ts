import type { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/user";
import { issueOtp } from "@/lib/otp";
import { sendSMS } from "@/lib/sms";
import { normalizePhone } from "@/lib/phone";
import { requireRateLimit, getServerIp } from "@/lib/rate-limit";
import { jsonResponse, badRequest, parseBody } from "@/lib/api-validation";
import { sendOtpSchema } from "@/lib/auth-schemas";
import { otpSms, passwordRecoverySms } from "@/config/message-templates";

const GENERIC = { message: "Якщо номер можна підтвердити, код надіслано на ваш телефон." };

export async function POST(req: NextRequest) {
    try {
        const body = await parseBody(req, sendOtpSchema);
        if (!body.ok) return body.response;
        const phone = normalizePhone(body.data.phoneNumber);
        if (!phone) return badRequest("Невірний формат номера телефону", "phoneNumber");
        const purpose = body.data.purpose ?? "register";

        // Limits run AFTER validation (malformed requests do not burn budget): per IP and per phone (SMS-bombing a victim).
        const byIp = await requireRateLimit("send-otp", getServerIp(req));
        if (!byIp.ok) return byIp.response;
        const byPhone = await requireRateLimit("send-otp-phone", phone);
        if (!byPhone.ok) return byPhone.response;

        await connectToDatabase();
        const existing = await User.findOne({ phoneNumber: phone }, { password: 1, active: 1 }).lean();
        // Same answer whether or not the phone is known (no account-existence oracle): the SMS is simply not sent.
        const eligible = purpose === "register" ? !existing || !existing.password : !!existing?.password && existing.active !== false;
        if (!eligible) return jsonResponse(GENERIC);

        const code = await issueOtp(phone, purpose);
        try {
            await sendSMS(phone, purpose === "forgot-password" ? passwordRecoverySms(code) : otpSms(code));
        } catch (error) {
            console.error("OTP SMS failed:", error);
            return jsonResponse({ message: "Не вдалося надіслати SMS. Спробуйте пізніше." }, 502);
        }
        return jsonResponse(GENERIC);
    } catch (error) {
        console.error("Send OTP error:", error);
        return jsonResponse({ message: "Внутрішня помилка сервера" }, 500);
    }
}
