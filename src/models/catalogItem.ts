import mongoose, { Schema } from "mongoose";
import { isDeepStrictEqual } from "node:util";
import { CATALOG_TYPES, catalogAliases, catalogCode, catalogLegacyCodes, catalogName, catalogPrice } from "@/lib/catalog/schemas";

// Managed environments provision the collection and its indexes out of band.
// Local dev and fixtures retain Mongoose autoIndex unless disabled on the connection.
const localAutoIndex = (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") && !process.env.VERCEL_ENV;
const catalogItemSchema = new Schema({
    type: { type: String, enum: CATALOG_TYPES, required: true, immutable: true },
    name: { type: String, trim: true, required: true, validate: (v: string) => catalogName.safeParse(v).success },
    code: { type: String, trim: true, immutable: true, validate: (v: string) => catalogCode.safeParse(v).success },
    legacyCodes: { type: [{ type: String, trim: true }], castNonArrays: false, default: [], validate: (v: string[]) => catalogLegacyCodes.safeParse(v).success },
    aliases: { type: [{ type: String, trim: true }], castNonArrays: false, default: [], validate: (v: string[]) => catalogAliases.safeParse(v).success },
    unitPriceKopiyky: { type: Number, required: true, validate: (v: number) => catalogPrice.safeParse(v).success },
    active: { type: Boolean, default: true, required: true },
}, { timestamps: true, strict: "throw", autoCreate: false, ...(localAutoIndex ? {} : { autoIndex: false }) });

// Only current codes identify rows. Old codes/aliases may be ambiguous search terms.
// Inactive rows stay in the index, so a code never resolves to a different identity after archive.
const codeIndexName = "catalog_type_code_unique";
const codeCollation = { locale: "en", strength: 2 } as const;
const codeKeys = { type: 1, code: 1 } as const;
const codeFilter = { code: { $type: "string" } };
const effectiveCollation = {
    ...codeCollation, caseLevel: false, caseFirst: "off", numericOrdering: false,
    alternate: "non-ignorable", maxVariable: "punct", normalization: false, backwards: false,
};
catalogItemSchema.index(codeKeys, {
    name: codeIndexName,
    unique: true,
    partialFilterExpression: codeFilter,
    collation: codeCollation,
});
catalogItemSchema.index({ active: 1, name: 1, _id: 1 });

const CatalogItem = (mongoose.models.CatalogItem as mongoose.Model<mongoose.InferSchemaType<typeof catalogItemSchema>>)
    || mongoose.model("CatalogItem", catalogItemSchema);
export default CatalogItem;

/** Read the primary before each create; never create or repair a collection or index here. */
export async function catalogCodeIndexStatus(): Promise<"ready" | "index-unavailable" | "collection-missing"> {
    const db = CatalogItem.db.db;
    if (!db) throw new Error("Catalog database unavailable");
    try {
        const indexes = await db.runCursorCommand(
            { listIndexes: CatalogItem.collection.name, includeBuildUUIDs: true },
            { readPreference: "primary" },
        ).toArray();
        const ready = indexes.some((index) => {
            if (index.name !== codeIndexName || index.unique !== true || "buildUUID" in index || !index.collation) return false;
            // MongoDB reports expanded defaults and a server-dependent ICU version.
            const collation = { ...index.collation };
            delete collation.version;
            return isDeepStrictEqual(Object.entries(index.key ?? {}), Object.entries(codeKeys))
                && isDeepStrictEqual(collation, effectiveCollation)
                && isDeepStrictEqual(index.partialFilterExpression, codeFilter);
        });
        return ready ? "ready" : "index-unavailable";
    } catch (error) {
        if (error instanceof mongoose.mongo.MongoServerError && error.code === 26) return "collection-missing"; // NamespaceNotFound
        throw error;
    }
}
