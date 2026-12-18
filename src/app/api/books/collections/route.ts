import { z } from "zod";
import { jsonResponse, parseBody } from "@/lib/api-validation";
import { cashBalance } from "@/lib/books/queries";
import { requireAccess } from "@/lib/guards";
import { connectToDatabase, withTransaction } from "@/lib/mongodb";
import { handleError } from "@/lib/repair/http";
import { RepairError } from "@/lib/repair/service";
import BooksLedger from "@/models/booksLedger";
import CashCollection from "@/models/cashCollection";
import Counter from "@/models/counter";

const requestSchema = z.object({ amountKop: z.number().int().positive() }).strict();
const confirmSchema = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i) }).strict();

export async function GET(req: Request) {
    try {
        const access = await requireAccess(req, { scopes: ["cash-operations", "finance-analytics"], area: "jobs", adminBypass: true });
        if (!access.ok) return access.response;
        await connectToDatabase();
        const rows = await CashCollection.find({ confirmedAt: null }).select("amountKop requestedAt requestedBy").sort({ requestedAt: 1, _id: 1 }).lean();
        return jsonResponse({ items: rows.map(({ _id, ...row }) => ({ id: String(_id), ...row })) });
    } catch (error) { return handleError(error); }
}

export async function POST(req: Request) {
    try {
        const access = await requireAccess(req, { scopes: ["finance-analytics"], area: "jobs", adminBypass: true });
        if (!access.ok) return access.response;
        const body = await parseBody(req, requestSchema);
        if (!body.ok) return body.response;
        await connectToDatabase();
        const { actor } = access;
        await CashCollection.create({ ...body.data, requestedAt: new Date(), requestedBy: actor.name || actor.phone, requestedByPhone: actor.phone });
        return jsonResponse({ saved: true }, 201);
    } catch (error) { return handleError(error); }
}

export async function PATCH(req: Request) {
    try {
        const access = await requireAccess(req, { scopes: ["cash-operations"], area: "jobs", adminBypass: true });
        if (!access.ok) return access.response;
        const body = await parseBody(req, confirmSchema);
        if (!body.ok) return body.response;
        const { actor } = access;
        const { id } = body.data;
        const by = actor.name || actor.phone;
        const at = new Date();
        await connectToDatabase();
        await Counter.init();
        // Serialize confirmations, so two requests cannot both spend the same GR balance.
        await withTransaction(async (session) => {
            await Counter.updateOne({ name: "cash-collection" }, { $inc: { value: 1 } }, { upsert: true, session });
            const pending = await CashCollection.findOneAndUpdate({ _id: id, confirmedAt: null, ...(actor.role !== "admin" && { requestedByPhone: { $ne: actor.phone } }) }, { $set: { confirmedAt: at, confirmedBy: by, confirmedByPhone: actor.phone } }, { session }).lean();
            if (!pending) throw new RepairError(409, "conflict", actor.role === "admin" ? "Запит не знайдено або вже підтверджено." : "Запит не знайдено, уже підтверджено або ви не можете підтвердити власний запит.");
            if (await cashBalance(session) < pending.amountKop) throw new RepairError(409, "conflict", "Недостатньо готівки в GR для цієї інкасації.");
            const posting = { amountKop: pending.amountKop, at, by, byPhone: actor.phone, reference: id, note: `Запит: ${pending.requestedBy}` };
            await BooksLedger.insertMany([
                { ...posting, kind: "collection_out", account: "cash" },
                { ...posting, kind: "collection_in", account: "withdrawal" },
            ], { session });
        });
        return jsonResponse({ saved: true });
    } catch (error) { return handleError(error); }
}
