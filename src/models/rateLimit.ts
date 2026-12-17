import mongoose, { Schema } from "mongoose";

/**
 * DB-backed rate-limit counter shared across serverless instances.
 * key = `${namespace}:${identifier}`. A TTL index removes expired windows, so no cleanup job is needed.
 */
const rateLimitSchema = new Schema({
    key: { type: String, required: true, unique: true },
    count: { type: Number, default: 0 },
    resetAt: { type: Date, required: true },
});
rateLimitSchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

const RateLimit = mongoose.models.RateLimit || mongoose.model("RateLimit", rateLimitSchema);
export default RateLimit;
