import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
import { Types } from "mongoose";
import { GET as catalog, POST as addCatalog } from "@/app/api/resources/catalog/route";
import { PATCH as editCatalog } from "@/app/api/resources/catalog/[id]/route";
import { GET as movements, POST as move } from "@/app/api/resources/catalog/[id]/movements/route";
import { GET as rentals, POST as addRental } from "@/app/api/resources/rentals/route";
import { PATCH as editRental } from "@/app/api/resources/rentals/[id]/route";
import { GET as agreements, POST as checkout, PATCH as returnRental } from "@/app/api/resources/rentals/[id]/agreements/route";
import { GET as suggestions } from "@/app/api/resources/suggestions/[id]/route";
import { GET as orders, POST as orderParts, PATCH as closeOrder } from "@/app/api/resources/part-orders/route";
import { RentalContract, RentalMachine, ResourceCatalog, ResourceMovement } from "@/models/resource";
import ServiceJob, { type IServiceJob } from "@/models/serviceJob";
import { performAction } from "@/lib/repair/service";
import { actorOf, jsonRequest, makeCast, makeUser, params, PHONES, signInAs, type TestUser } from "../helpers";

const CATALOG = "/api/resources/catalog";
const RENTALS = "/api/resources/rentals";
const part = { name: "Клапан подачі", code: "dv-018", kind: "part", price: 52000 };
const work = { name: "Стендова перевірка", code: "w-1", kind: "work", price: 30000 };
const machine = { code: "пм-02", brand: "SAECO", model: "Lirika", serial: " lir 010 ", condition: "Справний", equipment: "Бак і кабель" };
const contract = { version: 0, clientPhone: "0671234567", depositKop: 300_000, dueOn: "2099-12-20", condition: "Оглянуто при видачі", equipment: "Бак, кабель", signedRef: "К-104 від 17.12" };
const response = async (result: Response | Promise<Response>) => { const r = await result; return { status: r.status, body: await r.json() }; };
let cast: Record<"admin" | "manager" | "master" | "master2" | "client", TestUser>;
beforeEach(async () => {
    cast = await makeCast();
    await Promise.all([ResourceCatalog.init(), ResourceMovement.init(), RentalMachine.init(), RentalContract.init()]);
    await makeUser("+380671234567", "client", "Валерія Кравець");
    await signInAs(await makeUser("+380670000008", "director", "Директор"));
});

async function addItem(item: { name: string; code?: string; kind: string; price: number; minimumStock?: number } = part) {
    const r = await response(addCatalog(jsonRequest(CATALOG, "POST", item)));
    expect(r.status).toBe(201);
    return r.body.item;
}

async function addMachine(data = machine) {
    const r = await response(addRental(jsonRequest(RENTALS, "POST", data)));
    expect(r.status).toBe(201);
    return r.body.item;
}

let jobCounter = 0;
function makeJob(overrides: Partial<IServiceJob> = {}) {
    return ServiceJob.create({ number: `R-${String(++jobCounter).padStart(6, "0")}`, publicToken: new Types.ObjectId().toHexString(),
        source: "walk_in", clientName: "Валерія Кравець", clientPhone: PHONES.client, description: "Помпа шумить, вода не подається",
        device: { brand: "Saeco", model: "Lirika Plus", serial: "A12BB" }, status: "diagnosing", assignedMaster: PHONES.master, faultCategory: "no_coffee",
        createdBy: PHONES.manager, ...overrides });
}
const writeup = (name: string): NonNullable<IServiceJob["repairWriteup"]> => ({
    from: "diagnosing", totalKop: 89000, discountKop: 0,
    lines: [{ kind: "work", title: name, qty: 1, unitPriceKop: 25000 }, { kind: "part", title: "Клапан подачі", qty: 2, unitPriceKop: 32000 }],
});

