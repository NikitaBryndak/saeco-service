import mongoose, { Schema } from "mongoose";
import type { PartOrder } from "@/lib/resources/types";

type StoredOrder = Omit<PartOrder, "id" | "createdAt" | "closedAt"> & { createdAt: Date; closedAt?: Date };
const line = new Schema<PartOrder["lines"][number]>({
    partId: { type: String, required: true }, name: { type: String, required: true }, code: { type: String, required: true },
    stock: Number, minimum: Number, incoming: Number, urgent: Number, replenishment: Number, repairs: [String],
}, { _id: false });
const schema = new Schema<StoredOrder>({
    lines: { type: [line], required: true }, createdAt: { type: Date, required: true }, createdBy: { type: String, required: true }, closedAt: Date,
});
schema.index({ closedAt: 1, createdAt: -1 });
export default (mongoose.models.PartOrder as mongoose.Model<StoredOrder>) || mongoose.model<StoredOrder>("PartOrder", schema);
