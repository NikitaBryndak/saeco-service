import mongoose from "mongoose";
import { PUBLIC_EVENT_LABELS, type RepairStatus } from "@/config/repair";
import { logAudit } from "@/lib/audit";
import { type Actor } from "@/lib/guards";
import { connectToDatabase, withTransaction } from "@/lib/mongodb";
import { RepairError } from "@/lib/repair/service";
import BooksCase, { type IBooksCase } from "@/models/booksCase";
import BooksLedger, { type IBooksLedger } from "@/models/booksLedger";
import JobEvent from "@/models/jobEvent";
import ServiceJob, { type IServiceJob } from "@/models/serviceJob";
import { isKop } from "@/shared/money";
import { parseKyivMinute } from "./dates";
import type { ExpenseCommand, JobCommand } from "./schemas";
import type { BooksJob, BooksSummary } from "./types";

export const BOOKS_STATES = ["ready", "paid", "closed"] as const;
export const BOOKS_JOB_FIELDS = {
    number: 1, version: 1, status: 1, clientName: 1, clientPhone: 1, device: 1, accessories: 1, readyAt: 1, closedAt: 1,
    "quote.version": 1, "quote.approvedVersion": 1, "quote.totalKop": 1, "quote.clientNote": 1, "quote.lines": 1,
    "repairWriteup.totalKop": 1, "repairWriteup.lines": 1,
} as const;
export type BooksJobDoc = Pick<IServiceJob, keyof typeof BOOKS_JOB_FIELDS & keyof IServiceJob | "quote" | "repairWriteup"> & { _id: mongoose.Types.ObjectId };

export function capabilities(actor: Actor): BooksSummary["capabilities"] {
    return { confirmBank: actor.role === "admin", handover: actor.role === "admin" };
}

export function checkBooks(actor: Actor) {
    if (actor.role !== "admin" && !actor.scopes.includes("books")) throw new RepairError(403, "forbidden", "Недостатньо прав для роботи з розрахунками.");
}

const notFound = () => new RepairError(404, "not_found", "Заявку для розрахунку не знайдено.");
const conflict = () => new RepairError(409, "conflict", "Заявку щойно змінено. Перевірте актуальний стан і повторіть дію.");
const wrong = (message: string) => new RepairError(409, "wrong_state", message);

function approvedQuote(job: BooksJobDoc) {
    return job.quote && job.quote.approvedVersion === job.quote.version ? job.quote : null;
}

function finalAmount(job: BooksJobDoc) {
    const amount = job.repairWriteup?.totalKop ?? approvedQuote(job)?.totalKop;
    return isKop(amount) && amount >= 0 ? amount : null;
}

// Mongo counterpart of finalAmount for the queue and completed amount report.
export const FINAL_AMOUNT = {
    $ifNull: ["$repairWriteup.totalKop", { $cond: [{ $eq: ["$quote.approvedVersion", "$quote.version"] }, "$quote.totalKop", null] }],
};

export function presentJob(job: BooksJobDoc, record?: IBooksCase | null): BooksJob {
    const quote = approvedQuote(job);
    const writeup = job.repairWriteup;
    const { contact, payment, handover } = record ?? {};
    return {
        id: job._id.toString(), number: job.number, version: job.version, status: job.status as BooksJob["status"],
        clientName: job.clientName, clientPhone: job.clientPhone, device: job.device, accessories: job.accessories,
        amountKop: payment?.amountKop ?? finalAmount(job),
        basis: writeup ? { kind: "writeup" } : quote ? { kind: "quote", version: quote.version } : null,
        receiptLines: writeup?.lines.map(({ title, qty, unitPriceKop }) => ({ title, qty, unitPriceKop }))
            ?? quote?.lines.map(({ label, quantity, unitKop }) => ({ title: label, qty: quantity, unitPriceKop: unitKop })) ?? [],
        ...(!writeup && quote?.clientNote ? { warrantyNote: quote.clientNote } : {}),
        readyAt: job.readyAt?.toISOString(), closedAt: job.closedAt?.toISOString(),
        contact: contact ? { ...contact, at: contact.at.toISOString(), appointmentAt: contact.appointmentAt?.toISOString() } : undefined,
        payment: payment ? { ...payment, recordedAt: payment.recordedAt.toISOString(), confirmedAt: payment.confirmedAt?.toISOString() } : undefined,
        handover: handover ? { ...handover, at: handover.at.toISOString() } : undefined,
    };
}

