import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as queueGet } from "@/app/api/books/route";
import { POST as jobPost } from "@/app/api/books/jobs/[id]/route";
import { GET as ledgerGet, POST as expensePost } from "@/app/api/books/ledger/route";
import { GET as cashGet, POST as cashPost } from "@/app/api/books/cash/route";
import { GET as analyticsGet } from "@/app/api/books/analytics/route";
import { GET as collectionsGet, PATCH as collectionsConfirm, POST as collectionsRequest } from "@/app/api/books/collections/route";
import { booksReport } from "@/lib/books/queries";
import { recordExpense, updateBooksJob } from "@/lib/books/service";
import BooksCase from "@/models/booksCase";
import BooksLedger from "@/models/booksLedger";
import JobEvent from "@/models/jobEvent";
import ServiceJob from "@/models/serviceJob";
import { actorOf, jsonRequest, makeCast, makeUser, params, signInAs, type TestUser } from "../helpers";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));

let cast: { admin: TestUser; manager: TestUser; master: TestUser; client: TestUser };
let accountant: TestUser;
let serial: number;
beforeEach(async () => {
    cast = await makeCast();
    accountant = await makeUser("+380670000080", "accountant", "Бухгалтер Ірина");
    serial = 0;
});

const amountKop = 246_000;

async function ready(overrides: Record<string, unknown> = {}) {
    const n = ++serial;
    const now = new Date();
    const job = await ServiceJob.create({
        number: `R-${1000 + n}`, publicToken: n.toString(16).padStart(32, "0"), clientPhone: cast.client.phoneNumber, clientName: cast.client.name,
        status: "ready", readyAt: now, receivedAt: now, description: "Не подає воду", device: { brand: "Saeco", model: "Lirika", serial: `SL-${n}` },
        repairWriteup: { from: "diagnosing", totalKop: amountKop, discountKop: 0, lines: [{ kind: "work", title: "Заміна клапана", qty: 1, unitPriceKop: amountKop }] },
        ...overrides,
    });
    return { id: String(job._id), number: job.number };
}

const mutate = (id: string, input: unknown, headers?: Record<string, string>) => jobPost(jsonRequest(`/api/books/jobs/${id}`, "POST", input, headers), params({ id }));
const handover = { action: "handover", recipient: "Марія", physicallyHandedOver: true } as const;

async function queue(tab: string, q?: string) {
    const res = await queueGet(jsonRequest(`/api/books?${new URLSearchParams({ tab, ...(q ? { q } : {}) })}`, "GET"));
    expect(res.status).toBe(200);
    return res.json();
}

