import mongoose, { Schema } from "mongoose";
import { ATTACHMENT_KINDS, type AttachmentKind } from "@/config/repair";

/** Metadata of a photo; the bytes live in GridFS (bucket "jobfiles") under `fileId`. */
export interface IJobAttachment {
    jobId: mongoose.Types.ObjectId;
    number: string;
    fileId: mongoose.Types.ObjectId;
    contentType: string;
    size: number;
    kind: AttachmentKind;
    caption: string;
    /** Shown to the client in their cabinet. Default is staff-only. */
    clientVisible: boolean;
    originalName: string;
    uploadedBy: string;
    uploadedByName: string;
    createdAt: Date;
}

const jobAttachmentSchema = new Schema(
    {
        jobId: { type: Schema.Types.ObjectId, ref: "ServiceJob", required: true },
        number: { type: String, required: true },
        fileId: { type: Schema.Types.ObjectId, required: true },
        contentType: { type: String, required: true },
        size: { type: Number, required: true },
        kind: { type: String, enum: ATTACHMENT_KINDS, default: "other" },
        caption: { type: String, default: "", maxlength: 200 },
        clientVisible: { type: Boolean, default: false },
        originalName: { type: String, default: "" },
        uploadedBy: { type: String, required: true },
        uploadedByName: { type: String, default: "" },
    },
    { timestamps: { createdAt: true, updatedAt: false } },
);
jobAttachmentSchema.index({ jobId: 1, createdAt: 1 });

const JobAttachment = (mongoose.models.JobAttachment as mongoose.Model<IJobAttachment>) || mongoose.model<IJobAttachment>("JobAttachment", jobAttachmentSchema);
export default JobAttachment;