interface Change {
    status: RepairStatus;
    event: { kind: string; text: string; data?: Record<string, unknown> };
    jobFields?: { paidAt?: Date; closedAt?: Date; handoverNote?: string };
    caseFields?: Omit<IBooksCase, "_id">;
    clearPayment?: boolean;
    ledger?: IBooksLedger;
}

function mutation(job: BooksJobDoc, record: IBooksCase | null, input: JobCommand, actor: Actor, now: Date): Change {
    const by = actor.name || actor.phone;
    const amountKop = finalAmount(job);
    const payment = record?.payment;
    const status = job.status;
    const ready = () => {
        if (status !== "ready" || amountKop === null) throw wrong("Ремонт має бути готовий із затвердженою сумою.");
        return amountKop;
    };
    const unpaid = () => {
        const due = ready();
        if (payment) throw wrong("Оплату вже зареєстровано для цієї заявки.");
        return due;
    };
    const pending = () => {
        ready();
        if (payment?.method !== "bank" || payment.confirmedAt) throw wrong("Для заявки немає переказу на звірці.");
        return payment;
    };
    const mismatch = () => wrong("Отримана сума не збігається із затвердженою сумою до сплати.");
    const confirmed = (paid: NonNullable<IBooksCase["payment"]>): Change => ({
        status: paid.method === "no_charge" ? "paid" : "closed",
        jobFields: paid.method === "no_charge" ? { paidAt: now } : { paidAt: now, closedAt: now },
        caseFields: { payment: { ...paid, confirmedAt: now, confirmedBy: by } },
        event: { kind: "mark_paid", text: PUBLIC_EVENT_LABELS.mark_paid, data: { method: paid.method, amountKop: paid.amountKop } },
        ledger: paid.method === "no_charge" ? undefined : {
            kind: "payment", account: paid.method, amountKop: paid.amountKop, jobId: job._id, jobNumber: job.number,
            reference: paid.method === "bank" ? paid.statementReference : paid.reference, at: now, by, byPhone: actor.phone,
        },
    });

    switch (input.action) {
        case "contact": {
            if (status === "ready") ready();
            else if (status !== "paid") throw wrong("Заявку вже закрито.");
            const appointmentAt = input.appointment ? parseKyivMinute(input.appointment) ?? undefined : undefined;
            if (appointmentAt && appointmentAt.getTime() <= now.getTime() && appointmentAt.getTime() !== record?.contact?.appointmentAt?.getTime()) {
                throw new RepairError(400, "past_appointment", "Новий час видачі має бути в майбутньому.");
            }
            const contact = { outcome: input.outcome, appointmentAt, note: input.note, at: now, by };
            return { status, caseFields: { contact }, event: { kind: "pickup_contact", text: "Записано результат контакту", data: { outcome: input.outcome, ...(appointmentAt ? { appointmentAt } : {}), ...(input.note ? { note: input.note } : {}) } } };
        }
        case "cash": {
            if (unpaid() !== input.amountKop) throw mismatch();
            return confirmed({ method: "cash", amountKop: input.amountKop, reference: input.reference, recordedAt: now, recordedBy: by });
        }
        case "bank": {
            const due = unpaid();
            if (due === 0) throw wrong("Оплата не потрібна: зафіксуйте розрахунок без оплати.");
            return {
                status, caseFields: { payment: { method: "bank", amountKop: due, reference: input.reference, recordedAt: now, recordedBy: by } },
                event: { kind: "bank_pending", text: "Переказ зареєстровано на звірку", data: { amountKop: due, ...(input.reference ? { reference: input.reference } : {}) } },
            };
        }
        case "confirm_bank": {
            const paid = pending();
            if (paid.amountKop !== input.amountKop || amountKop !== input.amountKop) throw mismatch();
            return confirmed({ ...paid, statementReference: input.statementReference });
        }
        case "reject_bank":
            pending();
            return { status, clearPayment: true, event: { kind: "bank_rejected", text: "Переказ не зараховано", data: { reason: input.reason } } };
        case "no_charge":
            if (unpaid() !== 0) throw wrong("У заявки є сума до сплати.");
            return confirmed({ method: "no_charge", amountKop: 0, recordedAt: now, recordedBy: by });
        case "handover": {
            if (status !== "paid" || !payment?.confirmedAt || record?.handover || input.physicallyHandedOver !== true) {
                throw wrong("Видачу можна оформити лише після підтвердженого розрахунку та фактичної передачі.");
            }
            return {
                status: "closed", jobFields: { closedAt: now, handoverNote: input.note },
                caseFields: { handover: { recipient: input.recipient, note: input.note, at: now, by } },
                event: { kind: "close", text: PUBLIC_EVENT_LABELS.close, data: { recipient: input.recipient } },
            };
        }
    }
}

