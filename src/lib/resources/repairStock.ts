import { Types, isObjectIdOrHexString, type ClientSession } from "mongoose";
import { ResourceCatalog, ResourceMovement } from "@/models/resource";
import type { IServiceJob } from "@/models/serviceJob";
import { consume as takePieces, placesOf, totalOf } from "./stock";

export type ReservedPart = { partId: string; quantity: number };

/** Reserve the entire outstanding bill of materials, or leave every part untouched. */
export async function reserveRepairParts(job: Pick<IServiceJob, "repairWriteup" | "number">, session: ClientSession): Promise<ReservedPart[] | null> {
    const needed = new Map<string, number>();
    for (const line of job.repairWriteup?.lines ?? []) {
        if (line.kind !== "part" || !line.catalogId) continue;
        if (!isObjectIdOrHexString(line.catalogId)) return null;
        const id = line.catalogId.toLowerCase();
        needed.set(id, (needed.get(id) ?? 0) + line.qty);
    }
    if (!needed.size) return [];
    const ids = [...needed.keys()].map((id) => new Types.ObjectId(id));
    const issued = await ResourceMovement.aggregate<{ _id: Types.ObjectId; delta: number }>([
        { $match: { itemId: { $in: ids }, reference: job.number, kind: { $in: ["issue", "return"] } } },
        { $group: { _id: "$itemId", delta: { $sum: "$delta" } } },
    ]).session(session);
    for (const { _id, delta } of issued) if (delta < 0) needed.set(String(_id), Math.max(0, needed.get(String(_id))! + delta));
    const items = await ResourceCatalog.find({ _id: { $in: ids }, kind: "part" }).session(session).lean();
    const byId = new Map(items.map((item) => [String(item._id), item]));
    const reserved: ReservedPart[] = [];
    for (const [partId, quantity] of needed) {
        if (!quantity) continue;
        const item = byId.get(partId);
        if (!item || (item.quantity ?? 0) - (item.reserved ?? 0) < quantity) return null;
        reserved.push({ partId, quantity });
    }
    for (const { partId, quantity } of reserved) {
        await ResourceCatalog.updateOne({ _id: partId }, { $inc: { reserved: quantity, version: 1 } }, { session });
    }
    return reserved;
}

export async function settleRepairParts(parts: readonly ReservedPart[], reference: string, recordedBy: string, at: Date, consume: boolean, session: ClientSession) {
    for (const { partId, quantity } of parts) {
        const held = await ResourceCatalog.findOne({ _id: partId, reserved: { $gte: quantity } }).session(session).lean();
        if (!held) throw new Error("Repair stock reservation is inconsistent");
        const places = consume ? takePieces(placesOf(held), quantity) : null;
        const item = await ResourceCatalog.findOneAndUpdate({ _id: partId, version: held.version },
            { $inc: { reserved: -quantity, version: 1 }, ...(places ? { $set: { quantity: totalOf(places), shop: places.shop, workshop: places.workshop } } : {}) },
            { session, new: true }).lean();
        if (!item) throw new Error("Repair stock reservation is inconsistent");
        if (consume) await ResourceMovement.create([{ itemId: item._id, sequence: item.version, kind: "issue", reference,
            delta: -quantity, balance: item.quantity, recordedBy, createdAt: at }], { session });
    }
}
