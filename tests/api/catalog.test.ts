import { beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { PATCH } from "@/app/api/admin/catalog/[id]/route";
import { POST } from "@/app/api/admin/catalog/route";
import { GET } from "@/app/api/catalog/route";
import { catalogSearchSchema } from "@/lib/catalog/schemas";
import { createCatalogItem, searchCatalog, updateCatalogItem } from "@/lib/catalog/service";
import CatalogItem, { catalogCodeIndexStatus } from "@/models/catalogItem";
import AuditLog from "@/models/auditLog";
import { actorOf, jsonRequest, makeCast, params, signInAs } from "../helpers";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));

const path = "/api/catalog";
const get = (query = "") => GET(jsonRequest(path + query, "GET"));

let cast: Awaited<ReturnType<typeof makeCast>>;
beforeEach(async () => { cast = await makeCast(); });

describe("catalog access", () => {
    it("keeps the catalog from anonymous, client and deactivated sessions", async () => {
        await signInAs(null);
        expect((await get()).status).toBe(401);
        await signInAs(cast.client);
        expect((await get()).status).toBe(403);
        await signInAs(cast.master, { disabled: true });
        expect((await get()).status).toBe(401);
    });

    it("allows workshop, front desk and admin to search and forbids caching", async () => {
        for (const user of [cast.master, cast.manager, cast.admin]) {
            await signInAs(user);
            const response = await get();
            expect(response.status).toBe(200);
            expect(response.headers.get("cache-control")).toContain("no-store");
            expect(await response.json()).toEqual({ items: [], hasMore: false });
        }
    });
});

const labor = { type: "labor", name: "Діагностика", unitPriceKopiyky: 100 } as const;

describe("catalog search", () => {
    it("matches case-insensitive names, current/legacy codes and aliases while treating punctuation literally", async () => {
        const item = await CatalogItem.create({ ...labor, code: "L-NEW", legacyCodes: ["L-OLD"], aliases: ["Bench (A)"] });
        await CatalogItem.create({ ...labor, type: "part", name: "Unrelated" });
        await signInAs(cast.master);
        const dto = {
            id: item.id, type: "labor", name: "Діагностика", code: "L-NEW", legacyCodes: ["L-OLD"],
            aliases: ["Bench (A)"], unitPriceKopiyky: 100, active: true,
        };
        for (const term of ["ДІАГ", "l-new", "l-old", "bench (a)"]) {
            const response = await get(`?q=${encodeURIComponent(term)}`);
            expect(await response.json()).toEqual({ items: [dto], hasMore: false });
        }
        expect(await (await get("?q=.*")).json()).toEqual({ items: [], hasMore: false });
    });

    it("filters by type and active status and limits deterministic name/id ordering", async () => {
        await CatalogItem.create({ ...labor, type: "part", name: "A" });
        await CatalogItem.create({ ...labor, name: "A", active: false });
        await CatalogItem.create({ ...labor, name: "Z" });
        const first = await CatalogItem.create({ ...labor, name: "B" });
        const second = await CatalogItem.create({ ...labor, name: "B" });
        await signInAs(cast.manager);
        const { items, hasMore } = await (await get("?type=labor&limit=2")).json();
        expect(items.map((item: { id: string }) => item.id)).toEqual([first.id, second.id]);
        expect(hasMore).toBe(true);
    });

    it("rejects oversized or ambiguous search input and unknown filters", async () => {
        await signInAs(cast.master);
        for (const query of ["?limit=51", "?limit=0", "?limit=1.5", "?q=" + "a".repeat(81), "?type=other", "?active=false", "?type=part&type=labor"]) {
            expect((await get(query)).status, query).toBe(400);
        }
    });
});

const adminPath = "/api/admin/catalog";
const post = (body: unknown, headers?: Record<string, string>) => POST(jsonRequest(adminPath, "POST", body, headers));
const update = (id: string, body: unknown) => PATCH(jsonRequest(`${adminPath}/${id}`, "PATCH", body), params({ id }));

