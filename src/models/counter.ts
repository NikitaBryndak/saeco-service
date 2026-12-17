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

/** Next value of a named counter (starts at 1). Safe under concurrency; gaps are possible if the caller later aborts. */
export async function nextCounterValue(name: string): Promise<number> {
    const doc = await Counter.findOneAndUpdate({ name }, { $inc: { value: 1 } }, { new: true, upsert: true, setDefaultsOnInsert: true }).lean();
    return doc!.value;
}

/** Migration primitive only (no runtime caller). Floor is the last occupied value, not the next one. */
export async function raiseCounterFloor(name: string, floor: number, session?: mongoose.ClientSession): Promise<void> {
    if (!Number.isSafeInteger(floor) || floor < 0 || floor >= Number.MAX_SAFE_INTEGER) {
        throw new RangeError("Counter floor must leave room for the next safe integer");
    }
    await Counter.updateOne({ name }, { $max: { value: floor } }, { upsert: true, setDefaultsOnInsert: false, session });
}