export async function updateBooksJob(id: string, input: JobCommand, actor: Actor, now = new Date()): Promise<BooksJob> {
    checkBooks(actor);
    const access = capabilities(actor);
    if (((input.action === "confirm_bank" || input.action === "reject_bank") && !access.confirmBank) || (input.action === "handover" && !access.handover)) {
        throw new RepairError(403, "forbidden", "Ця дія доступна лише адміністратору.");
    }
    if (!mongoose.isObjectIdOrHexString(id)) throw notFound();
    await connectToDatabase();
    if (input.action === "confirm_bank") await BooksLedger.init();
    try {
        const committed = await withTransaction(async (session) => {
            const job = await ServiceJob.findOne({ _id: id, cancellation: null, status: { $in: BOOKS_STATES } }, BOOKS_JOB_FIELDS).session(session).lean();
            if (!job) throw notFound();
            if (job.version !== input.version) throw conflict();
            const record = await BooksCase.findById(id).session(session).lean();
            const plan = mutation(job, record, input, actor, now);
            const updated = await ServiceJob.findOneAndUpdate(
                { _id: job._id, cancellation: null, status: job.status, version: job.version },
                { $inc: { version: 1 }, $set: { status: plan.status, ...plan.jobFields } },
                { new: true, session, projection: BOOKS_JOB_FIELDS },
            ).lean();
            if (!updated) throw conflict();
            const nextRecord = await BooksCase.findByIdAndUpdate(job._id,
                plan.clearPayment ? { $unset: { payment: 1 } } : { $set: plan.caseFields },
                { new: true, upsert: !plan.clearPayment, session, runValidators: true },
            ).lean();
            const { kind, text, data } = plan.event;
            if (plan.ledger) await BooksLedger.create([plan.ledger], { session });
            await JobEvent.create([{
                jobId: job._id, number: job.number, at: now, kind, fromStatus: job.status, toStatus: plan.status, text,
                byPhone: actor.phone, byName: actor.name, byRole: actor.role,
                publicLabel: plan.caseFields?.payment?.method === "no_charge" ? "Розрахунок завершено без оплати" : PUBLIC_EVENT_LABELS[kind] ?? null,
                data,
            }], { session });
            return { job: presentJob(updated, nextRecord), kind, data };
        });
        await logAudit({ action: `books.${committed.kind}`, entityType: "repair-job", entityId: id, userId: actor.phone, userName: actor.name, userPhone: actor.phone, details: committed.data });
        return committed.job;
    } catch (error) {
        if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
            if (input.action === "confirm_bank" && error.keyPattern?.reference) throw wrong("Цей рядок виписки вже зараховано для іншої заявки.");
            throw conflict();
        }
        throw error;
    }
}

export async function recordCashIncome(input: { amountKop: number; note: string }, actor: Actor, now = new Date()) {
    await connectToDatabase();
    const entry = await BooksLedger.create({ ...input, kind: "income", account: "cash", by: actor.name || actor.phone, byPhone: actor.phone, at: now });
    await logAudit({ action: "books.income", entityType: "system", entityId: entry._id.toString(), userId: actor.phone, userName: actor.name, userPhone: actor.phone, details: input });
}

export async function recordExpense(input: ExpenseCommand, actor: Actor, now = new Date()) {
    if (input.account !== "cash" || !actor.scopes.includes("cash-operations")) checkBooks(actor);
    await connectToDatabase();
    const entry = await BooksLedger.create({ ...input, kind: "expense", by: actor.name || actor.phone, byPhone: actor.phone, at: now });
    const id = entry._id.toString();
    await logAudit({ action: "books.expense", entityType: "system", entityId: id, userId: actor.phone, userName: actor.name, userPhone: actor.phone, details: input });
    return { id };
}
