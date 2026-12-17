import mongoose, { Schema } from "mongoose";

export interface INotification {
    userPhone: string;
    jobId?: mongoose.Types.ObjectId;
    number?: string;
    type: string;
    message: string;
    linkPath: string | null;
    read: boolean;
    createdAt: Date;
}

const notificationSchema = new Schema(
    {
        userPhone: { type: String, required: true },
        jobId: { type: Schema.Types.ObjectId, ref: "ServiceJob" },
        number: String,
        type: { type: String, required: true },
        message: { type: String, required: true },
        linkPath: { type: String, default: null },
        read: { type: Boolean, default: false },
    },
    { timestamps: { createdAt: true, updatedAt: false } },
);
notificationSchema.index({ userPhone: 1, read: 1, createdAt: -1 });

const Notification = (mongoose.models.Notification as mongoose.Model<INotification>) || mongoose.model<INotification>("Notification", notificationSchema);
export default Notification;
