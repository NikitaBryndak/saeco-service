import type { ClientSession } from "mongoose";
import type { Actor } from "@/lib/guards";
import { withTransaction } from "@/lib/mongodb";
import { RepairError } from "@/lib/repair/service";
import Counter from "@/models/counter";
import PartOrder from "@/models/partOrder";
import { ResourceCatalog, ResourceMovement } from "@/models/resource";
import ServiceJob from "@/models/serviceJob";
import JobEvent from "@/models/jobEvent";
import { PUBLIC_EVENT_LABELS } from "@/config/repair";
import { reserveRepairParts } from "./repairStock";
import { MAX_STOCK, type PartOrderLine } from "./types";

export async function partOrderBoard(session: ClientSession) {
    const parts = await ResourceCatalog.find({ kind: "part", active: true }).select("name code quantity minimumStock").sort({ name: 1, _id: 1 }).session(session).lean();
    const open = await PartOrder.find({ closedAt: null }).sort({ createdAt: -1 }).session(session).lean();
    const demandRows = await ServiceJob.aggregate<{ _id: string; quantity: number; repairs: string[] }>([
        { $match: { status: { $in: ["approved", "in_repair", "waiting_parts"] }, cancellation: null } },
        { $unwind: "$repairWriteup.lines" },
        { $match: { "repairWriteup.lines.kind": "part", "repairWriteup.lines.catalogId": { $type: "string" } } },
        { $group: { _id: { item: "$repairWriteup.lines.catalogId", repair: "$number" }, quantity: { $sum: "$repairWriteup.lines.qty" } } },
        { $lookup: { from: ResourceMovement.collection.name, let: { item: { $convert: { input: "$_id.item", to: "objectId", onError: null } }, repair: "$_id.repair" }, pipeline: [
            { $match: { kind: { $in: ["issue", "return"] }, $expr: { $and: [{ $eq: ["$itemId", "$$item"] }, { $eq: ["$reference", "$$repair"] }] } } },
            { $group: { _id: null, delta: { $sum: "$delta" } } },
        ], as: "issued" } },
        { $set: { quantity: { $add: ["$quantity", { $min: [0, { $ifNull: [{ $first: "$issued.delta" }, 0] }] }] } } },
        { $match: { quantity: { $gt: 0 } } },
        { $group: { _id: "$_id.item", quantity: { $sum: "$quantity" }, repairs: { $addToSet: "$_id.repair" } } },
    ]).session(session);
    const demand = new Map(demandRows.map((row) => [row._id, row]));
    const incomingByPart = new Map<string, number>();
    for (const order of open) for (const line of order.lines) incomingByPart.set(line.partId, (incomingByPart.get(line.partId) ?? 0) + line.urgent + line.replenishment);
    const lines: PartOrderLine[] = [];
    for (const part of parts) {
        const partId = String(part._id);
        const stock = part.quantity ?? 0;
        const minimum = part.minimumStock ?? 0;
        const incoming = incomingByPart.get(partId) ?? 0;
        const required = demand.get(partId);
        const afterRepairs = stock + incoming - (required?.quantity ?? 0);
        const urgent = Math.max(0, -afterRepairs);
        const replenishment = Math.max(0, minimum - Math.max(0, afterRepairs));
        if (urgent || replenishment) lines.push({ partId, name: part.name, code: part.code, stock, minimum, incoming, urgent, replenishment, repairs: urgent ? required?.repairs.sort() ?? [] : [] });
    }
    const closed = await PartOrder.find({ closedAt: { $ne: null } }).sort({ closedAt: -1 }).limit(10).session(session).lean();
    return { lines, orders: [...open, ...closed].map(({ _id, createdAt, closedAt, createdBy, lines }) => ({ id: String(_id), createdAt: createdAt.toISOString(), closedAt: closedAt?.toISOString(), createdBy, lines })) };
}

export async function createPartOrder(actor: Actor, selection: readonly { partId: string; quantity: number }[]) {
    await Counter.init();
    return withTransaction(async (session) => {
        await Counter.updateOne({ name: "part-orders" }, { $inc: { value: 1 } }, { upsert: true, session });
        const { lines: suggestions } = await partOrderBoard(session);
        const byId = new Map(suggestions.map((line) => [line.partId, line]));
        const lines = selection.map(({ partId, quantity }) => {
            const line = byId.get(partId);
            if (!line) throw new RepairError(409, "conflict", "Потреба в запчастинах змінилася. Перевірте список і спробуйте ще раз.");
            const urgent = Math.min(line.urgent, quantity);
            return { ...line, urgent, replenishment: quantity - urgent };
        });
        const [order] = await PartOrder.create([{ lines, createdAt: new Date(), createdBy: actor.name || actor.phone }], { session });
        return { id: String(order._id) };
    });
}

export async function closePartOrder(id: string, actor: Actor) {
    return withTransaction(async (session) => {
        await Counter.updateOne({ name: "part-orders" }, { $inc: { value: 1 } }, { session });
        const at = new Date();
        const order = await PartOrder.findOneAndUpdate({ _id: id, closedAt: null }, { $set: { closedAt: at } }, { session }).lean();
        if (!order) throw new RepairError(409, "conflict", "Замовлення вже закрито або не знайдено.");
        const movements = [];
        for (const line of order.lines) {
            const delta = line.urgent + line.replenishment;
            const item = await ResourceCatalog.findOneAndUpdate(
                { _id: line.partId, kind: "part", quantity: { $lte: MAX_STOCK - delta } },
                { $inc: { quantity: delta, version: 1 } }, { new: true, session },
            ).lean();
            if (!item) throw new RepairError(409, "stock_range", `Не вдалося оприбуткувати «${line.name}»: перевірте позицію та максимальний залишок.`);
            movements.push({ itemId: item._id, sequence: item.version, kind: "receive", reference: `Замовлення ${id}`, delta, balance: item.quantity, recordedBy: actor.name || actor.phone, createdAt: at });
        }
        await ResourceMovement.insertMany(movements, { session });
        const waiting = await ServiceJob.find({
            status: "waiting_parts", cancellation: null,
            "repairWriteup.lines": { $elemMatch: { kind: "part", catalogId: { $in: order.lines.map((line) => line.partId) } } },
        }).sort({ receivedAt: 1, _id: 1 }).session(session).lean();
        for (const job of waiting) {
            const parts = await reserveRepairParts(job, session);
            if (!parts) continue;
            await ServiceJob.updateOne({ _id: job._id }, {
                $set: { status: "in_repair", repairStartedAt: job.repairStartedAt ?? at, reservedParts: parts },
                $unset: { partNote: "" }, $inc: { version: 1 },
            }, { session });
            await JobEvent.create([{
                jobId: job._id, number: job.number, at, kind: "parts_arrived", byPhone: actor.phone, byName: actor.name, byRole: actor.role,
                fromStatus: "waiting_parts", toStatus: "in_repair", text: "Деталі отримано, ремонт продовжено", publicLabel: PUBLIC_EVENT_LABELS.parts_arrived,
                data: { partOrderId: id },
            }], { session });
        }
        return { closed: true };
    });
}