describe("catalog index readiness", () => {
    it("requests build UUIDs explicitly from the primary", async () => {
        await CatalogItem.init();
        const verify = vi.spyOn(CatalogItem.db.db!, "runCursorCommand");
        try {
            expect(await catalogCodeIndexStatus()).toBe("ready");
            expect(verify).toHaveBeenCalledWith(
                { listIndexes: CatalogItem.collection.name, includeBuildUUIDs: true },
                { readPreference: "primary" },
            );
        } finally {
            verify.mockRestore();
        }
    });

    it.each([
        { buildUUID: "in-flight" }, { name: "other" }, { key: { code: 1, type: 1 } },
        { key: { type: 1, code: -1 } }, { unique: false }, { collation: { strength: 3 } },
        { collation: { caseFirst: "upper" } }, { collation: { backwards: true } },
        { partialFilterExpression: { code: { $type: "string" }, active: true } },
        { partialFilterExpression: { code: { $exists: true } } },
    ])("rejects an unfinished or mismatched index: %j", async (change) => {
        await CatalogItem.init();
        const spec = (await CatalogItem.collection.listIndexes().toArray()).find((i) => i.name === "catalog_type_code_unique")!;
        const changed = { ...spec, ...change, collation: { ...spec.collation, ...("collation" in change && change.collation) } };
        const verify = vi.spyOn(CatalogItem.db.db!, "runCursorCommand").mockReturnValue({
            toArray: async () => [changed],
        } as ReturnType<NonNullable<typeof CatalogItem.db.db>["runCursorCommand"]>);
        try {
            expect(await catalogCodeIndexStatus()).toBe("index-unavailable");
            expect(verify).toHaveBeenCalledOnce();
        } finally {
            verify.mockRestore();
        }
    });

    it("does not issue DDL when initializing the catalog model with autoIndex disabled", async () => {
        // Same schema, newly compiled on a fresh connection: testing init on the already
        // initialized default model would not exercise Mongoose's startup side effects.
        const connection = await mongoose.createConnection(process.env.MONGODB_URI!, { autoIndex: false }).asPromise();
        const create = vi.spyOn(connection.db!, "createCollection");
        try {
            const managedModel = connection.model("ManagedCatalogFixture", CatalogItem.schema.clone());
            const ensure = vi.spyOn(managedModel, "ensureIndexes");
            await managedModel.init();
            expect(create).not.toHaveBeenCalled();
            expect(ensure).not.toHaveBeenCalled();
            expect(await connection.db!.listCollections({ name: managedModel.collection.name }).toArray()).toEqual([]);
        } finally {
            await connection.close();
        }
    });

    it.each(["NO-COLLECTION", undefined])("returns 503 without creating a missing collection (code: %s)", async (code) => {
        await signInAs(cast.admin);
        await CatalogItem.init();
        await CatalogItem.collection.drop();
        try {
            const response = await post({ ...labor, code });
            expect(response.status).toBe(503);
            expect(await CatalogItem.db.db!.listCollections({ name: CatalogItem.collection.name }).toArray()).toEqual([]);
            expect(await AuditLog.countDocuments()).toBe(0);
        } finally {
            await CatalogItem.createIndexes();
        }
    });
});

describe("direct catalog service boundary", () => {
    it("denies non-staff searches even if the client role is granted a picker scope", async () => {
        const client = await actorOf(cast.client);
        await CatalogItem.create(labor);
        for (const actor of [client, { ...client, scopes: ["front-jobs"] }, { ...client, role: "director" }]) {
            await expect(searchCatalog({ limit: 20 }, actor)).rejects.toMatchObject({ name: "CatalogAccessDenied" });
        }
    });

    it("requires both literal admin and users capability to create, update or archive", async () => {
        const item = await CatalogItem.create(labor);
        const admin = await actorOf(cast.admin);
        for (const actor of [
            { ...admin, role: "manager" }, { ...admin, scopes: ["front-jobs"] }, await actorOf(cast.client),
        ]) {
            await expect(createCatalogItem(labor, actor)).rejects.toMatchObject({ name: "CatalogAccessDenied" });
            await expect(updateCatalogItem(item.id, { name: "Changed" }, actor)).rejects.toMatchObject({ name: "CatalogAccessDenied" });
            await expect(updateCatalogItem(item.id, { active: false }, actor)).rejects.toMatchObject({ name: "CatalogAccessDenied" });
        }
        expect(await CatalogItem.countDocuments()).toBe(1);
        expect(await CatalogItem.findById(item.id).lean()).toMatchObject({ name: labor.name, active: true });
        expect(await AuditLog.countDocuments()).toBe(0);
    });

    it("accepts already normalized numeric search limits and rejects invalid direct queries", async () => {
        const master = await actorOf(cast.master);
        await CatalogItem.create(labor);
        const query = catalogSearchSchema.parse({ limit: "1", q: " Діаг " });
        expect(await searchCatalog(query, master)).toMatchObject({ items: [{ name: labor.name }], hasMore: false });
        for (const bad of [{ limit: "1" }, { limit: 51 }, { limit: 0 }, { limit: 1.5 }, { limit: 1, q: /x/ }, { limit: 1, active: false }]) {
            await expect(searchCatalog(bad, master)).rejects.toMatchObject({ name: "ZodError" });
        }
    });

    it("validates and allowlists create fields before Mongoose can cast or persist them", async () => {
        const admin = await actorOf(cast.admin);
        for (const bad of [{ unitPriceKopiyky: "100" }, { active: false }, { name: "\nName" }, { aliases: [123] }, { createdAt: new Date() }]) {
            await expect(createCatalogItem({ ...labor, ...bad }, admin)).rejects.toMatchObject({ name: "ZodError" });
        }
        expect(await CatalogItem.countDocuments()).toBe(0);
        expect(await AuditLog.countDocuments()).toBe(0);
    });

    it("validates direct update identifiers and accepts only editable fields or archive alone", async () => {
        const admin = await actorOf(cast.admin);
        const item = await CatalogItem.create(labor);
        await expect(updateCatalogItem("invalid", { name: "Changed" }, admin)).rejects.toMatchObject({ name: "ZodError" });
        for (const bad of [
            { unitPriceKopiyky: "125" }, { code: "NEW" }, { type: "part" }, { active: true },
            { active: false, name: "Changed" }, { name: undefined }, {}, { updatedAt: new Date() },
        ]) {
            await expect(updateCatalogItem(item.id, bad, admin)).rejects.toMatchObject({ name: "ZodError" });
        }
        expect(await CatalogItem.findById(item.id).lean()).toMatchObject({ name: labor.name, active: true });
        expect(await AuditLog.countDocuments()).toBe(0);
    });
});

