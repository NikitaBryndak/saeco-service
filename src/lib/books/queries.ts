import type { ClientSession, PipelineStage } from "mongoose";
import { MASTER_ACTIVE_STATUSES } from "@/config/repair";
import { type Actor } from "@/lib/guards";
import { connectToDatabase, withTransaction } from "@/lib/mongodb";
import { RepairError } from "@/lib/repair/service";
import BooksCase, { type IBooksCase } from "@/models/booksCase";
import BooksLedger from "@/models/booksLedger";
import ServiceJob from "@/models/serviceJob";
import { reportBounds, reportDays } from "./dates";
import { BOOKS_JOB_FIELDS, BOOKS_STATES, FINAL_AMOUNT, capabilities, checkBooks, presentJob, type BooksJobDoc } from "./service";
import { isOutflow, type BooksAccount, type BooksQueue, type BooksReport, type BooksSummary, type CashBook, type ExpenseCategory, type LedgerRow } from "./types";

const PAGE_LIMIT = 25;
const cases: PipelineStage.FacetPipelineStage[] = [
    { $lookup: { from: BooksCase.collection.name, localField: "_id", foreignField: "_id", as: "books" } },
    { $set: { books: { $first: "$books" } } },
];
export async function cashBalance(session?: ClientSession) {
    await connectToDatabase();
    const [row] = await BooksLedger.aggregate<{ total: number }>([
        { $match: { account: "cash" } },
        { $group: { _id: null, total: { $sum: { $cond: [{ $in: ["$kind", ["expense", "collection_out"]] }, { $multiply: ["$amountKop", -1] }, "$amountKop"] } } } },
    ]).session(session ?? null);
    return row?.total ?? 0;
}

const pendingBank = { "books.payment.method": "bank", "books.payment.confirmedAt": null };
const ledgerRow = { _id: 0, id: { $toString: "$_id" }, kind: 1, account: 1, amountKop: 1, category: 1, note: 1, reference: 1, by: 1, at: 1, jobNumber: 1 } as const;

/** The office cash register: its balance and every cash movement, newest first. */
export async function cashBook(page: number): Promise<CashBook> {
    await connectToDatabase();
    const [cashBalanceKop, entries, total] = await Promise.all([
        cashBalance(),
        BooksLedger.aggregate<LedgerRow>([{ $match: { account: "cash" } }, { $sort: { at: -1, _id: -1 } }, { $skip: (page - 1) * PAGE_LIMIT }, { $limit: PAGE_LIMIT }, { $project: ledgerRow }]),
        BooksLedger.countDocuments({ account: "cash" }),
    ]);
    return { cashBalanceKop, entries, total, limit: PAGE_LIMIT };
}

export async function booksQueue(actor: Actor, query: { tab: BooksQueue | "active" | "transfers"; q: string; page: number }): Promise<BooksSummary> {
    checkBooks(actor);
    await connectToDatabase();
    if (query.tab === "transfers" && !capabilities(actor).confirmBank) throw new RepairError(403, "forbidden", "Звірка переказів доступна лише адміністратору.");
    const cashBalanceKop = query.tab === "active" || query.tab === "archive" ? await cashBalance() : undefined;
    if (query.tab === "active" || query.tab === "transfers") {
        const rows = await ServiceJob.aggregate<BooksJobDoc & { books?: IBooksCase }>([
            { $match: { status: query.tab === "active" ? { $ne: "closed" } : { $in: BOOKS_STATES }, cancellation: null } },
            { $sort: { createdAt: -1, _id: -1 } },
            { $project: BOOKS_JOB_FIELDS },
            ...cases,
            ...(query.tab === "transfers" ? [{ $match: { "books.payment.method": "bank" } }] : []),
        ]);
        const items = rows.map((row) => row.status === "ready" || row.status === "paid" || row.status === "closed"
            ? presentJob(row, row.books)
            : presentJob({ ...row, quote: null, repairWriteup: undefined }));
        return { items, cashBalanceKop, total: items.length, limit: items.length, capabilities: capabilities(actor), counts: { contact: 0, bank: 0, pickup: 0, archive: 0 } };
    }
    const escaped = query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const q = escaped ? new RegExp(escaped, "i") : null;
    const digits = /^[+\d().\s-]+$/.test(query.q) ? query.q.replace(/\D/g, "") : "";
    const phone = digits.length >= 4 ? new RegExp(digits) : null;
    const tabFilter: PipelineStage.FacetPipelineStage[] = [{ $match: { queue: query.tab, ...(q ? { $or: [{ number: q }, { "device.serial": q }, ...(phone ? [{ clientPhone: phone }] : [])] } : {}) } }];
    const [facet] = await ServiceJob.aggregate<{
        items: (BooksJobDoc & { books?: IBooksCase })[];
        totals: { total: number }[];
        counts: { _id: BooksQueue; count: number }[];
    }>([
        { $match: { status: { $in: BOOKS_STATES }, cancellation: null } },
        { $project: { ...BOOKS_JOB_FIELDS, amount: FINAL_AMOUNT } },
        { $match: { $or: [{ status: { $ne: "ready" } }, { amount: { $gte: 0 } }] } },
        ...cases,
        { $set: { queue: { $switch: { branches: [
            { case: { $eq: ["$status", "closed"] }, then: "archive" },
            { case: { $eq: ["$status", "paid"] }, then: "pickup" },
            { case: { $eq: ["$books.payment.method", "bank"] }, then: "bank" },
        ], default: "contact" } } } },
        { $facet: {
            items: [...tabFilter, { $sort: query.tab === "archive" ? { closedAt: -1, _id: -1 } : { readyAt: 1, _id: 1 } }, { $skip: (query.page - 1) * PAGE_LIMIT }, { $limit: PAGE_LIMIT }],
            totals: [...tabFilter, { $count: "total" }],
            counts: [{ $group: { _id: "$queue", count: { $sum: 1 } } }],
        } },
    ]);
    const counts = { contact: 0, bank: 0, pickup: 0, archive: 0 };
    for (const row of facet.counts) counts[row._id] = row.count;
    return { counts, cashBalanceKop, items: facet.items.map((row) => presentJob(row, row.books)), total: facet.totals[0]?.total ?? 0, limit: PAGE_LIMIT, capabilities: capabilities(actor) };
}

