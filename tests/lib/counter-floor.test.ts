import { expect, it } from "vitest";
import Counter, { nextCounterValue, raiseCounterFloor } from "@/models/counter";
import { withTransaction } from "@/lib/mongodb";

it("initializes a named counter at a floor and allocates the value after it", async () => {
    await Counter.init();
    await withTransaction((session) => raiseCounterFloor("counter-floor-test", 42, session));
    expect(await nextCounterValue("counter-floor-test")).toBe(43);
});

it("does not lower an initialized counter while increments and competing floors run", async () => {
    await Counter.init();
    expect(await nextCounterValue("counter-floor-race")).toBe(1);
    const [a, b] = await Promise.all([
        nextCounterValue("counter-floor-race"),
        nextCounterValue("counter-floor-race"),
        raiseCounterFloor("counter-floor-race", 200),
        raiseCounterFloor("counter-floor-race", 100),
    ]);
    expect(a).not.toBe(b);
    const before = await Counter.findOne({ name: "counter-floor-race" }).lean();
    expect(before!.value).toBeGreaterThanOrEqual(200);
    await raiseCounterFloor("counter-floor-race", 5);
    expect(await nextCounterValue("counter-floor-race")).toBe(before!.value + 1);
});

it("rejects invalid floors without creating a counter", async () => {
    for (const floor of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
        await expect(raiseCounterFloor("counter-floor-invalid", floor)).rejects.toThrow(RangeError);
    }
    expect(await Counter.exists({ name: "counter-floor-invalid" })).toBeNull();
});
