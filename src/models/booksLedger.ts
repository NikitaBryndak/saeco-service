import mongoose, { Schema } from "mongoose";
import { BOOKS_ACCOUNTS, EXPENSE_CATEGORIES, LEDGER_KINDS, type BooksAccount, type ExpenseCategory, type LedgerKind } from "@/lib/books/types";

export interface IBooksLedger {
    kind: LedgerKind;
    account: BooksAccount;
    amountKop: number;
    category?: ExpenseCategory;
    note?: string;
    reference?: string;
    jobId?: mongoose.Types.ObjectId;
    jobNumber?: string;
    /** Rent payments: who paid and for which month ("YYYY-MM"). */
    tenantId?: mongoose.Types.ObjectId;
    month?: string;
    byPhone: string;
    by: string;
    at: Date;
}

/** Confirmed cash movements only. Pending transfers live on BooksCase and never contribute to balances. */
const booksLedgerSchema = new Schema<IBooksLedger>({
    kind: { type: String, enum: LEDGER_KINDS, required: true, immutable: true },
    account: { type: String, enum: BOOKS_ACCOUNTS, required: true, immutable: true },
    amountKop: { type: Number, min: 1, validate: Number.isSafeInteger, required: true, immutable: true },
    category: { type: String, enum: EXPENSE_CATEGORIES, immutable: true },
    note: { type: String, immutable: true },
    reference: { type: String, immutable: true },
    jobId: { type: Schema.Types.ObjectId, ref: "ServiceJob", immutable: true },
    jobNumber: { type: String, immutable: true },
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant", immutable: true },
    month: { type: String, immutable: true },
    byPhone: { type: String, required: true, immutable: true },
    by: { type: String, required: true, immutable: true },
    at: { type: Date, required: true, immutable: true },
});

booksLedgerSchema.index({ at: -1, _id: -1 });
booksLedgerSchema.index({ jobId: 1 }, { unique: true, partialFilterExpression: { kind: "payment" } });
booksLedgerSchema.index({ reference: 1 }, { unique: true, partialFilterExpression: { kind: "payment", account: "bank" } });
booksLedgerSchema.index({ tenantId: 1, month: 1 }, { partialFilterExpression: { kind: "rent" } });

const BooksLedger = (mongoose.models.BooksLedger as mongoose.Model<IBooksLedger>) || mongoose.model<IBooksLedger>("BooksLedger", booksLedgerSchema);
export default BooksLedger;
