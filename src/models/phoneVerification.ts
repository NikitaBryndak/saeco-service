import mongoose, { Schema } from "mongoose";
import { OTP_EXPIRY_MS } from "@/config/constants";

export const OTP_PURPOSES = ["register", "forgot-password"] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export interface IPhoneVerification {
    phoneNumber: string;
    otpHash: string;
    expiresAt: Date;
    attempts: number;
    verified: boolean;
    verifiedAt?: Date;
    purpose: OtpPurpose;
}

const phoneVerificationSchema = new Schema(
    {
        phoneNumber: { type: String, required: true, index: true },
        otpHash: { type: String, required: true },
        expiresAt: { type: Date, required: true, default: () => new Date(Date.now() + OTP_EXPIRY_MS) },
        attempts: { type: Number, default: 0 },
        verified: { type: Boolean, default: false },
        verifiedAt: { type: Date },
        purpose: { type: String, enum: OTP_PURPOSES, default: "register", index: true },
    },
    { timestamps: true },
);
// Auto-delete one hour after expiry (verified records stay usable for OTP_VERIFIED_TTL_MS < 1h + expiry).
phoneVerificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });

const PhoneVerification =
    (mongoose.models.PhoneVerification as mongoose.Model<IPhoneVerification>) ||
    mongoose.model<IPhoneVerification>("PhoneVerification", phoneVerificationSchema);
export default PhoneVerification;
