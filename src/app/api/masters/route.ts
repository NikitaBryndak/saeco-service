import type { NextRequest } from "next/server";
import { jsonResponse } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/user";
import { phonesWithScope } from "@/lib/notifications";
import { handleError } from "@/lib/repair/http";

/** Active users who can take workshop jobs — the manager's picker for the "assign" action. Names and phones only. */
export async function GET(req: NextRequest) {
    try {
        const access = await requireAccess(req, { scopes: ["front-jobs"], area: "jobs" });
        if (!access.ok) return access.response;
        await connectToDatabase();
        const phones = await phonesWithScope("workshop-queue");
        const users = await User.find({ phoneNumber: { $in: phones }, password: { $exists: true } }, { name: 1, phoneNumber: 1 }).sort({ name: 1 }).lean();
        return jsonResponse({ items: users.map((u) => ({ phoneNumber: u.phoneNumber, name: u.name })) });
    } catch (error) {
        return handleError(error);
    }
}
