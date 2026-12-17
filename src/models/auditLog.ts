import mongoose, { Schema } from "mongoose";
import { randomUUID } from "node:crypto";

export const ENTITY_TYPES = ["user", "auth", "role", "repair-job", "notification", "system", "catalog-item"] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

const auditLogSchema = new Schema(
    {
        eventId: { type: String, required: true, unique: true, default: randomUUID },
        action: { type: String, required: true, index: true },
        entityType: { type: String, required: true, enum: ENTITY_TYPES, index: true },
        entityId: { type: String, default: "", index: true },
        userId: { type: String, required: true, index: true },
        userPhone: { type: String, default: "" },
        userName: { type: String, default: "" },
        requestId: { type: String, default: "", index: true },
        source: { type: String, default: "application" },
        details: { type: Schema.Types.Mixed, default: {} },
        ip: { type: String, default: "" },
        userAgent: { type: String, default: "" },
    },
    { timestamps: true },
);
auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: -1 });

const AuditLog = mongoose.models.AuditLog || mongoose.model("AuditLog", auditLogSchema);
export default AuditLog;
