import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
import { Types } from "mongoose";
import { POST as addCatalog } from "@/app/api/resources/catalog/route";
import { POST as move } from "@/app/api/resources/catalog/[id]/movements/route";
import { GET as journal } from "@/app/api/resources/movements/route";
import { GET as cashGet } from "@/app/api/books/cash/route";
import { POST as cashIn } from "@/app/api/books/cash/income/route";
import { GET as debtorsGet } from "@/app/api/books/debtors/route";
import { withTransaction } from "@/lib/mongodb";
import { booksReport } from "@/lib/books/queries";
import { reserveRepairParts, settleRepairParts } from "@/lib/resources/repairStock";
import { createTenant, deleteTenant, listTenants, payRent, updateTenant } from "@/lib/tenants/service";
import BooksLedger from "@/models/booksLedger";
import { ResourceCatalog, ResourceMovement } from "@/models/resource";
import ServiceJob from "@/models/serviceJob";
import Tenant from "@/models/tenant";
import { actorOf, jsonRequest, makeCast, makeUser, params, signInAs, type TestUser } from "../helpers";

const response = async (result: Response | Promise<Response>) => { const r = await result; return { status: r.status, body: await r.json() }; };
const december = new Date("2026-12-15T10:00:00Z");
const february = new Date("2027-02-10T10:00:00Z");
let admin: TestUser;
let accountant: TestUser;

beforeEach(async () => {
    admin = (await makeCast()).admin;
    accountant = await makeUser("+380670000009", "accountant", "Бухгалтер");
    await Promise.all([ResourceCatalog.init(), ResourceMovement.init(), BooksLedger.init(), Tenant.init()]);
    await signInAs(accountant);
});

async function stocked(quantity: number) {
    const item = (await response(addCatalog(jsonRequest("/api/resources/catalog", "POST", { kind: "goods", name: "Кава 1 кг", price: 60000, brand: "сaeco", category: "Кава" })))).body.item;
    const act = (input: Record<string, unknown>, version: number) =>
        response(move(jsonRequest(`/api/resources/catalog/${item.id}/movements`, "POST", { version, reference: "Накладна 1", ...input }), params({ id: item.id })));
    expect((await act({ kind: "receive", quantity }, 0)).status).toBe(201);
    return { id: item.id as string, act };
}

describe("stock movements between places", () => {
    it("transfers, writes off and counts without creating or losing pieces", async () => {
        const { act } = await stocked(10);
        const moved = await act({ kind: "transfer", quantity: 4, from: "stock", to: "shop" }, 1);
        expect(moved.body.item).toMatchObject({ quantity: 10, shop: 4, workshop: 0 });
        expect((await act({ kind: "transfer", quantity: 5, from: "shop", to: "workshop" }, 2)).status).toBe(409);
        expect((await act({ kind: "transfer", quantity: 1, from: "shop", to: "shop" }, 2)).status).toBe(400);
        expect((await act({ kind: "writeoff", quantity: 7, from: "stock" }, 2)).status).toBe(409);
        expect((await act({ kind: "writeoff", quantity: 1, from: "shop" }, 2)).body.item).toMatchObject({ quantity: 9, shop: 3 });
        const counted = await act({ kind: "inventory", quantity: 2, from: "stock" }, 3);
        expect(counted.body).toMatchObject({ item: { quantity: 5, shop: 3 }, movement: { delta: -4, quantity: 2, from: "stock" } });
        const rows = await response(journal(jsonRequest("/api/resources/movements?kind=transfer", "GET")));
        expect(rows.body).toMatchObject({ total: 1, items: [{ itemName: "Кава 1 кг", from: "stock", to: "shop", quantity: 4, delta: 0 }] });
    });

    it("uses workshop pieces for a repair first and protects reserved ones from write-off", async () => {
        const item = await ResourceCatalog.create({ kind: "part", name: "Помпа", code: "P-1", price: 100, quantity: 5, shop: 2, workshop: 1 });
        const id = String(item._id);
        const job = { number: "R-1", repairWriteup: { from: "diagnosing" as const, totalKop: 0, discountKop: 0, lines: [{ kind: "part" as const, title: "Помпа", catalogId: id, qty: 4, unitPriceKop: 100 }] } };
        const reserved = (await withTransaction((session) => reserveRepairParts(job, session)))!;
        const version = (await ResourceCatalog.findById(id).lean())!.version;
        const blocked = await response(move(jsonRequest("/x", "POST", { kind: "writeoff", from: "stock", quantity: 2, version, reference: "Брак" }), params({ id })));
        expect(blocked.status).toBe(409);
        await withTransaction((session) => settleRepairParts(reserved, job.number, "Майстер", new Date(), true, session));
        // Workshop 1, then warehouse 2, then 1 from the shop.
        expect(await ResourceCatalog.findById(id).lean()).toMatchObject({ quantity: 1, shop: 1, workshop: 0, reserved: 0 });
    });
});

