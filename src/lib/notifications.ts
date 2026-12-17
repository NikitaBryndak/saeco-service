import type mongoose from "mongoose";
import Notification from "@/models/notification";
import User from "@/models/user";
import { connectToDatabase } from "@/lib/mongodb";
import { listAllRoles } from "@/lib/role-cache";
import { canAccessPage } from "@/lib/role-eval";

/** Phones of active users whose role grants `scope` (e.g. everyone who can see the manager's job list). */
export async function phonesWithScope(scope: string): Promise<string[]> {
    await connectToDatabase();
    const slugs = (await listAllRoles()).filter((r) => canAccessPage(r, scope)).map((r) => r.slug);
    if (slugs.length === 0) return [];
    const users = await User.find({ role: { $in: slugs }, active: { $ne: false } }, { phoneNumber: 1 }).lean();
    return users.map((u) => u.phoneNumber);
}

export interface NewNotification {
    userPhone: string;
    type: string;
    message: string;
    jobId?: mongoose.Types.ObjectId;
    number?: string;
    linkPath?: string | null;
}

/** Writes in-app notifications, de-duplicating recipients. Never throws (a notification failure must not undo the action). */
export async function createNotifications(items: NewNotification[]): Promise<void> {
    try {
        if (items.length === 0) return;
        await connectToDatabase();
        const seen = new Set<string>();
        const docs = items.filter((n) => n.userPhone && !seen.has(`${n.userPhone}|${n.type}|${n.jobId ?? ""}`) && seen.add(`${n.userPhone}|${n.type}|${n.jobId ?? ""}`)).map((n) => ({ ...n, linkPath: n.linkPath ?? null }));
        if (docs.length) await Notification.insertMany(docs);
    } catch (error) {
        console.error("[notifications] failed:", error);
    }
}
