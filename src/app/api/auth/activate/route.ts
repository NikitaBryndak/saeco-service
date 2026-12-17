import type { NextRequest } from "next/server";
import { activateWithToken } from "@/lib/activation";
import { requireRateLimit, getServerIp } from "@/lib/rate-limit";
import { jsonResponse, parseBody } from "@/lib/api-validation";
import { activateSchema } from "@/lib/auth-schemas";
import { logAudit } from "@/lib/audit";

/** Magic-link activation of an account a manager registered in person: sets the first password. */
export async function POST(req: NextRequest) {
    try {
        const body = await parseBody(req, activateSchema);
        if (!body.ok) return body.response;
        const ip = getServerIp(req);
        const limited = await requireRateLimit("activate", ip);
        if (!limited.ok) return limited.response;

        const result = await activateWithToken(body.data.token, body.data.password);
        if (!result.ok) {
            const message = result.reason === "expired" ? "Термін дії посилання минув. Попросіть менеджера надіслати нове." : "Посилання недійсне або вже використане.";
            return jsonResponse({ message }, 400);
        }
        await logAudit({ action: "auth.activated", entityType: "auth", userId: result.phoneNumber, userPhone: result.phoneNumber, ip });
        return jsonResponse({ message: "Пароль задано. Тепер ви можете увійти." });
    } catch (error) {
        console.error("Activate error:", error);
        return jsonResponse({ message: "Внутрішня помилка сервера" }, 500);
    }
}
