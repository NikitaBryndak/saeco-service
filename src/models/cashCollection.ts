import mongoose, { Schema } from "mongoose";

interface CashCollection {
    amountKop: number;
    requestedAt: Date;
    requestedBy: string;
    requestedByPhone: string;
    confirmedAt?: Date;
    confirmedBy?: string;
    confirmedByPhone?: string;
}

const schema = new Schema<CashCollection>({
    amountKop: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    requestedAt: { type: Date, required: true },
    requestedBy: { type: String, required: true },
    requestedByPhone: { type: String, required: true },
    confirmedAt: Date,
    confirmedBy: String,
    confirmedByPhone: String,
});
schema.index({ confirmedAt: 1, requestedAt: 1 });

export default (mongoose.models.CashCollection as mongoose.Model<CashCollection>) || mongoose.model<CashCollection>("CashCollection", schema);
