import { randomUUID } from "node:crypto";
import type { ClientSession, Types } from "mongoose";
import type { Actor } from "@/lib/guards";
import { connectToDatabase, withTransaction } from "@/lib/mongodb";
import AuditLog from "@/models/auditLog";
import CatalogItem, { catalogCodeIndexStatus } from "@/models/catalogItem";
import { catalogCreateSchema, catalogId, catalogSearchInput, catalogUpdateSchema } from "./schemas";

export const CATALOG_READ = { scopes: ["workshop-queue", "front-jobs"], area: "jobs" } as const;
export const CATALOG_ADMIN = { scopes: ["users"], area: "admin", adminOnly: true } as const;

export class CatalogAccessDenied extends Error {
    override name = "CatalogAccessDenied";
}

// Callers supply a trusted Actor from the shared guard (never the request payload).
function requireCatalogAdmin(actor: Actor) {
    if (actor?.role !== "admin" || !Array.isArray(actor.scopes) || !actor.scopes.includes(CATALOG_ADMIN.scopes[0])) {
        throw new CatalogAccessDenied();
    }
}

type CatalogRow = Pick<InstanceType<typeof CatalogItem>, "type" | "name" | "code" | "legacyCodes" | "aliases" | "unitPriceKopiyky" | "active"> & { _id: Types.ObjectId };

export function catalogItemDto(row: CatalogRow) {
    return {
        id: row._id.toHexString(), type: row.type, name: row.name, code: row.code ?? null,
        legacyCodes: [...row.legacyCodes], aliases: [...row.aliases], unitPriceKopiyky: row.unitPriceKopiyky, active: row.active,
    };
}

export async function searchCatalog(input: unknown, actor: Actor) {
    if (!actor?.role || actor.role === "client" || !Array.isArray(actor.scopes)
        || !CATALOG_READ.scopes.some((scope) => actor.scopes.includes(scope))) throw new CatalogAccessDenied();
    const { q, type, limit } = catalogSearchInput.parse(input);
    await connectToDatabase();
    const pattern = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : undefined;
    const filter = {
        active: true,
        ...(type ? { type } : {}),
        ...(pattern ? { $or: [{ name: pattern }, { code: pattern }, { legacyCodes: pattern }, { aliases: pattern }] } : {}),
    };
    const rows = await CatalogItem.find(filter, "type name code legacyCodes aliases unitPriceKopiyky active")
        .sort({ name: 1, _id: 1 }).limit(limit + 1).maxTimeMS(1000).lean();
    return { items: rows.slice(0, limit).map(catalogItemDto), hasMore: rows.length > limit };
}

type CatalogDto = ReturnType<typeof catalogItemDto>;
type CatalogAction = "catalog.created" | "catalog.updated" | "catalog.archived";

// The shared best-effort logAudit helper cannot participate in the transaction. For catalog
// mutations, the audit entry is mandatory: if it cannot be saved, neither can the change.
async function auditCatalog(session: ClientSession, actor: Actor, action: CatalogAction, before: CatalogDto | null, after: CatalogDto) {
    await AuditLog.create([{
        eventId: randomUUID(), entityType: "catalog-item", entityId: after.id, action,
        userId: actor.phone, userPhone: actor.phone, userName: actor.name,
        details: { before, after },
    }], { session });
}

export class CatalogCodeIndexUnavailable extends Error {}

export async function createCatalogItem(input: unknown, actor: Actor) {
    requireCatalogAdmin(actor);
    const fields = catalogCreateSchema.parse(input);
    await connectToDatabase();
    // Let local autoIndex finish if enabled; it is disabled on the catalog model in managed deployments.
    await CatalogItem.init();
    const readiness = await catalogCodeIndexStatus();
    // Even an uncoded insert could implicitly create a missing collection in MongoDB.
    if (readiness === "collection-missing" || (fields.code !== undefined && readiness !== "ready")) {
        throw new CatalogCodeIndexUnavailable();
    }
    return withTransaction(async (session) => {
        const [item] = await CatalogItem.create([fields], { session });
        const dto = catalogItemDto(item);
        await auditCatalog(session, actor, "catalog.created", null, dto);
        return dto;
    });
}

export async function updateCatalogItem(id: string, input: unknown, actor: Actor) {
    requireCatalogAdmin(actor);
    const itemId = catalogId.parse(id);
    const fields = catalogUpdateSchema.parse(input);
    return withTransaction(async (session) => {
        const item = await CatalogItem.findById(itemId).session(session);
        if (!item) return { kind: "missing" } as const;
        const before = catalogItemDto(item);
        const archive = "active" in fields;
        if (!item.active) return archive ? { kind: "ok", item: before } as const : { kind: "archived" } as const;
        item.set(fields);
        await item.save({ session });
        const after = catalogItemDto(item);
        await auditCatalog(session, actor, archive ? "catalog.archived" : "catalog.updated", before, after);
        return { kind: "ok", item: after } as const;
    });
}
