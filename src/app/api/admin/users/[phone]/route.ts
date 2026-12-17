import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonResponse, parseBody } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/user";
import { getRoleBySlug } from "@/lib/role-cache";
import { normalizePhone } from "@/lib/phone";
import { logAudit } from "@/lib/audit";
import { handleError } from "@/lib/repair/http";

const patchSchema = z
    .object({ role: z.string().min(1).max(40).optional(), active: z.boolean().optional() })
    .refine((v) => v.role !== undefined || v.active !== undefined, { message: "Нічого змінювати" });

/**
 * Change a user's role or deactivate/reactivate them. Guards against lock-out: an administrator cannot demote or
 * deactivate themselves, and the last active administrator can never be removed.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ phone: string }> }) {
    try {
        const access = await requireAccess(req, { scopes: ["users"], area: "admin", adminOnly: true });
        if (!access.ok) return access.response;
        const body = await parseBody(req, patchSchema);
        if (!body.ok) return body.response;
        const phone = normalizePhone(decodeURIComponent((await params).phone));
        if (!phone) return jsonResponse({ message: "Невірний формат номера телефону" }, 400);

        await connectToDatabase();
        const target = await User.findOne({ phoneNumber: phone }).lean();
        if (!target) return jsonResponse({ message: "Користувача не знайдено." }, 404);

        const { role, active } = body.data;
        if (role !== undefined && !(await getRoleBySlug(role))) return jsonResponse({ message: "Невідома роль", field: "role" }, 400);

        const losesAdmin = target.role === "admin" && ((role !== undefined && role !== "admin") || active === false);
        if (losesAdmin) {
            if (phone === access.actor.phone) return jsonResponse({ message: "Не можна позбавити себе прав адміністратора." }, 409);
            const otherActiveAdmins = await User.countDocuments({ role: "admin", active: { $ne: false }, phoneNumber: { $ne: phone } });
            if (otherActiveAdmins === 0) return jsonResponse({ message: "Має залишитися щонайменше один активний адміністратор." }, 409);
        }

        const set: Record<string, unknown> = {};
        if (role !== undefined) set.role = role;
        if (active !== undefined) set.active = active;
        await User.updateOne({ phoneNumber: phone }, { $set: set });
        await logAudit({ action: "user.updated", entityType: "user", entityId: phone, userId: access.actor.phone, userPhone: access.actor.phone, userName: access.actor.name, details: { phone, from: { role: target.role, active: target.active !== false }, to: set } });
        return jsonResponse({ phoneNumber: phone, role: role ?? target.role, active: active ?? target.active !== false });
    } catch (error) {
        return handleError(error);
    }
}
