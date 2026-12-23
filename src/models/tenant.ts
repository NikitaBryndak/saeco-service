import mongoose, { Schema } from "mongoose";
import type { Rate } from "@/lib/tenants/months";

export interface ITenant {
    name: string;
    rates: Rate[];
    version: number;
}

const tenantSchema = new Schema<ITenant>({
    name: { type: String, required: true, trim: true },
    rates: { type: [new Schema<Rate>({ from: { type: String, required: true }, amountsKop: [{ type: Number, min: 1, validate: Number.isSafeInteger }] }, { _id: false })], required: true },
    version: { type: Number, required: true, default: 0 },
}, { timestamps: true });
tenantSchema.index({ name: 1 }, { unique: true });

export default (mongoose.models.Tenant as mongoose.Model<ITenant>) || mongoose.model<ITenant>("Tenant", tenantSchema);
