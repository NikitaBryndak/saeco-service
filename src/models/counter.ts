import mongoose, { Schema } from "mongoose";

interface ICounter {
    name: string;
    value: number;
}

/** Named monotonic counters (human-readable job numbers). Incremented atomically with $inc + upsert. */
const counterSchema = new Schema<ICounter>({
    name: { type: String, required: true, unique: true },
    value: { type: Number, default: 0 },
});

const Counter = (mongoose.models.Counter as mongoose.Model<ICounter>) || mongoose.model<ICounter>("Counter", counterSchema);
export default Counter;

/** Apply the cutover floor before allocating a repair number. Concurrent starts cannot rewind it. */
export async function initializeRepairNumber(): Promise<void> {
    const configured = process.env.REPAIR_START_NUMBER;
    if (!configured) return;
    const start = Number(configured);
    if (!/^[0-9]+$/.test(configured) || !Number.isSafeInteger(start) || start < 1) {
        throw new Error("REPAIR_START_NUMBER must be a positive safe integer.");
    }
    await Counter.init();
    try {
        await Counter.updateOne({ name: "repair-job" }, { $max: { value: start - 1 } }, { upsert: true, setDefaultsOnInsert: false });
    } catch (error) {
        if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) throw error;
        await Counter.updateOne({ name: "repair-job" }, { $max: { value: start - 1 } });
    }
}

/** Next value of a named counter (starts at 1). Safe under concurrency; gaps are possible if the caller later aborts. */
export async function nextCounterValue(name: string): Promise<number> {
    await Counter.init();
    const update = { $inc: { value: 1 } };
    try {
        const doc = await Counter.findOneAndUpdate({ name }, update, { new: true, upsert: true }).lean();
        return doc!.value;
    } catch (error) {
        if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) throw error;
        const doc = await Counter.findOneAndUpdate({ name }, update, { new: true }).lean();
        return doc!.value;
    }
}

/** Migration primitive only (no runtime caller). Floor is the last occupied value, not the next one. */
export async function raiseCounterFloor(name: string, floor: number, session?: mongoose.ClientSession): Promise<void> {
    if (!Number.isSafeInteger(floor) || floor < 0 || floor >= Number.MAX_SAFE_INTEGER) {
        throw new RangeError("Counter floor must leave room for the next safe integer");
    }
    await Counter.updateOne({ name }, { $max: { value: floor } }, { upsert: true, setDefaultsOnInsert: false, session });
}
