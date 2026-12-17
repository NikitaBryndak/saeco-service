import mongoose, { Schema } from "mongoose";

/**
 * Append-only timeline of a job. Rows are only ever inserted (never updated or deleted by application code).
 * `publicLabel` is a fixed catalogue string safe to show on the tracking page; `text` is internal and may hold
 * free-form staff input.
 */
export interface IJobEvent {
    jobId: mongoose.Types.ObjectId;
    number: string;
    at: Date;
    kind: string;
    byPhone: string;
    byName: string;
    byRole: string;
    fromStatus: string;
    toStatus: string;
    text: string;
    publicLabel: string | null;
    data: Record<string, unknown>;
}

const jobEventSchema = new Schema(
    {
        jobId: { type: Schema.Types.ObjectId, ref: "ServiceJob", required: true, index: true },
        number: { type: String, required: true },
        at: { type: Date, required: true, default: () => new Date() },
        kind: { type: String, required: true },
        byPhone: { type: String, default: "" },
        byName: { type: String, default: "" },
        byRole: { type: String, default: "" },
        fromStatus: { type: String, default: "" },
        toStatus: { type: String, default: "" },
        text: { type: String, default: "" },
        publicLabel: { type: String, default: null },
        data: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: false, minimize: false },
);
jobEventSchema.index({ jobId: 1, at: 1 });

const JobEvent = (mongoose.models.JobEvent as mongoose.Model<IJobEvent>) || mongoose.model<IJobEvent>("JobEvent", jobEventSchema);
export default JobEvent;
