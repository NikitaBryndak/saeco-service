import { randomUUID } from "node:crypto";
import { connectToDatabase } from "@/lib/mongodb";
import AuditLog, { type EntityType } from "@/models/auditLog";

export interface AuditParams {
    action: string;
    entityType: EntityType;
    entityId?: string;
    userId: string;
    userPhone?: string;
    userName?: string;
    requestId?: string;
    source?: string;
    details?: Record<string, unknown>;
    ip?: string;
    userAgent?: string;
}

/** Log an audit event. Never throws: an audit failure must not break the business operation (it is reported to the console). */
export async function logAudit(params: AuditParams, options?: { redactLogs?: boolean }): Promise<void> {
    try {
        await connectToDatabase();
        const details = Object.fromEntries(Object.entries(params.details ?? {}).filter(([, v]) => v !== undefined));
        await AuditLog.create({
            eventId: randomUUID(),
            action: params.action,
            entityType: params.entityType,
            entityId: params.entityId ?? "",
            userId: params.userId,
            userPhone: params.userPhone ?? "",
            userName: params.userName ?? "",
            requestId: params.requestId ?? "",
            source: params.source ?? "application",
            details,
            ip: params.ip ?? "",
            userAgent: params.userAgent ?? "",
        });
    } catch (err) {
        if (options?.redactLogs) console.error("[audit] Failed to write event");
        else console.error("[audit] Failed to log:", params.action, err);
    }
}
