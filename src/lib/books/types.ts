import type { RepairStatus } from "@/config/repair";

export const BOOKS_QUEUES = ["contact", "bank", "pickup", "archive"] as const;
export type BooksQueue = (typeof BOOKS_QUEUES)[number];

export const PAYMENT_ACCOUNTS = ["cash", "bank"] as const;
export type PaymentAccount = (typeof PAYMENT_ACCOUNTS)[number];
export const BOOKS_ACCOUNTS = [...PAYMENT_ACCOUNTS, "withdrawal"] as const;
export type BooksAccount = (typeof BOOKS_ACCOUNTS)[number];
export const ACCOUNT_LABELS: Record<BooksAccount, string> = { cash: "Готівка", bank: "Банк", withdrawal: "Виємка" };

export const EXPENSE_CATEGORIES = ["parts", "payroll", "tax", "other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const EXPENSE_LABELS: Record<ExpenseCategory, string> = { parts: "Запчастини", payroll: "Зарплати", tax: "Податки", other: "Інші витрати" };

export const CONTACT_OUTCOMES = ["reached", "no_answer", "call_back"] as const;
export type ContactOutcome = (typeof CONTACT_OUTCOMES)[number];
export const CONTACT_LABELS: Record<ContactOutcome, string> = { reached: "Домовилися", no_answer: "Не відповіли", call_back: "Передзвонити" };

export interface BooksJob {
    id: string;
    number: string;
    version: number;
    status: RepairStatus;
    clientName: string;
    clientPhone: string;
    device: { brand: string; model: string; serial: string };
    accessories: string[];
    amountKop: number | null;
    basis: { kind: "writeup" } | { kind: "quote"; version: number } | null;
    receiptLines: { title: string; qty: number; unitPriceKop: number }[];
    warrantyNote?: string;
    readyAt?: string;
    closedAt?: string;
    contact?: { outcome: ContactOutcome; note?: string; appointmentAt?: string; at: string; by: string };
    payment?: {
        method: PaymentAccount | "no_charge";
        amountKop: number;
        reference?: string;
        recordedAt: string;
        recordedBy: string;
        confirmedAt?: string;
        confirmedBy?: string;
        statementReference?: string;
    };
    handover?: { recipient: string; note?: string; at: string; by: string };
}

export interface BooksSummary {
    cashBalanceKop?: number;
    counts: Record<BooksQueue, number>;
    items: BooksJob[];
    total: number;
    limit: number;
    capabilities: { confirmBank: boolean; handover: boolean };
}

export interface LedgerRow {
    id: string;
    kind: "payment" | "expense" | "collection_out" | "collection_in";
    account: BooksAccount;
    amountKop: number;
    category?: ExpenseCategory;
    note?: string;
    reference?: string;
    jobNumber?: string;
    by: string;
    at: string;
}

export interface BooksReport {
    from: string;
    to: string;
    accounts: Record<BooksAccount, { revenueKop: number; expenseKop: number; balanceKop: number; collectedInKop: number; collectedOutKop: number }>;
    categories: Record<ExpenseCategory, number>;
    revenueKop: number;
    expenseKop: number;
    pendingBankKop: number;
    received: number;
    inWork: number;
    completed: number;
    completedKop: number;
    issued: number;
    paid: number;
    averageCheckKop: number | null;
    entries: LedgerRow[];
    total: number;
    limit: number;
}
