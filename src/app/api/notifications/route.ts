import type { NextRequest } from "next/server";
import { jsonResponse } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { connectToDatabase } from "@/lib/mongodb";
import Notification from "@/models/notification";
import { handleError } from "@/lib/repair/http";

export async function GET(req: NextRequest) {
    try {
        const access = await requireAccess(req, { scopes: ["front-jobs", "workshop-queue", "my-orders"], area: "jobs" });
        if (!access.ok) return access.response;
        await connectToDatabase();
        const unreadOnly = new URL(req.url).searchParams.get("unread") === "1";
        const filter = { userPhone: access.actor.phone, ...(unreadOnly ? { read: false } : {}) };
        const [items, unread] = await Promise.all([
            Notification.find(filter).sort({ createdAt: -1 }).limit(50).lean(),
            Notification.countDocuments({ userPhone: access.actor.phone, read: false }),
        ]);
        return jsonResponse({
            unread,
            items: items.map((n) => ({ id: String(n._id), type: n.type, message: n.message, number: n.number ?? null, linkPath: n.linkPath, read: n.read, createdAt: n.createdAt })),
        });
    } catch (error) {
        return handleError(error);
    }
}
