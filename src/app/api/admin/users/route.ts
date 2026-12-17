import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonResponse, parseBody, parseWith } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/user";
import { getRoleBySlug } from "@/lib/role-cache";
import { normalizePhone } from "@/lib/phone";
import { nameField, phoneField } from "@/lib/auth-schemas";
import { issueActivationToken, buildActivationLink } from "@/lib/activation";
import { sendSMS } from "@/lib/sms";
import { activationLinkSms } from "@/config/message-templates";
import { logAudit } from "@/lib/audit";
import { BASE_URL } from "@/config/constants";
import { handleError } from "@/lib/repair/http";

const ADMIN = { scopes: ["users"], area: "admin", adminOnly: true } as const;

const listSchema = z.object({
    role: z.string().max(40).optional(),
    q: z.string().max(60).optional(),
    page: z.coerce.number().int().min(1).max(10_000).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(30),
});

export async function GET(req: NextRequest) {
    try {
        const access = await requireAccess(req, ADMIN);
        if (!access.ok) return access.response;
        const query = parseWith(listSchema, Object.fromEntries(new URL(req.url).searchParams));
        if (!query.ok) return query.response;
        await connectToDatabase();
        const { role, q, page, limit } = query.data;
        const escaped = q?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const filter = { ...(role ? { role } : {}), ...(escaped ? { $or: [{ name: new RegExp(escaped, "i") }, { phoneNumber: new RegExp(escaped.replace(/\D/g, "") || "^$") }] } : {}) };
        const [users, total] = await Promise.all([
            User.find(filter, { name: 1, phoneNumber: 1, role: 1, active: 1, password: 1, createdAt: 1 }).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
            User.countDocuments(filter),
        ]);
        return jsonResponse({
            total, page, limit,
            items: users.map((u) => ({ phoneNumber: u.phoneNumber, name: u.name, role: u.role, active: u.active !== false, pendingActivation: !u.password, createdAt: u.createdAt })),
        });
    } catch (error) {
        return handleError(error);
    }
}

const createSchema = z.object({ name: nameField, phoneNumber: phoneField, role: z.string({ error: "Роль обов'язкова" }).min(1).max(40) });

/** Admin creates an account (typically staff). It starts pending: the person sets their own password via an SMS link. */
export async function POST(req: NextRequest) {
    try {
        const access = await requireAccess(req, ADMIN);
        if (!access.ok) return access.response;
        const body = await parseBody(req, createSchema);
        if (!body.ok) return body.response;
        const phone = normalizePhone(body.data.phoneNumber);
        if (!phone) return jsonResponse({ message: "Невірний формат номера телефону", field: "phoneNumber" }, 400);
        if (!(await getRoleBySlug(body.data.role))) return jsonResponse({ message: "Невідома роль", field: "role" }, 400);

        await connectToDatabase();
        try {
            await User.create({ name: body.data.name, phoneNumber: phone, role: body.data.role });
        } catch (error) {
            if (error && typeof error === "object" && "code" in error && error.code === 11000) return jsonResponse({ message: "Користувач з таким номером уже існує." }, 409);
            throw error;
        }
        const token = await issueActivationToken(phone);
        const link = token ? buildActivationLink(process.env.NEXTAUTH_URL ?? BASE_URL, token) : null;
        let sent = false;
        if (link) {
            try {
                await sendSMS(phone, activationLinkSms(body.data.name, link));
                sent = true;
            } catch (error) {
                console.error("Activation SMS failed:", error);
            }
        }
        await logAudit({ action: "user.created", entityType: "user", entityId: phone, userId: access.actor.phone, userPhone: access.actor.phone, userName: access.actor.name, details: { phone, role: body.data.role } });
        return jsonResponse({ phoneNumber: phone, role: body.data.role, activation: { sent, link } }, 201);
    } catch (error) {
        return handleError(error);
    }
}
