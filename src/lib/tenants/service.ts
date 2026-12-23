import { isObjectIdOrHexString, type Types } from "mongoose";
import type { z } from "zod";
import { logAudit } from "@/lib/audit";
import { kyivMinute } from "@/lib/books/dates";
import type { Actor } from "@/lib/guards";
import { connectToDatabase, withTransaction } from "@/lib/mongodb";
import { RepairError } from "@/lib/repair/service";
import BooksLedger from "@/models/booksLedger";
import Tenant, { type ITenant } from "@/models/tenant";
import { monthLabel, nextMonth, rateFor, sumKop, withRate } from "./months";
import type { tenantCreate, tenantPatch, tenantPayment } from "./schemas";
import type { TenantList, TenantView } from "./types";

const notFound = () => new RepairError(404, "not_found", "Орендаря не знайдено.");
const conflict = () => new RepairError(409, "conflict", "Запис щойно змінено. Перевірте список і повторіть дію.");
const duplicate = () => new RepairError(409, "conflict", "Орендар з такою назвою вже є у списку.");
const currentMonth = (now: Date) => kyivMinute(now).slice(0, 7);

function assertId(id: string) {
    if (!isObjectIdOrHexString(id)) throw notFound();
}

async function uniqueName<T>(operation: () => Promise<T>): Promise<T> {
    try {
        return await operation();
    } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === 11000) throw duplicate();
        throw error;
    }
}

function present(tenant: ITenant & { _id: Types.ObjectId }, paid: Map<string, number>, month: string): TenantView {
    const id = String(tenant._id);
    const startMonth = tenant.rates[0].from;
    const months = [];
    for (let at = startMonth; at <= nextMonth(month); at = nextMonth(at)) {
        const dueKop = sumKop(rateFor(tenant.rates, at));
        const paidKop = paid.get(`${id} ${at}`) ?? 0;
        if (dueKop || paidKop) months.push({ month: at, dueKop, paidKop });
    }
    return { id, name: tenant.name, amountsKop: rateFor(tenant.rates, month < startMonth ? startMonth : month), startMonth, months };
}

export async function listTenants(now = new Date()): Promise<TenantList & { items: (TenantView & { version: number })[] }> {
    await connectToDatabase();
    const [tenants, payments] = await Promise.all([
        Tenant.find().collation({ locale: "uk" }).sort({ name: 1 }).lean(),
        BooksLedger.aggregate<{ _id: { tenantId: Types.ObjectId; month: string }; amountKop: number }>([
            { $match: { kind: "rent" } },
            { $group: { _id: { tenantId: "$tenantId", month: "$month" }, amountKop: { $sum: "$amountKop" } } },
        ]),
    ]);
    const paid = new Map(payments.map(({ _id, amountKop }) => [`${_id.tenantId} ${_id.month}`, amountKop]));
    const month = currentMonth(now);
    return { month, items: tenants.map((tenant) => ({ ...present(tenant, paid, month), version: tenant.version })) };
}

export async function createTenant({ name, amountsKop, startMonth }: z.output<typeof tenantCreate>) {
    await connectToDatabase();
    await Tenant.init();
    const tenant = await uniqueName(() => Tenant.create({ name, rates: [{ from: startMonth, amountsKop }] }));
    return { id: String(tenant._id) };
}

/** New amounts apply from the current month; `lastMonth` ends the lease after that month. */
export async function updateTenant(id: string, { version, name, amountsKop, lastMonth }: z.output<typeof tenantPatch>, now = new Date()) {
    assertId(id);
    await connectToDatabase();
    const tenant = await Tenant.findOne({ _id: id, version }).lean();
    if (!tenant) throw conflict();
    const month = currentMonth(now);
    const start = tenant.rates[0].from;
    let rates = tenant.rates;
    if (lastMonth) rates = withRate(rates, nextMonth(lastMonth), []);
    else if (amountsKop && rateFor(rates, month < start ? start : month).join() !== amountsKop.join()) rates = withRate(rates, month < start ? start : month, amountsKop);
    const updated = await uniqueName(() => Tenant.updateOne({ _id: id, version }, { $set: { rates, ...(name && { name }) }, $inc: { version: 1 } }).exec());
    if (!updated.modifiedCount) throw conflict();
    return { id };
}

/** Only a tenant who never paid can be removed outright; anyone else keeps their history and ends the lease. */
export async function deleteTenant(id: string) {
    assertId(id);
    await withTransaction(async (session) => {
        const tenant = await Tenant.findOneAndDelete({ _id: id }, { session }).lean();
        if (!tenant) throw notFound();
        if (await BooksLedger.exists({ kind: "rent", tenantId: tenant._id }).session(session)) {
            throw new RepairError(409, "conflict", "Є прийняті платежі. Завершіть оренду замість видалення.");
        }
    });
    return { deleted: true };
}

export async function payRent(id: string, { month, amountKop, account }: z.output<typeof tenantPayment>, actor: Actor, now = new Date()) {
    assertId(id);
    // Bank money counts only once an administrator has seen it arrive, as for repairs.
    if (account === "bank" && actor.role !== "admin") throw new RepairError(403, "forbidden", "Переказ на банк фіксує лише адміністратор після зарахування.");
    if (month > nextMonth(currentMonth(now))) throw new RepairError(409, "wrong_state", "Оплату можна прийняти щонайбільше за наступний місяць.");
    const posted = await withTransaction(async (session) => {
        // Writing the tenant first serialises concurrent payments, so a month cannot be paid twice.
        const tenant = await Tenant.findOneAndUpdate({ _id: id }, { $inc: { version: 1 } }, { session, new: true }).lean();
        if (!tenant) throw notFound();
        const dueKop = sumKop(rateFor(tenant.rates, month));
        const [paid] = await BooksLedger.aggregate<{ total: number }>([
            { $match: { kind: "rent", tenantId: tenant._id, month } },
            { $group: { _id: null, total: { $sum: "$amountKop" } } },
        ]).session(session);
        const left = dueKop - (paid?.total ?? 0);
        if (amountKop > left) throw new RepairError(409, "wrong_state", left > 0 ? "Сума перевищує залишок за цей місяць." : "За цей місяць нічого не очікується.");
        const [entry] = await BooksLedger.create([{
            kind: "rent", account, amountKop, tenantId: tenant._id, month, note: `Оренда · ${tenant.name} · ${monthLabel(month)}`,
            by: actor.name || actor.phone, byPhone: actor.phone, at: now,
        }], { session });
        return { id: String(entry._id) };
    });
    await logAudit({ action: "books.rent", entityType: "system", entityId: posted.id, userId: actor.phone, userName: actor.name, userPhone: actor.phone, details: { tenantId: id, month, amountKop, account } });
    return posted;
}
