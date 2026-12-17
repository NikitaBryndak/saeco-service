import type { NextRequest } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { jsonResponse, parseBody } from "@/lib/api-validation";
import { requireAccess } from "@/lib/guards";
import { connectToDatabase } from "@/lib/mongodb";
import Notification from "@/models/notification";
import { handleError } from "@/lib/repair/http";

const schema = z.object({ ids: z.array(z.string()).max(100).optional() });

/** Marks the caller's OWN notifications as read (all of them when no ids are given). */
export async function POST(req: NextRequest) {
    try {
        const access = await requireAccess(req, { scopes: ["front-jobs", "workshop-queue", "my-orders"], area: "jobs" });
        if (!access.ok) return access.response;
        const body = await parseBody(req, schema);
        if (!body.ok) return body.response;
        await connectToDatabase();
        const ids = (body.data.ids ?? []).filter((id) => mongoose.isValidObjectId(id));
        const filter = { userPhone: access.actor.phone, read: false, ...(body.data.ids ? { _id: { $in: ids } } : {}) };
        const result = await Notification.updateMany(filter, { $set: { read: true } });
        return jsonResponse({ updated: result.modifiedCount });
    } catch (error) {
        return handleError(error);
    }
}