type Totals = { _id: { kind: LedgerRow["kind"]; account: BooksAccount; category: ExpenseCategory | null }; amountKop: number; count: number };
const sumLedger = { $group: { _id: { kind: "$kind", account: "$account", category: "$category" }, amountKop: { $sum: "$amountKop" }, count: { $sum: 1 } } };

export async function booksReport(actor: Actor, query: { from?: string; to?: string; account?: BooksAccount; kind?: "expense"; page: number; summaryOnly?: boolean }, now = new Date()): Promise<BooksReport> {
    if (!query.summaryOnly || !actor.scopes.includes("finance-analytics")) checkBooks(actor);
    const days = reportDays(now, query.from, query.to);
    const bounds = reportBounds(days.from, days.to);
    if (!bounds) throw new RepairError(400, "invalid_period", "Вкажіть дійсний період: початок не може бути після кінця.");
    await connectToDatabase();
    const { start, end } = bounds;
    const period = { $gte: start, $lt: end };
    const journalFilter = { at: period, ...(query.account && { account: query.account }), ...(query.kind && { kind: query.kind }) };
    // Read one snapshot: a concurrently confirmed bank payment must not appear in both revenue and pending.
    const { ledger, jobs, pending } = await withTransaction(async (session) => {
        const [ledger] = await BooksLedger.aggregate<{ period: Totals[]; balance: Totals[]; entries: LedgerRow[]; count: { total: number }[] }>([
            { $match: { at: { $lt: end } } },
            { $sort: { at: -1, _id: -1 } },
            { $facet: {
                period: [{ $match: { at: period } }, sumLedger],
                balance: [sumLedger],
                entries: [{ $match: query.summaryOnly ? { _id: null } : journalFilter }, { $skip: (query.page - 1) * PAGE_LIMIT }, { $limit: PAGE_LIMIT }, { $project: ledgerRow }],
                count: [{ $match: journalFilter }, { $count: "total" }],
            } },
        ]).session(session);
        const [jobs] = await ServiceJob.aggregate<{ received: { count: number }[]; inWork: { count: number }[]; completed: { count: number; amountKop: number }[]; issued: { count: number }[] }>([
            { $facet: {
                received: [{ $match: { receivedAt: period } }, { $count: "count" }],
                inWork: [{ $match: { cancellation: null, assignedMaster: { $ne: null }, status: { $in: MASTER_ACTIVE_STATUSES } } }, { $count: "count" }],
                completed: [{ $match: { cancellation: null, readyAt: period, status: { $in: BOOKS_STATES } } }, { $group: { _id: null, count: { $sum: 1 }, amountKop: { $sum: FINAL_AMOUNT } } }],
                issued: [{ $match: { status: "closed", closedAt: period } }, ...cases, { $match: { "books.handover.at": { $exists: true } } }, { $count: "count" }],
            } },
        ]).session(session);
        const [pending] = await ServiceJob.aggregate<{ amountKop: number }>([
            { $match: { status: "ready", cancellation: null } },
            ...cases,
            { $match: pendingBank },
            { $group: { _id: null, amountKop: { $sum: "$books.payment.amountKop" } } },
        ]).session(session);
        return { ledger, jobs, pending };
    });
    const emptyAccount = () => ({ revenueKop: 0, expenseKop: 0, balanceKop: 0, collectedInKop: 0, collectedOutKop: 0 });
    const accounts = { cash: emptyAccount(), bank: emptyAccount(), withdrawal: emptyAccount() };
    const categories = { parts: 0, payroll: 0, tax: 0, other: 0 };
    let revenueKop = 0, expenseKop = 0, repairKop = 0, paid = 0;
    for (const row of ledger.period) {
        const { account, kind, category } = row._id;
        if (kind === "payment" || kind === "rent" || kind === "income") {
            accounts[account].revenueKop += row.amountKop;
            revenueKop += row.amountKop;
            if (kind === "payment") {
                repairKop += row.amountKop;
                paid += row.count;
            }
        } else if (kind === "collection_in") {
            accounts[account].collectedInKop += row.amountKop;
        } else if (kind === "collection_out") {
            accounts[account].collectedOutKop += row.amountKop;
        } else {
            accounts[account].expenseKop += row.amountKop;
            expenseKop += row.amountKop;
            if (category) categories[category] += row.amountKop;
        }
    }
    for (const row of ledger.balance) accounts[row._id.account].balanceKop += isOutflow(row._id.kind) ? -row.amountKop : row.amountKop;
    return {
        ...days, accounts, categories, revenueKop, expenseKop, paid, pendingBankKop: pending?.amountKop ?? 0,
        received: jobs.received[0]?.count ?? 0, inWork: jobs.inWork[0]?.count ?? 0, completed: jobs.completed[0]?.count ?? 0,
        completedKop: jobs.completed[0]?.amountKop ?? 0, issued: jobs.issued[0]?.count ?? 0,
        averageCheckKop: paid ? Math.round(repairKop / paid) : null, entries: ledger.entries, total: ledger.count[0]?.total ?? 0, limit: PAGE_LIMIT,
    };
}
