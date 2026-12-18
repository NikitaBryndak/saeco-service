import { afterEach, expect, it, vi } from "vitest";
import { initializeRepairNumber, nextCounterValue } from "@/models/counter";
import ServiceJob from "@/models/serviceJob";
import { readySms } from "@/lib/repair/ready-sms";
import { sendSMS } from "@/lib/sms";

vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn() }));
const transport = vi.mocked(sendSMS);

afterEach(() => {
    vi.unstubAllEnvs();
    transport.mockReset();
});

it("starts at the configured number under parallel allocation and never rewinds", async () => {
    vi.stubEnv("REPAIR_START_NUMBER", "5458");
    const values = await Promise.all(Array.from({ length: 5 }, async () => {
        await initializeRepairNumber();
        return nextCounterValue("repair-job");
    }));
    expect(values.sort((a, b) => a - b)).toEqual([5458, 5459, 5460, 5461, 5462]);
    vi.stubEnv("REPAIR_START_NUMBER", "3");
    await initializeRepairNumber();
    expect(await nextCounterValue("repair-job")).toBe(5463);
});

it("rejects an invalid cutover rather than starting from one", async () => {
    vi.stubEnv("REPAIR_START_NUMBER", "5.5");
    await expect(initializeRepairNumber()).rejects.toThrow("positive safe integer");
});

async function readyJob() {
    const job = await ServiceJob.create({
        number: "R-005458", publicToken: "fixture-public-token", source: "walk_in", clientName: "Client", clientPhone: "+380670000111",
        description: "No water", device: { brand: "Saeco" }, status: "ready", readyAt: new Date(),
        repairWriteup: { from: "diagnosing", lines: [{ kind: "work", title: "Cleaning", qty: 1, unitPriceKop: 125000 }], totalKop: 125000, discountKop: 0 },
    });
    return String(job._id);
}

it("deduplicates parallel SMS clicks, records provider acceptance and does not claim delivery", async () => {
    const id = await readyJob();
    transport.mockResolvedValue({ provider: "kyivstar", messageId: "accepted" });
    const results = await Promise.allSettled([readySms(id, "+380670000003"), readySms(id, "+380670000003")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0]).toEqual(["+380670000111", expect.stringContaining("R-005458")]);
    await expect(readySms(id)).resolves.toMatchObject({ status: "submitted", attempts: 1 });
});

it("allows an explicit retry after an error and identifies local mock delivery", async () => {
    const id = await readyJob();
    transport.mockRejectedValueOnce(new Error("unavailable")).mockResolvedValueOnce({ provider: "mock", messageId: "mock" });
    await expect(readySms(id, "+380670000003")).resolves.toMatchObject({ status: "failed", attempts: 1 });
    await expect(readySms(id, "+380670000003")).resolves.toMatchObject({ status: "mock", attempts: 2 });
    await ServiceJob.updateOne({ _id: id }, { $set: { status: "paid" } });
    await expect(readySms(id, "+380670000003")).rejects.toMatchObject({ status: 409 });
    expect(transport).toHaveBeenCalledTimes(2);
});