describe("catalog administration", () => {
    it("requires admin and same-origin writes", async () => {
        const item = await CatalogItem.create(labor);
        await signInAs(null);
        expect((await post(labor)).status).toBe(401);
        for (const user of [cast.master, cast.manager, cast.client]) {
            await signInAs(user);
            expect((await post(labor)).status).toBe(403);
            expect((await update(item.id, { active: false })).status).toBe(403);
        }
        await signInAs(cast.admin);
        expect((await post(labor, { origin: "https://elsewhere.invalid" })).status).toBe(403);
        expect(await CatalogItem.countDocuments()).toBe(1);
    });

    it("rejects invalid prices, non-plain or oversized text, and fields outside the write allowlists", async () => {
        await signInAs(cast.admin);
        const item = await CatalogItem.create(labor);
        for (const bad of [
            { unitPriceKopiyky: "100" }, { unitPriceKopiyky: 1.5 }, { unitPriceKopiyky: -1 },
            { unitPriceKopiyky: Number.MAX_SAFE_INTEGER + 1 }, { name: "<b>x</b>" }, { name: "a\nb" },
            { name: "a".repeat(121) }, { name: "   " }, { code: "  " }, { legacyCodes: [123] }, { aliases: Array(13).fill("x") },
            { _id: item.id }, { active: false }, { type: "inventory" },
        ]) expect((await post({ ...labor, ...bad })).status, JSON.stringify(bad)).toBe(400);
        for (const bad of [{}, { code: "REASSIGN" }, { type: "part" }, { active: true }, { active: false, name: "Changed" }]) {
            expect((await update(item.id, bad)).status, JSON.stringify(bad)).toBe(400);
        }
        expect((await update("not-an-id", { name: "Valid" })).status).toBe(400);
        expect((await update("000000000000000000000000", { name: "Valid" })).status).toBe(404);
        expect(await CatalogItem.countDocuments()).toBe(1);
        expect(await AuditLog.countDocuments()).toBe(0);
    });

    it("validates name, price and array bounds in the Mongoose model too", () => {
        const item = new CatalogItem({ ...labor, name: "<bad>", unitPriceKopiyky: 1.5, aliases: Array(13).fill("x") });
        expect(Object.keys(item.validateSync()?.errors ?? {}).sort()).toEqual(["aliases", "name", "unitPriceKopiyky"]);
    });

    it("audits create, update, and archive while keeping the identity and excluding it from picker results", async () => {
        await signInAs(cast.admin);
        const created = await post({ ...labor, name: "  Діагностика  ", code: " X-1 " });
        expect(created.status).toBe(201);
        const { id } = await created.json();
        expect((await update(id, { name: "Діагностика 2", unitPriceKopiyky: 0 })).status).toBe(200);
        expect((await update(id, { active: false })).status).toBe(200);
        expect((await update(id, { active: false })).status).toBe(200);
        expect((await update(id, { name: "Changed after retire" })).status).toBe(409);
        expect(await CatalogItem.findById(id).lean()).toMatchObject({ code: "X-1", name: "Діагностика 2", unitPriceKopiyky: 0, active: false });
        expect(await (await get("?q=X-1")).json()).toEqual({ items: [], hasMore: false });
        const logs = await AuditLog.find({ entityType: "catalog-item", entityId: id }).sort({ _id: 1 }).lean();
        expect(logs.map((log) => log.action)).toEqual(["catalog.created", "catalog.updated", "catalog.archived"]);
        expect(logs.every((log) => log.userId === cast.admin.phoneNumber)).toBe(true);
        expect(logs[1].details).toMatchObject({ before: { name: "Діагностика", unitPriceKopiyky: 100 }, after: { name: "Діагностика 2", unitPriceKopiyky: 0 } });
    });

    it("rolls catalog writes back when their audit insert fails", async () => {
        await signInAs(cast.admin);
        const audit = vi.spyOn(AuditLog, "create").mockRejectedValueOnce(new Error("simulated fixture failure"));
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        try {
            expect((await post(labor)).status).toBe(500);
            expect(audit).toHaveBeenCalledOnce();
            expect(await CatalogItem.countDocuments()).toBe(0);
        } finally {
            audit.mockRestore();
            log.mockRestore();
        }
    });

    it.each([
        ["update", { name: "Changed", unitPriceKopiyky: 125 }],
        ["archive", { active: false }],
    ] as const)("rolls back the %s and its audit row if auditing fails", async (operation, change) => {
        await signInAs(cast.admin);
        const item = await CatalogItem.create({ ...labor, code: "ROLLBACK" });
        const createAudit = AuditLog.create.bind(AuditLog);
        let inserted = false;
        const audit = vi.spyOn(AuditLog, "create").mockImplementationOnce(async (docs, options) => {
            // Persist the audit row inside the actual transaction, then fail before commit.
            await createAudit(docs, options);
            inserted = true;
            throw new Error("simulated failure after audit insert");
        });
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        try {
            const response = await update(item.id, change);
            expect(response.status).toBe(500);
            expect(inserted).toBe(true);
            expect(audit).toHaveBeenCalledOnce();
            expect(audit.mock.calls[0]?.[0]).toMatchObject([{ action: operation === "update" ? "catalog.updated" : "catalog.archived" }]);
            expect(await CatalogItem.findById(item.id).lean()).toMatchObject({ ...labor, code: "ROLLBACK", active: true });
            expect(await AuditLog.countDocuments({ entityId: item.id })).toBe(0);
            expect(await response.json()).toEqual({ message: "Внутрішня помилка сервера" });
        } finally {
            audit.mockRestore();
            log.mockRestore();
        }
    });

    it("reserves codes case-insensitively within type even after archive, while allowing uncoded rows", async () => {
        await signInAs(cast.admin);
        const writes = await Promise.all([post({ ...labor, code: "Code-1" }), post({ ...labor, code: " code-1 " })]);
        expect(writes.map((res) => res.status).sort()).toEqual([201, 409]);
        const { id } = await writes.find((res) => res.status === 201)!.json();
        expect((await update(id, { active: false })).status).toBe(200);
        expect((await post({ ...labor, code: "CODE-1" })).status).toBe(409);
        expect((await post({ ...labor, type: "part", code: "CODE-1" })).status).toBe(201);
        expect((await post(labor)).status).toBe(201);
        expect((await post(labor)).status).toBe(201);
    });

    it("fails closed on a coded create if the database is missing the unique index", async () => {
        await signInAs(cast.admin);
        await CatalogItem.init();
        await CatalogItem.collection.dropIndex("catalog_type_code_unique");
        try {
            expect((await post({ ...labor, code: "NO-INDEX" })).status).toBe(503);
            expect(await CatalogItem.countDocuments()).toBe(0);
            expect(await AuditLog.countDocuments()).toBe(0);
            expect((await post(labor)).status).toBe(201);
        } finally {
            await CatalogItem.createIndexes();
        }
    });

    it("enforces duplicate coded identities in Mongo, not just at the HTTP edge", async () => {
        await CatalogItem.init();
        await CatalogItem.create({ ...labor, code: "DB-1", active: false });
        await expect(CatalogItem.create({ ...labor, code: "db-1" })).rejects.toMatchObject({ code: 11000 });
    });
});
