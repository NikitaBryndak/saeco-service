import { connectToDatabase } from "@/lib/mongodb";
import { listTenants } from "@/lib/tenants/service";
import BooksCase, { type IBooksCase } from "@/models/booksCase";
import ServiceJob from "@/models/serviceJob";
import { BOOKS_JOB_FIELDS, FINAL_AMOUNT, presentJob, type BooksJobDoc } from "./service";
import type { Debtors } from "./types";

/** Who owes money: finished repairs not yet paid for, and rent for months that are over. */
export async function debtors(now = new Date()): Promise<Debtors> {
    await connectToDatabase();
    const [rows, tenants] = await Promise.all([
        ServiceJob.aggregate<BooksJobDoc & { books?: IBooksCase }>([
            { $match: { status: "ready", cancellation: null } },
            { $sort: { readyAt: 1, _id: 1 } },
            { $project: { ...BOOKS_JOB_FIELDS, amount: FINAL_AMOUNT } },
            { $match: { amount: { $gt: 0 } } },
            { $lookup: { from: BooksCase.collection.name, localField: "_id", foreignField: "_id", as: "books" } },
            { $set: { books: { $first: "$books" } } },
        ]),
        listTenants(now),
    ]);
    const repairs = rows.map((row) => presentJob(row, row.books));
    const rent = tenants.items.flatMap(({ id, name, months }) => {
        const owed = months.filter((entry) => entry.month < tenants.month && entry.dueKop > entry.paidKop)
            .map((entry) => ({ month: entry.month, amountKop: entry.dueKop - entry.paidKop }));
        return owed.length ? [{ id, name, months: owed, amountKop: owed.reduce((sum, entry) => sum + entry.amountKop, 0) }] : [];
    });
    return { repairs, rent };
}