describe("resources API", () => {
    it("reserves received stock for only fully covered repairs and issues it once at completion", async () => {
        const path = "/api/resources/part-orders";
        const p = await addItem();
        const report = { ...writeup("Ремонт"), approvedAt: new Date(), lines: [{ kind: "part" as const, title: p.name, catalogId: p.id, qty: 1, unitPriceKop: p.price }] };
        const first = await makeJob({ status: "waiting_parts", receivedAt: new Date(0), repairWriteup: report });
        const second = await makeJob({ status: "approved", receivedAt: new Date(1), repairWriteup: report });
        const master = await actorOf(cast.master);
        await performAction(String(second._id), { action: "start_repair" }, master);
        expect(await ServiceJob.findById(second._id).lean()).toMatchObject({ status: "waiting_parts" });
        const receive = async () => {
            const order = await response(orderParts(jsonRequest(path, "POST", { lines: [{ partId: p.id, quantity: 1 }] })));
            expect(order.status).toBe(201);
            expect((await closeOrder(jsonRequest(path, "PATCH", { id: order.body.id }))).status).toBe(200);
        };
        await receive();
        expect(await ServiceJob.findById(first._id).lean()).toMatchObject({ status: "in_repair", reservedParts: [{ partId: p.id, quantity: 1 }] });
        expect(await ServiceJob.findById(second._id).lean()).toMatchObject({ status: "waiting_parts" });
        const held = await ResourceCatalog.findById(p.id).lean();
        expect(held).toMatchObject({ quantity: 1, reserved: 1 });
        expect((await move(jsonRequest(`${CATALOG}/${p.id}/movements`, "POST", {
            kind: "issue", version: held!.version, quantity: 1, reference: "Інший ремонт",
        }), params({ id: p.id }))).status).toBe(409);
        const finish = () => performAction(String(first._id), { action: "submit_qa" }, master);
        const attempts = await Promise.allSettled([finish(), finish()]);
        expect(attempts.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
        expect(await ServiceJob.findById(first._id).lean()).toMatchObject({ status: "qa" });
        expect(await ResourceCatalog.findById(p.id).lean()).toMatchObject({ quantity: 0, reserved: 0 });
        const issued = await ResourceMovement.find({ kind: "issue", reference: first.number }).lean();
        expect(issued).toMatchObject([{ delta: -1, balance: 0 }]);
        await receive();
        expect(await ServiceJob.findById(second._id).lean()).toMatchObject({ status: "in_repair" });
    });
    it("orders uncovered repair demand and minimum stock without double ordering", async () => {
        const path = "/api/resources/part-orders";
        const p = await addItem({ ...part, code: undefined, minimumStock: 3 });
        const reserve = await addItem({ ...part, code: undefined, minimumStock: 2 });
        expect(p.code).toMatch(/^PART-[A-F0-9]{16}$/);
        expect(reserve.code).not.toBe(p.code);
        const movePart = (kind: string, version: number, quantity: number, reference: string) =>
            move(jsonRequest(`${CATALOG}/${p.id}/movements`, "POST", { kind, version, quantity, reference }), params({ id: p.id }));
        expect((await movePart("receive", 0, 2, "Початковий запас")).status).toBe(201);
        const job = await makeJob({ status: "waiting_parts", repairWriteup: { ...writeup("Ремонт"), lines: [{ kind: "part", title: p.name, catalogId: p.id, qty: 4, unitPriceKop: p.price }] } });
        expect((await movePart("issue", 1, 1, job.number)).status).toBe(201);
        await makeJob({ status: "closed", repairWriteup: { ...writeup("Архів"), lines: [{ kind: "part", title: p.name, catalogId: p.id, qty: 10, unitPriceKop: p.price }] } });
        const board = () => response(orders(jsonRequest(path, "GET")));
        expect((await board()).body.lines).toEqual(expect.arrayContaining([
            expect.objectContaining({ partId: p.id, stock: 1, urgent: 2, replenishment: 3, repairs: [job.number] }),
            expect.objectContaining({ partId: reserve.id, urgent: 0, replenishment: 2 }),
        ]));
        const create = (lines: { partId: string; quantity: number }[]) => orderParts(jsonRequest(path, "POST", { lines }));
        expect((await create([])).status).toBe(400);
        expect((await create([{ partId: p.id, quantity: 0 }])).status).toBe(400);
        expect((await create([{ partId: p.id, quantity: 1 }, { partId: p.id, quantity: 1 }])).status).toBe(400);
        const created = await response(create([{ partId: p.id, quantity: 1 }]));
        expect(created.status).toBe(201);
        const pending = (await board()).body;
        expect(pending.orders[0].lines).toMatchObject([{ partId: p.id, urgent: 1, replenishment: 0 }]);
        expect(pending.lines).toEqual(expect.arrayContaining([
            expect.objectContaining({ partId: p.id, stock: 1, incoming: 1, urgent: 1, repairs: [job.number] }),
            expect.objectContaining({ partId: reserve.id, incoming: 0, replenishment: 2 }),
        ]));
        const close = () => closeOrder(jsonRequest(path, "PATCH", { id: created.body.id }));
        expect((await close()).status).toBe(200);
        expect((await close()).status).toBe(409);
        expect((await board()).body.lines).toEqual(expect.arrayContaining([
            expect.objectContaining({ partId: p.id, stock: 2, incoming: 0, urgent: 1, repairs: [job.number] }),
            expect.objectContaining({ partId: reserve.id, stock: 0, replenishment: 2 }),
        ]));
        expect(await ResourceMovement.find({ reference: `Замовлення ${created.body.id}` }).lean()).toMatchObject([{ kind: "receive", delta: 1, balance: 2 }]);
        expect(await ServiceJob.findById(job._id).lean()).toMatchObject({ status: "waiting_parts" });
        await signInAs(cast.master);
        expect((await board()).status).toBe(403);
    });

    it("exposes active catalog items to workshop, but not stock operations, rental, archived or client access", async () => {
        const p = await addItem();
        const w = await addItem(work);
        expect(p).toMatchObject({ kind: "part", code: "DV-018", price: 52000, quantity: 0 });
        expect(w).not.toHaveProperty("quantity");
        const patch = (body: object) => editCatalog(jsonRequest(`${CATALOG}/${w.id}`, "PATCH", body), params({ id: w.id }));
        expect((await patch({ version: w.version, active: false })).status).toBe(200);
        const archived = `${CATALOG}?archived=1`;
        expect((await response(catalog(jsonRequest(archived, "GET")))).body.items).toHaveLength(2);

        await signInAs(cast.master);
        expect((await response(catalog(jsonRequest(archived, "GET")))).body.items).toEqual([p]);
        expect((await patch({ version: w.version + 1, price: 99 })).status).toBe(403);
        expect((await movements(jsonRequest(`${CATALOG}/${p.id}/movements`, "GET"), params({ id: p.id }))).status).toBe(403);
        expect((await rentals(jsonRequest(RENTALS, "GET"))).status).toBe(403);
        await signInAs(cast.client);
        expect((await catalog(jsonRequest(CATALOG, "GET"))).status).toBe(403);
        await signInAs(cast.manager);
        expect((await patch({ version: w.version + 1, active: true })).status).toBe(403);
        await signInAs(cast.admin);
        expect((await patch({ version: w.version + 1, active: true })).status).toBe(200);
    });

    it("records stock exactly once under contention and never allows hidden quantity edits or negative balances", async () => {
        const p = await addItem();
        const url = `${CATALOG}/${p.id}/movements`;
        const moveStock = (body: object, headers?: Record<string, string>) => move(jsonRequest(url, "POST", body, headers), params({ id: p.id }));
        expect((await editCatalog(jsonRequest(`${CATALOG}/${p.id}`, "PATCH", { version: 0, quantity: 4 }), params({ id: p.id }))).status).toBe(400);
        expect((await moveStock({ kind: "receive", version: 0, quantity: 3, reference: "Накладна 8" }, { origin: "https://elsewhere.invalid" })).status).toBe(403);
        expect((await moveStock({ kind: "receive", version: 0, quantity: 3, reference: "Накладна 8", unitCostKop: 32000 })).status).toBe(201);
        const consume = (reference: string) => moveStock({ kind: "issue", version: 1, quantity: 2, reference });
        const racing = await Promise.all([consume("R-000015"), consume("R-000016")]);
        expect(racing.map((r) => r.status).sort()).toEqual([201, 409]);
        const insufficient = await response(moveStock({ kind: "issue", version: 2, quantity: 2, reference: "R-000017" }));
        expect(insufficient).toMatchObject({ status: 409, body: { code: "stock_range" } });
        expect((await moveStock({ kind: "return", version: 2, quantity: 1, reference: "Повернення 15" })).status).toBe(201);
        const ledger = await response(movements(jsonRequest(url, "GET"), params({ id: p.id })));
        expect(ledger.body.items.map((row: { kind: string; delta: number; balance: number }) => [row.kind, row.delta, row.balance])).toEqual([["return", 1, 2], ["issue", -2, 1], ["receive", 3, 3]]);
        expect((await response(catalog(jsonRequest(CATALOG, "GET")))).body.items[0].quantity).toBe(2);
    });

    it("does not alter inventory when the movement record cannot be persisted", async () => {
        const p = await addItem();
        const url = `${CATALOG}/${p.id}/movements`;
        const failure = vi.spyOn(ResourceMovement, "create").mockRejectedValueOnce(new Error("ledger unavailable"));
        const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
        try {
            expect((await move(jsonRequest(url, "POST", { kind: "receive", reference: "Накладна 8", version: 0, quantity: 2 }), params({ id: p.id }))).status).toBe(500);
        } finally {
            failure.mockRestore();
            errorLog.mockRestore();
        }
        expect((await response(catalog(jsonRequest(CATALOG, "GET")))).body.items[0]).toMatchObject({ quantity: 0, version: 0 });
        expect((await response(movements(jsonRequest(url, "GET"), params({ id: p.id })))).body.items).toEqual([]);
    });

    it("pairs checkout and return with the actual rental record; rejects competing checkout and stale returns", async () => {
        const item = await addMachine();
        const linked = await makeJob();
        expect(item).toMatchObject({ state: "available", brand: "Saeco", code: "ПМ-02", serial: "LIR 010", current: null });
        const url = `${RENTALS}/${item.id}/agreements`;
        const routeParams = params({ id: item.id });
        const accept = (data: object) => checkout(jsonRequest(url, "POST", data), routeParams);
        expect((await accept({ ...contract, repairNumber: "R-does-not-exist" })).status).toBe(404);
        expect((await accept({ ...contract, dueOn: "2001-01-01" })).status).toBe(400);
        expect((await accept({ ...contract, clientPhone: "+380999999999" })).status).toBe(404);
        const raced = await Promise.all([accept({ ...contract, repairNumber: linked.number }), accept({ ...contract, repairNumber: linked.number })]);
        expect(raced.map((r) => r.status).sort()).toEqual([201, 409]);
        const { agreement, item: rented } = await raced.find((r) => r.status === 201)!.json();
        expect(rented).toMatchObject({ state: "rented", current: { id: agreement.id, reference: agreement.reference, dueOn: contract.dueOn } });
        const complete = (agreementId: string, version: number) => returnRental(jsonRequest(url, "PATCH", { agreementId, version, returnCondition: "Пошкоджено бак", returnEquipment: "Бак і кабель", needsInspection: true }), routeParams);
        expect((await complete(new Types.ObjectId().toHexString(), 1)).status).toBe(409);
        const returned = await response(complete(agreement.id, 1));
        expect(returned).toMatchObject({ status: 200, body: { item: { state: "inspection", current: null }, agreement: { id: agreement.id, needsInspection: true, returnCondition: "Пошкоджено бак" } } });
        expect((await accept({ ...contract, version: 2 })).status).toBe(409);
        expect((await editRental(jsonRequest(`${RENTALS}/${item.id}`, "PATCH", { version: 2, needsInspection: false, condition: "Бак замінено" }), routeParams)).status).toBe(200);
        expect((await accept({ ...contract, version: 3 })).status).toBe(201);
        expect((await complete(agreement.id, 4)).status).toBe(409);

        const past = await response(agreements(jsonRequest(url, "GET"), routeParams));
        expect(past.body.items).toHaveLength(2);
        expect(past.body.items[1]).toMatchObject({ reference: agreement.reference, repairNumber: linked.number, recipient: "Валерія Кравець", phone: "+380671234567", signedRef: contract.signedRef,
            condition: contract.condition, depositKop: contract.depositKop, returnCondition: "Пошкоджено бак" });
        await signInAs(cast.master);
        expect((await agreements(jsonRequest(url, "GET"), routeParams)).status).toBe(403);
    });

    it("offers only anonymized recorded work on completed matching models and honors the target job ACL", async () => {
        const current = await makeJob();
        const now = new Date("2026-06-02T09:00:00Z");
        const canceled = { kind: "manager" as const, reason: "Скасовано", at: now, by: PHONES.manager, byName: cast.manager.name };
        const same = { status: "ready", readyAt: now, assignedMaster: PHONES.master2 } as const;
        await Promise.all([
            makeJob({ ...same, device: { brand: "SAECO", model: "Lirika-Plus", serial: "ZZ0221" }, repairWriteup: { ...writeup("Промивання клапана"), lines: [
                ...writeup("Промивання клапана").lines,
                { kind: "work", title: "Валерія Кравець +380670000006 · ZZ0221", qty: 1, unitPriceKop: 20 },
            ] }, workNote: "Результат і внутрішній телефон" }),
            makeJob({ ...same, status: "closed", description: "Малий тиск під час зливання", repairWriteup: writeup("Регулювання тиску") }),
            makeJob({ ...same, status: "paid", faultCategory: "leak", repairWriteup: writeup("Ремонт гідросистеми") }),
            makeJob({ ...same, faultCategory: "noise", description: "Звук гучний", repairWriteup: writeup("Сторонній шум") }),
            makeJob({ ...same, device: { brand: "Gaggia", model: "Lirika Plus", serial: "" }, repairWriteup: writeup("Інший бренд") }),
            makeJob({ ...same, device: { brand: "Saeco", model: "Lirika", serial: "" }, repairWriteup: writeup("Інша модель") }),
            makeJob({ ...same, status: "qa", repairWriteup: writeup("Неперевірений ремонт") }),
            makeJob({ ...same, cancellation: canceled, repairWriteup: writeup("Скасований ремонт") }),
            makeJob({ ...same, diagnosis: "Оцінка запланованих робіт", proposedLines: [{ kind: "labour", label: "Тільки запланована робота", quantity: 1, unitKop: 90000 }] }),
        ]);
        const id = String(current._id);
        const list = () => suggestions(jsonRequest(`/api/resources/suggestions/${id}`, "GET"), params({ id }));
        await signInAs(cast.master2);
        expect((await list()).status).toBe(404);
        await signInAs(cast.client);
        expect((await list()).status).toBe(403);
        await signInAs(cast.master);
        expect(await response(list())).toEqual({ status: 200, body: { items: [
            { matchedBy: "both", lines: [{ kind: "work", name: "Промивання клапана", quantity: 1 }, { kind: "part", name: "Клапан подачі", quantity: 2 }] },
            { matchedBy: "category", lines: [{ kind: "work", name: "Регулювання тиску", quantity: 1 }, { kind: "part", name: "Клапан подачі", quantity: 2 }] },
            { matchedBy: "symptoms", lines: [{ kind: "work", name: "Ремонт гідросистеми", quantity: 1 }, { kind: "part", name: "Клапан подачі", quantity: 2 }] },
        ] } });
    });
});
