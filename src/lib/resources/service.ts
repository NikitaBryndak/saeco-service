import { randomBytes } from "node:crypto";
import { Types, isObjectIdOrHexString } from "mongoose";
import type { z } from "zod";
import type { Actor } from "@/lib/guards";
import { connectToDatabase, withTransaction } from "@/lib/mongodb";
import { normalizeBrand, normalizeSerial } from "@/lib/repair/flow";
import { RepairError, requireClient, visibilityFilter } from "@/lib/repair/service";
import { RentalContract, RentalMachine, ResourceCatalog, ResourceMovement } from "@/models/resource";
import ServiceJob from "@/models/serviceJob";
import type { catalogCreate, catalogPatch, checkoutInput, movementInput, rentalCreate, rentalPatch, returnInput } from "./schemas";
import { MAX_STOCK, type CatalogItemView, type RentalAgreementView, type RentalItemView, type StockMovementView } from "./types";

const PAGE_SIZE = 25;
const notFound = () => new RepairError(404, "not_found", "Позицію не знайдено.");
const conflict = () => new RepairError(409, "resource_conflict", "Запис уже змінився. Перевірте актуальний стан і повторіть дію.");
const employee = (actor: Actor) => actor.name || "Співробітник сервісу";
const kyivDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit" });

function objectId(id: string) {
    if (!isObjectIdOrHexString(id)) throw notFound();
    return new Types.ObjectId(id);
}

function beforeSequence(before?: string) {
    if (before === undefined) return {};
    const version = Number(before);
    if (!/^[1-9]\d*$/.test(before) || !Number.isSafeInteger(version)) throw new RepairError(400, "bad_cursor", "Некоректна сторінка журналу.");
    return { sequence: { $lt: version } };
}

async function unique<T>(operation: () => Promise<T>): Promise<T> {
    try {
        return await operation();
    } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === 11000) {
            throw new RepairError(409, "duplicate_resource", "Позиція з таким кодом або серійним номером уже існує.");
        }
        throw error;
    }
}

function catalogView(item: Omit<CatalogItemView, "id"> & { _id: Types.ObjectId }): CatalogItemView {
    const { _id, kind, name, code, price, active, version, quantity, category, minimumStock, reserved } = item;
    return { id: String(_id), kind, name, code, price, active, version, ...(category ? { category } : {}), ...(kind === "part" ? { quantity, minimumStock: minimumStock ?? 0, ...(reserved ? { reserved } : {}) } : {}) };
}

function movementView(row: Omit<StockMovementView, "id" | "createdAt"> & { _id: Types.ObjectId; createdAt: Date }): StockMovementView {
    const { _id, kind, reference, balance, delta, unitCostKop, recordedBy, createdAt } = row;
    return { id: String(_id), kind, reference, balance, delta, unitCostKop, recordedBy, createdAt: createdAt.toISOString() };
}

function rentalView(row: Omit<RentalItemView, "id" | "state" | "current"> & {
    _id: Types.ObjectId; needsInspection: boolean; current: { id: Types.ObjectId; reference: string; dueOn: string } | null;
}): RentalItemView {
    const { _id, code, brand, model, serial, condition, equipment, version, current, needsInspection } = row;
    return { id: String(_id), code, brand, model, serial, condition, equipment, version,
        state: current ? "rented" : needsInspection ? "inspection" : "available",
        current: current ? { id: String(current.id), reference: current.reference, dueOn: current.dueOn } : null };
}

function agreementView(row: Omit<RentalAgreementView, "id" | "checkedOutAt" | "returnedAt"> & { _id: Types.ObjectId; checkedOutAt: Date; returnedAt?: Date }): RentalAgreementView {
    const { _id, reference, repairNumber, recipient, phone, dueOn, depositKop, condition, equipment, signedRef, checkedOutAt, checkedOutBy,
        returnedAt, returnedBy, returnCondition, returnEquipment, needsInspection } = row;
    return { id: String(_id), reference, repairNumber, recipient, phone, dueOn, depositKop, condition, equipment, signedRef, checkedOutAt: checkedOutAt.toISOString(), checkedOutBy,
        returnedAt: returnedAt?.toISOString(), returnedBy, returnCondition, returnEquipment, needsInspection };
}

