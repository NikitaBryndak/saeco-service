import mongoose, { Schema } from "mongoose";
import { PAYMENT_ACCOUNTS, CONTACT_OUTCOMES, type PaymentAccount, type ContactOutcome } from "@/lib/books/types";

export interface IBooksCase {
    _id: mongoose.Types.ObjectId;
    contact?: { outcome: ContactOutcome; note?: string; appointmentAt?: Date; at: Date; by: string };
    payment?: {
        method: PaymentAccount | "no_charge";
        amountKop: number;
        reference?: string;
        recordedAt: Date;
        recordedBy: string;
        confirmedAt?: Date;
        confirmedBy?: string;
        statementReference?: string;
    };
    handover?: { recipient: string; note?: string; at: Date; by: string };
}

const booksCaseSchema = new Schema<IBooksCase>({
    _id: { type: Schema.Types.ObjectId, ref: "ServiceJob", required: true },
    contact: new Schema({
        outcome: { type: String, enum: CONTACT_OUTCOMES, required: true },
        note: String,
        appointmentAt: Date,
        at: { type: Date, required: true },
        by: { type: String, required: true },
    }, { _id: false }),
    payment: new Schema({
        method: { type: String, enum: [...PAYMENT_ACCOUNTS, "no_charge"], required: true },
        amountKop: { type: Number, min: 0, validate: Number.isSafeInteger, required: true },
        reference: String,
        recordedAt: { type: Date, required: true },
        recordedBy: { type: String, required: true },
        confirmedAt: Date,
        confirmedBy: String,
        statementReference: String,
    }, { _id: false }),
    handover: new Schema({
        recipient: { type: String, required: true },
        note: String,
        at: { type: Date, required: true },
        by: { type: String, required: true },
    }, { _id: false }),
});

const BooksCase = (mongoose.models.BooksCase as mongoose.Model<IBooksCase>) || mongoose.model<IBooksCase>("BooksCase", booksCaseSchema);
export default BooksCase;