describe("tenants", () => {
    it("charges each month at the rate then in force and never rewrites earlier months", async () => {
        const { id } = await createTenant({ name: "Козловська", amountsKop: [180000, 146000, 90000], startMonth: "2026-12" });
        const actor = await actorOf(accountant);
        await payRent(id, { month: "2026-12", amountKop: 416000, account: "cash" }, actor, december);
        const before = (await listTenants(december)).items[0];
        await updateTenant(id, { version: before.version, amountsKop: [200000] }, february);
        const [tenant] = (await listTenants(february)).items;
        expect(tenant.months).toEqual([
            { month: "2026-12", dueKop: 416000, paidKop: 416000 },
            { month: "2027-01", dueKop: 416000, paidKop: 0 },
            { month: "2027-02", dueKop: 200000, paidKop: 0 },
            { month: "2027-03", dueKop: 200000, paidKop: 0 },
        ]);
        await updateTenant(id, { version: tenant.version, lastMonth: "2027-01" }, february);
        const [ended] = (await listTenants(february)).items;
        expect(ended.amountsKop).toEqual([]);
        expect(ended.months.map((entry) => entry.month)).toEqual(["2026-12", "2027-01"]);
        await expect(deleteTenant(id)).rejects.toThrow("Є прийняті платежі");
        expect(await Tenant.countDocuments()).toBe(1);
    });

    it("never takes more than a month is owed, even from two payments at once", async () => {
        const { id } = await createTenant({ name: "Пилець", amountsKop: [180000], startMonth: "2026-12" });
        const actor = await actorOf(accountant);
        const pay = () => payRent(id, { month: "2026-12", amountKop: 180000, account: "cash" }, actor, december);
        const results = await Promise.allSettled([pay(), pay()]);
        expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
        expect(await BooksLedger.countDocuments({ kind: "rent" })).toBe(1);
        await expect(payRent(id, { month: "2026-11", amountKop: 100, account: "cash" }, actor, december)).rejects.toThrow("нічого не очікується");
        await expect(payRent(id, { month: "2027-02", amountKop: 100, account: "cash" }, actor, december)).rejects.toThrow("за наступний місяць");
        await expect(payRent(id, { month: "2027-01", amountKop: 100, account: "bank" }, actor, december)).rejects.toThrow("лише адміністратор");
        await payRent(id, { month: "2027-01", amountKop: 100, account: "bank" }, await actorOf(admin), december);
    });

    it("refuses a second tenant with the same name and removes one who never paid", async () => {
        const { id } = await createTenant({ name: "Фомов", amountsKop: [350000], startMonth: "2026-12" });
        await expect(createTenant({ name: "Фомов", amountsKop: [1], startMonth: "2026-12" })).rejects.toThrow("вже є");
        await deleteTenant(id);
        expect(await Tenant.countDocuments()).toBe(0);
    });
});

describe("cash book and debtors", () => {
    it("shows every cash movement, leaves bank money out and keeps the average repair check", async () => {
        const { id } = await createTenant({ name: "Хіміч", amountsKop: [300000], startMonth: "2026-12" });
        await payRent(id, { month: "2026-12", amountKop: 100000, account: "cash" }, await actorOf(accountant), december);
        await payRent(id, { month: "2026-12", amountKop: 50000, account: "bank" }, await actorOf(admin), december);
        expect((await response(cashIn(jsonRequest("/api/books/cash/income", "POST", { amountKop: 7000, note: "Продаж тари" })))).status).toBe(201);
        const book = await response(cashGet(jsonRequest("/api/books/cash", "GET")));
        expect(book.body).toMatchObject({ cashBalanceKop: 107000, total: 2 });
        expect(book.body.entries.map((entry: { kind: string }) => entry.kind).sort()).toEqual(["income", "rent"]);
        const report = await booksReport(await actorOf(admin), { from: "2026-12-01", to: "2099-12-31", page: 1 });
        expect(report).toMatchObject({ revenueKop: 157000, expenseKop: 0, paid: 0, averageCheckKop: null, accounts: { cash: { balanceKop: 107000 }, bank: { balanceKop: 50000 } } });
    });

    it("lists finished unpaid repairs and rent only for months that are over", async () => {
        await ServiceJob.create({ number: "R-000001", publicToken: new Types.ObjectId().toHexString(), source: "walk_in", clientName: "Марія Коваль", clientPhone: "+380670000006",
            description: "Не гріє", device: { brand: "Saeco", model: "Lirika" }, status: "ready", readyAt: new Date(), createdBy: accountant.phoneNumber,
            repairWriteup: { from: "diagnosing", totalKop: 89000, discountKop: 0, lines: [] } });
        const past = new Date();
        past.setUTCMonth(past.getUTCMonth() - 1, 15);
        await createTenant({ name: "Нагнибіда", amountsKop: [160000], startMonth: past.toISOString().slice(0, 7) });
        const { body } = await response(debtorsGet(jsonRequest("/api/books/debtors", "GET")));
        expect(body.repairs).toMatchObject([{ number: "R-000001", amountKop: 89000, clientPhone: "+380670000006" }]);
        expect(body.rent).toMatchObject([{ name: "Нагнибіда", amountKop: 160000, months: [{ month: past.toISOString().slice(0, 7) }] }]);
    });

    it("keeps finance pages closed to a shop manager", async () => {
        await signInAs(await makeUser("+380670000010", "manager", "Менеджер"));
        expect((await debtorsGet(jsonRequest("/api/books/debtors", "GET"))).status).toBe(403);
        expect((await journal(jsonRequest("/api/resources/movements?kind=writeoff", "GET"))).status).toBe(403);
    });
});