function history<T extends { sequence: number }, U>(rows: T[], present: (row: T) => U) {
    const more = rows.length > PAGE_SIZE;
    if (more) rows.pop();
    return { items: rows.map(present), nextBefore: more ? String(rows[PAGE_SIZE - 1].sequence) : undefined };
}

export async function listCatalog(includeArchived: boolean) {
    await connectToDatabase();
    return (await ResourceCatalog.find(includeArchived ? {} : { active: true }).sort({ kind: 1, name: 1, _id: 1 }).lean()).map(catalogView);
}

export async function createCatalogItem(input: z.output<typeof catalogCreate>) {
    await connectToDatabase();
    const code = input.code ?? `${input.kind.toUpperCase()}-${randomBytes(8).toString("hex").toUpperCase()}`;
    return catalogView(await unique(() => ResourceCatalog.create({ ...input, code, ...(input.kind === "part" ? { quantity: 0 } : {}) })));
}

export async function updateCatalogItem(id: string, { version, ...fields }: z.output<typeof catalogPatch>) {
    await connectToDatabase();
    const item = await unique(() => ResourceCatalog.findOneAndUpdate({ _id: objectId(id), version, ...(fields.minimumStock !== undefined && { kind: "part" }) }, { $set: fields, $inc: { version: 1 } }, { new: true }).lean().exec());
    if (!item) throw conflict();
    return catalogView(item);
}

export async function listMovements(id: string, before?: string) {
    await connectToDatabase();
    const itemId = objectId(id);
    if (!(await ResourceCatalog.exists({ _id: itemId, kind: "part" }))) throw notFound();
    return history(await ResourceMovement.find({ itemId, ...beforeSequence(before) }).sort({ sequence: -1 }).limit(PAGE_SIZE + 1).lean(), movementView);
}

export async function recordMovement(id: string, input: z.output<typeof movementInput>, actor: Actor) {
    const itemId = objectId(id);
    const delta = input.kind === "issue" ? -input.quantity : input.quantity;
    return withTransaction(async (session) => {
        const item = await ResourceCatalog.findOneAndUpdate({ _id: itemId, kind: "part", active: true, version: input.version,
            ...(delta < 0 ? { $expr: { $gte: [{ $subtract: ["$quantity", { $ifNull: ["$reserved", 0] }] }, -delta] } } : { quantity: { $lte: MAX_STOCK - delta } }) },
        { $inc: { quantity: delta, version: 1 } }, { session, new: true }).lean();
        if (!item) {
            const current = await ResourceCatalog.findOne({ _id: itemId, kind: "part" }).session(session).lean();
            if (!current) throw notFound();
            if (!current.active || current.version !== input.version) throw conflict();
            throw new RepairError(409, "stock_range", delta < 0 ? "На складі недостатньо деталей." : "Рух перевищить максимальний залишок.");
        }
        if (input.kind !== "receive" && await ServiceJob.exists({ number: input.reference, "reservedParts.partId": id.toLowerCase() }).session(session)) {
            throw new RepairError(409, "resource_conflict", "Деталь зарезервована для цього ремонту. Списання відбудеться після завершення ремонту.");
        }
        const [movement] = await ResourceMovement.create([{ itemId, sequence: item.version, kind: input.kind, reference: input.reference, delta, balance: item.quantity,
            unitCostKop: input.unitCostKop, recordedBy: employee(actor), createdAt: new Date() }], { session });
        return { item: catalogView(item), movement: movementView(movement) };
    });
}

