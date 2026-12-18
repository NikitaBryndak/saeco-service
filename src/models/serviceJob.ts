import { isDeepStrictEqual } from "node:util";
import mongoose, { Schema } from "mongoose";
import { ACCESSORIES, CANCELLATION_KINDS, FAULT_CATEGORIES, JOB_SOURCES, MISSING_ACCESSORIES, QUOTE_LINE_KINDS, REPAIR_STATUSES, URGENCIES, type Accessory, type FaultCategory, type MissingAccessory, type RepairStatus, type Urgency, type JobSource, type ApprovalChannel, type CancellationKind } from "@/config/repair";
import type { QuoteLine } from "@/lib/repair/quote";

export interface IQuote {
    version: number;
    lines: QuoteLine[];
    discountPercent: number;
    subtotalKop: number;
    discountKop: number;
    totalKop: number;
    clientNote: string;
    issuedAt: Date;
    issuedBy: string;
    issuedByName: string;
    validUntil: Date;
    approvedVersion?: number;
    approvedAt?: Date;
    approvedBy?: string;
    approvalChannel?: ApprovalChannel;
}

export interface RepairWriteup {
    from: "diagnosing" | "in_repair";
    lines: { kind: "work" | "part"; title: string; qty: number; unitPriceKop: number; catalogId?: string }[];
    totalKop: number;
    discountKop: number;
    consentChannel?: "phone" | "in_person";
    approvedAt?: Date;
}

export interface ICancellation {
    kind: CancellationKind;
    reason: string;
    at: Date;
    by: string;
    byName: string;
    channel?: ApprovalChannel;
}

const WALK_IN_ACTIVATION_STATES = ["not_requested", "pending", "sent", "mocked", "already_active", "failed"] as const;
export type WalkInActivationState = (typeof WALK_IN_ACTIVATION_STATES)[number];

interface IWalkInRequest {
    key: string;
    fingerprint: string;
    activation: WalkInActivationState;
}

export interface IServiceJob {
    number: string;
    publicToken: string;
    source: JobSource;
    clientName: string;
    clientPhone: string;
    description: string;
    device: { brand: string; model: string; serial: string };
    urgency: Urgency;
    faultCategory: FaultCategory | "";
    accessories: Accessory[];
    missingAccessories?: MissingAccessory[];
    status: RepairStatus;
    assignedMaster: string | null;
    assignedMasterName: string;
    diagnosis: string;
    proposedLines: QuoteLine[];
    quote: IQuote | null;
    repairWriteup?: RepairWriteup;
    reservedParts?: { partId: string; quantity: number }[];
    intakeNote?: string;
    partNote?: string;
    labourMinutes?: number;
    workNote?: string;
    qaRejectReason?: string;
    handoverNote?: string;
    cancellation: ICancellation | null;
    slaDueAt?: Date;
    receivedAt?: Date;
    receivedBy?: string;
    benchStartedAt?: Date;
    repairStartedAt?: Date;
    readyAt?: Date;
    paidAt?: Date;
    closedAt?: Date;
    createdBy: string;
    walkInRequest?: IWalkInRequest;
    /** Optimistic-concurrency counter, bumped on every transition. */
    version: number;
    createdAt: Date;
    updatedAt: Date;
}

const lineSchema = new Schema(
    {
        kind: { type: String, enum: QUOTE_LINE_KINDS, required: true },
        label: { type: String, required: true },
        quantity: { type: Number, required: true },
        unitKop: { type: Number, required: true },
    },
    { _id: false },
);

const quoteSchema = new Schema(
    {
        version: { type: Number, required: true },
        lines: { type: [lineSchema], default: [] },
        discountPercent: { type: Number, default: 0 },
        subtotalKop: { type: Number, required: true },
        discountKop: { type: Number, required: true },
        totalKop: { type: Number, required: true },
        clientNote: { type: String, default: "" },
        issuedAt: { type: Date, required: true },
        issuedBy: { type: String, required: true },
        issuedByName: { type: String, default: "" },
        validUntil: { type: Date, required: true },
        approvedVersion: Number,
        approvedAt: Date,
        approvedBy: String,
        approvalChannel: String,
    },
    { _id: false },
);

const writeupLineSchema = new Schema({
    kind: { type: String, enum: ["work", "part"], required: true },
    title: { type: String, required: true },
    qty: { type: Number, required: true },
    unitPriceKop: { type: Number, required: true },
    catalogId: String,
}, { _id: false });

const repairWriteupSchema = new Schema({
    from: { type: String, enum: ["diagnosing", "in_repair"], required: true },
    lines: { type: [writeupLineSchema], required: true },
    totalKop: { type: Number, required: true },
    discountKop: { type: Number, required: true },
    consentChannel: { type: String, enum: ["phone", "in_person"] },
    approvedAt: Date,
}, { _id: false });

