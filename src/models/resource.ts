import mongoose, { Schema } from "mongoose";
import { CATALOG_KINDS, MAX_STOCK, MOVEMENT_KINDS, STOCK_PLACES } from "@/lib/resources/types";
import type { CatalogItemView, RentalAgreementView, RentalItemView, StockMovementView } from "@/lib/resources/types";

type CatalogItem = Omit<CatalogItemView, "id">;
const catalogSchema = new Schema<CatalogItem>({
    kind: { type: String, enum: CATALOG_KINDS, required: true },
    name: { type: String, required: true },
    code: { type: String, required: true },
    price: { type: Number, required: true, min: 0 },
    active: { type: Boolean, required: true, default: true },
    version: { type: Number, required: true, default: 0 },
    quantity: { type: Number, min: 0, max: MAX_STOCK },
    minimumStock: { type: Number, min: 0, max: MAX_STOCK },
    reserved: { type: Number, min: 0, max: MAX_STOCK },
    shop: { type: Number, min: 0, max: MAX_STOCK },
    workshop: { type: Number, min: 0, max: MAX_STOCK },
    category: { type: String, trim: true },
    brand: { type: String, trim: true },
}, { timestamps: true });
catalogSchema.index({ code: 1 }, { unique: true });
catalogSchema.index({ active: 1, kind: 1, name: 1 });

interface StockMovement extends Omit<StockMovementView, "id" | "createdAt"> {
    itemId: mongoose.Types.ObjectId;
    sequence: number;
    createdAt: Date;
}
const movementSchema = new Schema<StockMovement>({
    itemId: { type: Schema.Types.ObjectId, required: true },
    sequence: { type: Number, required: true },
    kind: { type: String, enum: MOVEMENT_KINDS, required: true },
    reference: { type: String, required: true },
    delta: { type: Number, required: true },
    balance: { type: Number, required: true, min: 0, max: MAX_STOCK },
    unitCostKop: { type: Number, min: 0 },
    from: { type: String, enum: STOCK_PLACES },
    to: { type: String, enum: STOCK_PLACES },
    quantity: { type: Number, min: 0, max: MAX_STOCK },
    recordedBy: { type: String, required: true },
    createdAt: { type: Date, required: true },
});
movementSchema.index({ itemId: 1, sequence: -1 }, { unique: true });
movementSchema.index({ kind: 1, createdAt: -1, _id: -1 });

interface RentalItem extends Omit<RentalItemView, "id" | "state" | "current"> {
    needsInspection: boolean;
    current: { id: mongoose.Types.ObjectId; reference: string; dueOn: string } | null;
}
const rentalSchema = new Schema<RentalItem>({
    code: { type: String, required: true, unique: true },
    brand: { type: String, required: true },
    model: { type: String, required: true },
    serial: { type: String, required: true, unique: true },
    condition: { type: String, required: true },
    equipment: { type: String, required: true },
    version: { type: Number, required: true, default: 0 },
    needsInspection: { type: Boolean, required: true, default: false },
    current: { type: new Schema({ id: { type: Schema.Types.ObjectId, required: true }, reference: { type: String, required: true }, dueOn: { type: String, required: true } }, { _id: false }), default: null },
}, { timestamps: true });

interface RentalAgreement extends Omit<RentalAgreementView, "id" | "checkedOutAt" | "returnedAt"> {
    itemId: mongoose.Types.ObjectId;
    sequence: number;
    checkedOutAt: Date;
    returnedAt?: Date;
}
const agreementSchema = new Schema<RentalAgreement>({
    itemId: { type: Schema.Types.ObjectId, required: true },
    sequence: { type: Number, required: true },
    reference: { type: String, required: true, unique: true },
    repairNumber: String,
    recipient: { type: String, required: true },
    phone: { type: String, required: true },
    dueOn: { type: String, required: true },
    depositKop: { type: Number, required: true, min: 0 },
    condition: { type: String, required: true },
    equipment: { type: String, required: true },
    signedRef: { type: String, required: true },
    checkedOutAt: { type: Date, required: true },
    checkedOutBy: { type: String, required: true },
    returnedAt: Date,
    returnedBy: String,
    returnCondition: String,
    returnEquipment: String,
    needsInspection: Boolean,
});
agreementSchema.index({ itemId: 1, sequence: -1 }, { unique: true });

export const ResourceCatalog = (mongoose.models.ResourceCatalog as mongoose.Model<CatalogItem>) || mongoose.model("ResourceCatalog", catalogSchema);
export const ResourceMovement = (mongoose.models.ResourceMovement as mongoose.Model<StockMovement>) || mongoose.model("ResourceMovement", movementSchema);
export const RentalMachine = (mongoose.models.RentalMachine as mongoose.Model<RentalItem>) || mongoose.model("RentalMachine", rentalSchema);
export const RentalContract = (mongoose.models.RentalContract as mongoose.Model<RentalAgreement>) || mongoose.model("RentalContract", agreementSchema);