export async function listRentalItems() {
    await connectToDatabase();
    return (await RentalMachine.find().sort({ code: 1 }).lean()).map(rentalView);
}

export async function createRentalItem(input: z.output<typeof rentalCreate>) {
    await connectToDatabase();
    return rentalView(await unique(() => RentalMachine.create({ ...input, brand: normalizeBrand(input.brand), serial: normalizeSerial(input.serial) })));
}

export async function updateRentalItem(id: string, { version, ...fields }: z.output<typeof rentalPatch>) {
    await connectToDatabase();
    if (fields.brand !== undefined) fields.brand = normalizeBrand(fields.brand);
    if (fields.serial !== undefined) fields.serial = normalizeSerial(fields.serial);
    const item = await unique(() => RentalMachine.findOneAndUpdate({ _id: objectId(id), version, current: null }, { $set: fields, $inc: { version: 1 } }, { new: true }).lean().exec());
    if (!item) throw conflict();
    return rentalView(item);
}

export async function listAgreements(id: string, before?: string) {
    await connectToDatabase();
    const itemId = objectId(id);
    if (!(await RentalMachine.exists({ _id: itemId }))) throw notFound();
    return history(await RentalContract.find({ itemId, ...beforeSequence(before) }).sort({ sequence: -1 }).limit(PAGE_SIZE + 1).lean(), agreementView);
}

export async function checkoutRental(id: string, { version, clientPhone, ...fields }: z.output<typeof checkoutInput>, actor: Actor) {
    const itemId = objectId(id);
    const checkedOutAt = new Date();
    if (fields.dueOn < kyivDate.format(checkedOutAt)) throw new RepairError(400, "due_date", "Дата повернення не може бути в минулому.");
    const client = await requireClient(clientPhone);

    return withTransaction(async (session) => {
        if (fields.repairNumber) {
            const visible = visibilityFilter(actor);
            if (!visible || !(await ServiceJob.exists({ ...visible, number: fields.repairNumber }).session(session))) {
                throw new RepairError(404, "job_not_found", "Ремонт за цим номером не знайдено.");
            }
        }
        const agreementId = new Types.ObjectId();
        const reference = `ПМ-${agreementId.toHexString().toUpperCase()}`;
        const item = await RentalMachine.findOneAndUpdate({ _id: itemId, version, current: null, needsInspection: false }, {
            $set: { current: { id: agreementId, reference, dueOn: fields.dueOn }, condition: fields.condition, equipment: fields.equipment },
            $inc: { version: 1 },
        }, { session, new: true }).lean();
        if (!item) throw conflict();
        const [agreement] = await RentalContract.create([{ _id: agreementId, itemId, sequence: item.version, reference, ...fields, recipient: client.name, phone: client.phoneNumber, checkedOutAt, checkedOutBy: employee(actor) }], { session });
        return { item: rentalView(item), agreement: agreementView(agreement) };
    });
}

export async function returnRental(id: string, input: z.output<typeof returnInput>, actor: Actor) {
    const itemId = objectId(id);
    const agreementId = objectId(input.agreementId);
    return withTransaction(async (session) => {
        const item = await RentalMachine.findOneAndUpdate({ _id: itemId, version: input.version, "current.id": agreementId }, {
            $set: { current: null, needsInspection: input.needsInspection, condition: input.returnCondition, equipment: input.returnEquipment },
            $inc: { version: 1 },
        }, { session, new: true }).lean();
        if (!item) throw conflict();
        const agreement = await RentalContract.findOneAndUpdate({ _id: agreementId, itemId, returnedAt: { $exists: false } }, {
            $set: { returnedAt: new Date(), returnedBy: employee(actor), returnCondition: input.returnCondition, returnEquipment: input.returnEquipment, needsInspection: input.needsInspection },
        }, { session, new: true }).lean();
        if (!agreement) throw conflict();
        return { item: rentalView(item), agreement: agreementView(agreement) };
    });
}
