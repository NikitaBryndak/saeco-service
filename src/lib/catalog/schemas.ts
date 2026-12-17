import { z } from "zod";

export const CATALOG_TYPES = ["labor", "part"] as const;
// Keep markup, control characters and line breaks out of picker text; render as text, not HTML.
const singleLine = /^[^<>\p{Cc}\p{Zl}\p{Zp}]*$/u;
const boundedText = (max: number) => z.string().max(max).regex(singleLine).trim();

const searchFields = {
    q: boundedText(80).optional(),
    type: z.enum(CATALOG_TYPES).optional(),
};
const searchLimit = z.int().min(1).max(50);
export const catalogSearchSchema = z.strictObject({
    ...searchFields,
    limit: z.string().regex(/^[1-9][0-9]?$/).transform(Number).pipe(searchLimit).default(20),
});
// The service receives numeric limits, never raw URL query strings.
export const catalogSearchInput = z.strictObject({ ...searchFields, limit: searchLimit });

export const catalogName = boundedText(120).pipe(z.string().min(1));
export const catalogCode = boundedText(64).pipe(z.string().min(1));
export const catalogLegacyCodes = z.array(catalogCode).max(12);
export const catalogAliases = z.array(catalogName).max(12);
export const catalogPrice = z.int().nonnegative();

const editableFields = {
    name: catalogName,
    legacyCodes: catalogLegacyCodes,
    aliases: catalogAliases,
    unitPriceKopiyky: catalogPrice,
};
export const catalogCreateSchema = z.strictObject({
    type: z.enum(CATALOG_TYPES),
    code: catalogCode.optional(),
    name: editableFields.name,
    unitPriceKopiyky: editableFields.unitPriceKopiyky,
    legacyCodes: editableFields.legacyCodes.default([]),
    aliases: editableFields.aliases.default([]),
});
export const catalogUpdateSchema = z.union([
    z.strictObject({ active: z.literal(false) }),
    z.strictObject(editableFields).partial().refine(
        (fields) => Object.keys(fields).length > 0 && Object.values(fields).every((value) => value !== undefined),
        "Немає змін.",
    ),
]);
export const catalogId = z.string().length(24).regex(/^[0-9a-f]{24}$/i);
