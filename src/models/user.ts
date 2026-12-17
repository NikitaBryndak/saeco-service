import mongoose, { Schema } from "mongoose";

export interface IUser {
    name: string;
    phoneNumber: string; // canonical "+380…"; the identity key (see lib/phone.ts)
    email?: string;
    /** bcrypt hash. Absent on manager-created pending accounts until the client activates via the SMS link. */
    password?: string;
    role: string;
    /** Deactivated users cannot sign in and lose all page access on the next token refresh. */
    active: boolean;
    /** SHA-256 of the activation token (the token itself is never stored) and its expiry. */
    activationTokenHash?: string;
    activationExpiresAt?: Date;
    activationSends?: Date[];
    createdAt?: Date;
    updatedAt?: Date;
}

const userSchema = new Schema(
    {
        name: { type: String, required: true, trim: true },
        phoneNumber: { type: String, required: true, unique: true, index: true },
        email: { type: String, required: false, trim: true, lowercase: true },
        password: { type: String, required: false },
        role: { type: String, default: "client", index: true },
        active: { type: Boolean, default: true },
        activationTokenHash: { type: String, index: { unique: true, sparse: true } },
        activationExpiresAt: { type: Date },
        activationSends: { type: [Date], default: [] },
    },
    { timestamps: true },
);

const User = (mongoose.models.User as mongoose.Model<IUser>) || mongoose.model<IUser>("User", userSchema);
export default User;