describe("Books", () => {
    it("moves GR into VK only after finance confirms the director's request", async () => {
        const path = "/api/books/collections";
        const job = await ready();
        await signInAs(accountant);
        expect((await mutate(job.id, { action: "cash", version: 0, amountKop })).status).toBe(200);
        const request = () => collectionsRequest(jsonRequest(path, "POST", { amountKop: 500 }));
        expect((await request()).status).toBe(403);
        await signInAs(await makeUser("+380670000081", "director", "Директор"));
        expect((await request()).status).toBe(201);
        const { items: [pending] } = await (await collectionsGet(jsonRequest(path, "GET"))).json();
        const confirm = () => collectionsConfirm(jsonRequest(path, "PATCH", { id: pending.id }));
        expect((await confirm()).status).toBe(403);
        expect(await BooksLedger.countDocuments()).toBe(1);
        await signInAs(accountant);
        expect((await queue("active")).cashBalanceKop).toBe(amountKop);
        expect((await confirm()).status).toBe(200);
        expect((await confirm()).status).toBe(409);
        expect((await queue("active")).cashBalanceKop).toBe(amountKop - 500);
        const report = await booksReport(await actorOf(cast.admin), { page: 1 });
        expect(report).toMatchObject({ revenueKop: amountKop, expenseKop: 0, accounts: { cash: { collectedOutKop: 500 }, withdrawal: { balanceKop: 500, collectedInKop: 500 }, bank: { balanceKop: 0 } } });
        expect(await BooksLedger.countDocuments({ reference: pending.id })).toBe(2);
    });

    it("lets an admin confirm their own collection request only once", async () => {
        const job = await ready();
        await signInAs(cast.admin);
        expect((await mutate(job.id, { action: "cash", version: 0, amountKop })).status).toBe(200);
        const path = "/api/books/collections";
        expect((await collectionsRequest(jsonRequest(path, "POST", { amountKop: 500 }))).status).toBe(201);
        const { items: [pending] } = await (await collectionsGet(jsonRequest(path, "GET"))).json();
        const confirm = () => collectionsConfirm(jsonRequest(path, "PATCH", { id: pending.id }));
        expect((await confirm()).status).toBe(200);
        expect((await confirm()).status).toBe(409);
        expect(await BooksLedger.countDocuments({ reference: pending.id })).toBe(2);
        expect((await expensePost(jsonRequest("/api/books/ledger", "POST", { account: "withdrawal", category: "parts", amountKop: 200, note: "Запчастини" }))).status).toBe(201);
        const report = await booksReport(await actorOf(cast.admin), { page: 1 });
        expect(report.accounts.withdrawal).toMatchObject({ balanceKop: 300, expenseKop: 200 });
        expect(report.accounts.cash.balanceKop).toBe(amountKop - 500);
        const expenses = await (await ledgerGet(jsonRequest("/api/books/ledger?kind=expense", "GET"))).json();
        expect(expenses.total).toBe(1);
        expect(expenses.entries).toMatchObject([{ kind: "expense", account: "withdrawal", amountKop: 200 }]);
    });

    it("lets finance deduct a predefined cash expense without touching bank funds", async () => {
        const path = "/api/books/cash";
        const deduct = (body: Record<string, unknown>) => cashPost(jsonRequest(path, "POST", body));
        await signInAs(cast.master);
        expect((await deduct({ category: "parts", amountKop: 500 })).status).toBe(403);
        await signInAs(accountant);
        expect((await deduct({ category: "parts", amountKop: 500, account: "bank" })).status).toBe(400);
        expect((await deduct({ category: "unknown", amountKop: 500 })).status).toBe(400);
        expect((await deduct({ category: "parts", amountKop: 0 })).status).toBe(400);
        expect((await deduct({ category: "parts", amountKop: 500 })).status).toBe(201);
        expect(await (await cashGet(jsonRequest(path, "GET"))).json()).toMatchObject({ cashBalanceKop: -500, total: 1 });
        expect((await queue("active")).cashBalanceKop).toBe(-500);
        expect(await BooksLedger.findOne().lean()).toMatchObject({ account: "cash", kind: "expense", category: "parts", note: "Запчастини", amountKop: 500 });
    });

    it("finds queued orders by international or formatted local customer phone", async () => {
        const { number } = await ready({ clientPhone: "+380681234567" });
        await ready({ clientPhone: "+380681234568" });
        await signInAs(accountant);
        for (const phone of ["+380681234567", "068 (123) 45-67"]) {
            expect((await queue("contact", phone)).items.map((item: { number: string }) => item.number)).toEqual([number]);
        }
        expect((await queue("contact", "+380681234569")).items).toEqual([]);
    });

    it("blocks other roles and cross-origin monetary writes", async () => {
        const { id } = await ready();
        await signInAs(null);
        expect((await queueGet(jsonRequest("/api/books", "GET"))).status).toBe(401);
        for (const user of [cast.manager, cast.master, cast.client]) {
            await signInAs(user);
            expect((await queueGet(jsonRequest("/api/books", "GET"))).status).toBe(403);
            expect((await mutate(id, { action: "cash", version: 0, amountKop })).status).toBe(403);
        }
        await signInAs(accountant);
        expect((await mutate(id, { action: "cash", version: 0, amountKop }, { origin: "https://different.example" })).status).toBe(403);
    });

    it("records contact, leaves bank transfer out of money until admin verification, then archives without physical pickup", async () => {
        const { id, number } = await ready();
        await signInAs(accountant);
        const item = (await queue("contact")).items[0];
        expect(item).toMatchObject({ number, amountKop, basis: { kind: "writeup" } });
        expect(item).not.toHaveProperty("publicToken");
        const contact = await mutate(id, { action: "contact", version: 0, outcome: "reached", appointment: "2100-01-03T15:15", note: "Після обіду" });
        expect(await contact.json()).toMatchObject({ contact: { outcome: "reached", appointmentAt: "2100-01-03T13:15:00.000Z" } });
        expect((await mutate(id, { action: "bank", version: 1, reference: "Переказ клієнта" })).status).toBe(200);
        expect((await queue("contact")).items).toHaveLength(0);
        expect((await queue("bank")).items[0]).toMatchObject({ status: "ready", payment: { method: "bank", amountKop } });
        expect((await ledgerGet(jsonRequest("/api/books/ledger", "GET"))).status).toBe(403);
        const confirm = { action: "confirm_bank", version: 2, amountKop, statementReference: "statement-41" };
        expect((await mutate(id, confirm)).status).toBe(403);
        expect((await queueGet(jsonRequest("/api/books?tab=transfers", "GET"))).status).toBe(403);
        await signInAs(cast.admin);
        expect((await queue("transfers")).items).toMatchObject([{ number, payment: { method: "bank" } }]);
        expect((await mutate(id, { ...handover, version: 2 })).status).toBe(409);
        expect((await mutate(id, { ...confirm, amountKop: amountKop - 1 })).status).toBe(409);
        expect((await mutate(id, { action: "confirm_bank", version: 2, amountKop })).status).toBe(200);
        expect((await mutate(id, { ...handover, version: 3 })).status).toBe(409);
        expect((await queue("transfers")).items).toMatchObject([{ number, status: "closed", payment: { method: "bank", amountKop } }]);
        await signInAs(accountant);
        const archived = (await queue("archive", "sl-1")).items[0];
        expect(archived).toMatchObject({ number, status: "closed" });
        expect(archived.handover).toBeUndefined();
        expect((await queue("active")).items).toHaveLength(0);
        expect((await queue("archive", "other-machine")).items).toHaveLength(0);
        expect((await queue("pickup")).items).toHaveLength(0);
        expect(await BooksLedger.findOne().lean()).toMatchObject({ account: "bank", amountKop, jobNumber: number });
        expect((await JobEvent.find({ number }).sort({ _id: 1 }).lean()).map((event) => event.kind)).toEqual(["pickup_contact", "bank_pending", "mark_paid"]);
    });

    it("supports approved legacy quotes, never a draft quote, and allows only one cash write in a race", async () => {
        const now = new Date();
        const quote = { version: 2, approvedVersion: 2, totalKop: 30_000, subtotalKop: 30_000, discountPercent: 0, discountKop: 0, issuedAt: now, validUntil: now, issuedBy: cast.manager.phoneNumber, issuedByName: cast.manager.name };
        const approved = await ready({ repairWriteup: undefined, quote });
        const draft = await ready({ repairWriteup: undefined, quote: { ...quote, approvedVersion: 1 } });
        await signInAs(accountant);
        expect((await queue("contact")).items.map((job: { id: string }) => job.id)).toEqual([approved.id]);
        const cash = { action: "cash", version: 0, amountKop: quote.totalKop } as const;
        expect((await mutate(draft.id, cash)).status).toBe(409);
        const actor = await actorOf(accountant);
        const results = await Promise.allSettled([
            updateBooksJob(approved.id, cash, actor),
            updateBooksJob(approved.id, cash, actor),
        ]);
        expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
        expect(results.find((result) => result.status === "rejected")).toMatchObject({ reason: { status: 409 } });
        expect(await BooksLedger.countDocuments()).toBe(1);
        expect(await JobEvent.countDocuments({ kind: "mark_paid" })).toBe(1);
        expect(await ServiceJob.findById(approved.id).lean()).toMatchObject({ status: "closed", version: 1 });
    });

    it("allows explicit no-charge settlement without counting it as revenue or approving pickup itself", async () => {
        const { id } = await ready({ repairWriteup: { from: "diagnosing", totalKop: 0, discountKop: 0, lines: [{ kind: "work", title: "Гарантійна перевірка", qty: 1, unitPriceKop: 0 }] } });
        const clerk = await actorOf(accountant);
        const admin = { ...await actorOf(cast.admin), scopes: [] };
        await expect(updateBooksJob(id, { action: "bank", version: 0 }, clerk)).rejects.toMatchObject({ status: 409 });
        const settled = await updateBooksJob(id, { action: "no_charge", version: 0 }, clerk);
        expect(settled).toMatchObject({ status: "paid", payment: { method: "no_charge", amountKop: 0 } });
        expect(settled.handover).toBeUndefined();
        expect(await BooksLedger.countDocuments()).toBe(0);
        const issued = await updateBooksJob(id, { ...handover, version: settled.version }, admin);
        expect(issued).toMatchObject({ status: "closed", handover: { recipient: "Марія" } });
    });

    it("rolls back the job and ledger when the timeline event cannot be inserted", async () => {
        const { id } = await ready();
        const actor = await actorOf(accountant);
        const spy = vi.spyOn(JobEvent, "create").mockRejectedValueOnce(new Error("event write failed"));
        try {
            await expect(updateBooksJob(id, { action: "cash", version: 0, amountKop }, actor)).rejects.toThrow("event write failed");
        } finally {
            spy.mockRestore();
        }
        expect(await BooksCase.countDocuments()).toBe(0);
        expect(await BooksLedger.countDocuments()).toBe(0);
        expect(await ServiceJob.findById(id).lean()).toMatchObject({ status: "ready", version: 0 });
    });

    it("never credits a bank line to two jobs, and lets admin release a rejected pending payment", async () => {
        const jobs = await Promise.all([ready(), ready()]);
        const clerk = await actorOf(accountant), admin = await actorOf(cast.admin);
        const bank = { action: "bank", version: 0 } as const;
        await Promise.all(jobs.map(({ id }) => updateBooksJob(id, bank, clerk)));
        const confirm = { action: "confirm_bank", version: 1, amountKop, statementReference: "single-bank-line" } as const;
        await updateBooksJob(jobs[0].id, confirm, admin);
        await expect(updateBooksJob(jobs[1].id, confirm, admin)).rejects.toMatchObject({ status: 409 });
        const rejected = await updateBooksJob(jobs[1].id, { action: "reject_bank", version: 1, reason: "Інша заявка" }, admin);
        expect(rejected).toMatchObject({ status: "ready", version: 2 });
        expect(rejected.payment).toBeUndefined();
        expect(await BooksLedger.countDocuments()).toBe(1);
    });

    it("reports confirmed amounts, balances as of period end, repair counts and actual expenses", async () => {
        const start = new Date("2026-12-01T22:00:00.000Z"); // 2 December in Kyiv
        const now = new Date("2026-12-06T14:00:00.000Z");
        const actor = await actorOf(accountant);
        const admin = await actorOf(cast.admin);
        const paid = await ready({ receivedAt: start, readyAt: now });
        const pending = await ready({ receivedAt: start, readyAt: now });
        const bank = await ready({ receivedAt: start, readyAt: now });
        await ready({ receivedAt: start, readyAt: undefined, status: "in_repair", assignedMaster: cast.master.phoneNumber });
        const earlierCash = await ready({ receivedAt: new Date("2026-11-25"), readyAt: new Date("2026-11-26") });
        await updateBooksJob(earlierCash.id, { action: "cash", version: 0, amountKop }, actor, new Date("2026-11-26"));
        await updateBooksJob(paid.id, { action: "cash", version: 0, amountKop }, actor, now);
        for (const job of [pending, bank]) await updateBooksJob(job.id, { action: "bank", version: 0 }, actor, now);
        await updateBooksJob(bank.id, { action: "confirm_bank", version: 1, amountKop, statementReference: "bank-ok" }, admin, now);
        await recordExpense({ account: "cash", category: "parts", amountKop: 10_000, note: "Клапан" }, actor, now);
        await recordExpense({ account: "bank", category: "payroll", amountKop: 50_000, note: "Зарплата" }, actor, now);
        await recordExpense({ account: "bank", category: "tax", amountKop: 30_000, note: "Податки" }, actor, now);
        await recordExpense({ account: "cash", category: "other", amountKop: 2000, note: "Папір" }, actor, new Date("2026-12-06T22:00:00.000Z"));
        const report = await booksReport(actor, { from: "2026-12-02", to: "2026-12-06", page: 1 }, now);
        expect(report).toMatchObject({
            received: 4, completed: 3, completedKop: amountKop * 3, issued: 0, inWork: 1, paid: 2,
            revenueKop: amountKop * 2, expenseKop: 90_000, pendingBankKop: amountKop, averageCheckKop: amountKop, total: 5,
            accounts: { cash: { revenueKop: amountKop, expenseKop: 10_000, balanceKop: amountKop * 2 - 10_000 }, bank: { revenueKop: amountKop, expenseKop: 80_000, balanceKop: amountKop - 80_000 } },
            categories: { parts: 10_000, payroll: 50_000, tax: 30_000, other: 0 },
        });
        await signInAs(accountant);
        expect((await queue("active")).cashBalanceKop).toBe(amountKop * 2 - 12_000);
        expect((await queue("archive")).cashBalanceKop).toBe(amountKop * 2 - 12_000);
        expect((await expensePost(jsonRequest("/api/books/ledger", "POST", { account: "bank", category: "other", amountKop: 100, note: "Витрата" }))).status).toBe(403);
        const analyticsRequest = jsonRequest("/api/books/analytics?from=2026-12-02&to=2026-12-06", "GET");
        expect((await analyticsGet(analyticsRequest)).status).toBe(403);
        await signInAs(await makeUser("+380670000081", "director", "Директор"));
        const analytics = await analyticsGet(analyticsRequest);
        expect(analytics.status).toBe(200);
        expect(await analytics.json()).toMatchObject({ accounts: report.accounts, entries: [] });
        await signInAs(cast.admin);
        for (const [account, total] of [["cash", 2], ["bank", 3]] as const) {
            const response = await ledgerGet(jsonRequest(`/api/books/ledger?from=2026-12-02&to=2026-12-06&account=${account}`, "GET"));
            expect(response.status).toBe(200);
            const filtered = await response.json();
            expect(filtered.total).toBe(total);
            expect(filtered.entries.map((entry: { account: string }) => entry.account)).toEqual(Array(total).fill(account));
        }
    });
});