const cancellationSchema = new Schema(
    {
        kind: { type: String, enum: CANCELLATION_KINDS, required: true },
        reason: { type: String, default: "" },
        at: { type: Date, required: true },
        by: { type: String, required: true },
        byName: { type: String, default: "" },
        channel: String,
    },
    { _id: false },
);

const walkInRequestSchema = new Schema<IWalkInRequest>(
    {
        key: { type: String, required: true },
        fingerprint: { type: String, required: true },
        activation: { type: String, required: true, enum: WALK_IN_ACTIVATION_STATES },
    },
    { _id: false },
);

const serviceJobSchema = new Schema(
    {
        number: { type: String, required: true, unique: true },
        publicToken: { type: String, required: true, unique: true },
        source: { type: String, enum: JOB_SOURCES, default: "web" },
        clientName: { type: String, required: true },
        clientPhone: { type: String, required: true, index: true },
        description: { type: String, required: true },
        device: {
            brand: { type: String, default: "" },
            model: { type: String, default: "" },
            serial: { type: String, default: "" },
        },
        urgency: { type: String, enum: URGENCIES, default: "normal" },
        faultCategory: { type: String, enum: [...FAULT_CATEGORIES, ""], default: "" },
        accessories: { type: [{ type: String, enum: ACCESSORIES }], default: [] },
        missingAccessories: { type: [{ type: String, enum: MISSING_ACCESSORIES }], default: undefined },
        status: { type: String, enum: REPAIR_STATUSES, required: true, default: "pool" },
        assignedMaster: { type: String, default: null },
        assignedMasterName: { type: String, default: "" },
        diagnosis: { type: String, default: "" },
        proposedLines: { type: [lineSchema], default: [] },
        quote: { type: quoteSchema, default: null },
        repairWriteup: repairWriteupSchema,
        reservedParts: { type: [new Schema({ partId: String, quantity: Number }, { _id: false })], default: undefined },
        intakeNote: String,
        partNote: String,
        labourMinutes: Number,
        workNote: String,
        qaRejectReason: String,
        handoverNote: String,
        cancellation: { type: cancellationSchema, default: null },
        slaDueAt: Date,
        receivedAt: Date,
        receivedBy: String,
        benchStartedAt: Date,
        repairStartedAt: Date,
        readyAt: Date,
        paidAt: Date,
        closedAt: Date,
        createdBy: { type: String, default: "public" },
        walkInRequest: { type: walkInRequestSchema, select: false },
        version: { type: Number, default: 0 },
    },
    { timestamps: true, minimize: false },
);

serviceJobSchema.index({ status: 1, createdAt: -1 });
serviceJobSchema.index({ status: 1, "device.brand": 1, readyAt: -1 }, { collation: { locale: "en", strength: 2 } });
serviceJobSchema.index({ assignedMaster: 1, status: 1 });
serviceJobSchema.index({ clientPhone: 1, createdAt: -1 });
serviceJobSchema.index({ slaDueAt: 1 }, { sparse: true });
serviceJobSchema.index({ "device.serial": 1 }, { sparse: true });
serviceJobSchema.index({ urgency: -1, updatedAt: 1 });
serviceJobSchema.index({ closedAt: -1 }, { sparse: true });

// This index is provisioned separately (docs/walk-in-index.md). Do not add it to Mongoose autoIndex.
const walkInRequestIndexName = "walk_in_actor_key_unique";
const walkInRequestIndexKeys = [["createdBy", 1], ["walkInRequest.key", 1]];
const walkInRequestIndexFilter = { "walkInRequest.key": { $type: "string" } };

const ServiceJob = (mongoose.models.ServiceJob as mongoose.Model<IServiceJob>) || mongoose.model<IServiceJob>("ServiceJob", serviceJobSchema);
export default ServiceJob;

/** Fail closed on the primary. Do not cache success across index changes or failover. */
export async function verifyWalkInRequestIndex(): Promise<void> {
    const db = ServiceJob.db.db;
    if (!db) throw new Error("Walk-in request index unavailable");

    // Request build UUIDs so an in-progress build cannot be mistaken for an installed constraint.
    const indexes = await db.runCursorCommand(
        { listIndexes: ServiceJob.collection.name, includeBuildUUIDs: true },
        { readPreference: "primary" },
    ).toArray();
    const valid = indexes.some((index) => index.name === walkInRequestIndexName
        && index.unique === true && !index.buildUUID
        && (!index.collation || index.collation.locale === "simple")
        && isDeepStrictEqual(Object.entries(index.key ?? {}), walkInRequestIndexKeys)
        && isDeepStrictEqual(index.partialFilterExpression, walkInRequestIndexFilter));
    if (!valid) throw new Error("Walk-in request index unavailable");
}
