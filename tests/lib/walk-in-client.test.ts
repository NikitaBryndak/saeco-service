import { afterEach, describe, expect, it, vi } from "vitest";
import * as walkIn from "@/components/cabinet/walk-in-client";

const saved = { id: "job-1", number: "R-000001", activation: { requested: false, sent: false } };

function intakeForm(source: "walk_in" | "phone" = "phone") {
    const form = new FormData();
    form.set("name", "Тест");
    form.set("phoneNumber", "0000000000");
    form.set("brand", "Saeco");
    form.set("description", "Тестовий опис");
    form.set("source", source);
    return form;
}

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("walk-in request", () => {
    it.each(["fetch", "response body"])("recovers from stalled %s and replays the same intake", async (stall) => {
        vi.useFakeTimers();
        const stuck = new Promise<never>(() => {});
        const response = new Response(null, { status: 201 });
        const readBody = vi.spyOn(response, "json").mockReturnValue(stuck);
        const fetcher = vi.fn<typeof fetch>()
            .mockImplementationOnce(() => stall === "fetch" ? stuck : new Promise((resolve) => {
                setTimeout(() => resolve(response), 29_000);
            }))
            .mockImplementationOnce(async () => Response.json(saved, { status: 201 }));
        vi.stubGlobal("fetch", fetcher);
        const original = walkIn.prepareWalkIn(intakeForm());

        const result = walkIn.createWalkIn(original);
        await vi.advanceTimersByTimeAsync(29_999);
        expect(await Promise.race([result, Promise.resolve("pending")])).toBe("pending");
        expect(readBody).toHaveBeenCalledTimes(stall === "response body" ? 1 : 0);
        await vi.advanceTimersByTimeAsync(1);
        expect(await Promise.race([result, Promise.resolve("pending")])).toMatchObject({ ok: false, status: 0 });
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);

        expect(await walkIn.createWalkIn(original)).toMatchObject({ ok: true, data: saved });
        expect(fetcher).toHaveBeenCalledTimes(2);
        const [, retry] = fetcher.mock.calls[1];
        expect(retry?.body).toBe(fetcher.mock.calls[0][1]?.body);
        expect(JSON.parse(String(retry?.body))).toMatchObject({ idempotencyKey: original.key, source: "phone" });
        expect(retry?.signal?.aborted).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
    });

    it("replays the original key and body after server-equivalent edits", async () => {
        const fetcher = vi.fn<typeof fetch>()
            .mockRejectedValueOnce(new TypeError("offline"))
            .mockImplementation(async () => Response.json(saved, { status: 201 }));
        vi.stubGlobal("fetch", fetcher);
        const form = intakeForm();
        form.set("serial", " sn   ab ");
        form.set("intakeNote", "Сліди зносу");
        form.append("missingAccessories", "power_cable");
        form.append("missingAccessories", "bean_hopper");
        const first = walkIn.prepareWalkIn(form);
        expect((await walkIn.createWalkIn(first)).ok).toBe(false);
        form.set("phoneNumber", "+38 (000) 000-00-00");
        form.set("brand", " SAECO ");
        form.set("serial", "SN AB");
        form.set("urgency", "normal");
        form.set("intakeNote", " Сліди зносу ");
        form.set("missingAccessories", "bean_hopper");
        form.append("missingAccessories", "power_cable");
        form.append("missingAccessories", "power_cable");
        const retry = walkIn.prepareWalkIn(form, first);
        expect(await walkIn.createWalkIn(retry)).toMatchObject({ ok: true, data: saved });

        const bodies = fetcher.mock.calls.map(([url, init]) => {
            expect(url).toBe("/api/jobs");
            expect(init?.method).toBe("POST");
            return JSON.parse(String(init?.body));
        });
        expect(bodies[0].idempotencyKey).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
        expect(bodies[1]).toEqual(bodies[0]);
        expect(bodies[0]).not.toHaveProperty("file");
    });

    it("blocks changed data until the operator replays the original or explicitly starts another intake", async () => {
        const fetcher = vi.fn<typeof fetch>()
            .mockRejectedValueOnce(new TypeError("offline"))
            .mockImplementation(async () => Response.json(saved, { status: 201 }));
        vi.stubGlobal("fetch", fetcher);
        const form = intakeForm();
        const original = walkIn.prepareWalkIn(form);
        expect((await walkIn.createWalkIn(original)).ok).toBe(false);
        form.set("description", "Змінений опис");
        expect(() => walkIn.prepareWalkIn(form, original)).toThrow(walkIn.WalkInPayloadChangedError);
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect((await walkIn.createWalkIn(original)).ok).toBe(true);
        expect(fetcher.mock.calls[1][1]?.body).toBe(fetcher.mock.calls[0][1]?.body);

        const newIntake = walkIn.prepareWalkIn(form);
        expect(newIntake.key).not.toBe(original.key);
        expect(newIntake.body.description).toBe("Змінений опис");
    });

    it("uses a cryptographic UUID v4 fallback when randomUUID is unavailable", () => {
        const getRandomValues = vi.fn((bytes: Uint8Array) => bytes.fill(0xff));
        vi.stubGlobal("crypto", { getRandomValues });

        expect(walkIn.prepareWalkIn(intakeForm()).key).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
        expect(getRandomValues).toHaveBeenCalledTimes(1);
    });

    it("refuses new intake keys when secure randomness is unavailable but can still replay an existing attempt", () => {
        const form = intakeForm();
        const original = walkIn.prepareWalkIn(form);
        vi.stubGlobal("crypto", undefined);

        expect(() => walkIn.prepareWalkIn(form)).toThrow("Secure UUID generation unavailable");
        expect(walkIn.prepareWalkIn(form, original)).toBe(original);
    });
});

describe("intake photo", () => {
    const photo = new File(["original photo"], "tablet-original.png", { type: "image/png" });

    it("replays the same prepared image and condition under the original key after an uncertain submission", async () => {
        const produceBitmap = vi.fn(async () => ({ width: 2400, height: 1600, close() {} }));
        vi.stubGlobal("createImageBitmap", produceBitmap);
        vi.stubGlobal("document", { createElement: () => ({
            getContext: () => ({ drawImage() {} }),
            toBlob: (callback: BlobCallback) => callback(new Blob(["smaller"], { type: "image/jpeg" })),
        }) });
        const fetcher = vi.fn<typeof fetch>()
            .mockRejectedValueOnce(new TypeError("offline"))
            .mockImplementationOnce(async () => Response.json(saved, { status: 201 }));
        vi.stubGlobal("fetch", fetcher);
        const form = intakeForm("walk_in");
        form.set("file", photo);
        form.set("intakeNote", "Подряпини збоку");
        form.append("accessories", "water_tank");
        form.append("missingAccessories", "drip_tray");
        const original = walkIn.prepareWalkIn(form);
        expect(await walkIn.createWalkIn(original)).toMatchObject({ ok: false, status: 0 });
        expect(walkIn.prepareWalkIn(form, original)).toBe(original);
        form.set("intakeNote", "Тріщина збоку");
        expect(() => walkIn.prepareWalkIn(form, original)).toThrow(walkIn.WalkInPayloadChangedError);
        form.set("intakeNote", "Подряпини збоку");
        form.set("file", new File(["different image"], photo.name, { type: photo.type }));
        expect(() => walkIn.prepareWalkIn(form, original)).toThrow(walkIn.WalkInPayloadChangedError);
        expect(await walkIn.createWalkIn(original)).toMatchObject({ ok: true, data: saved });

        expect(produceBitmap).toHaveBeenCalledTimes(1);
        expect(fetcher).toHaveBeenCalledTimes(2);
        const body = fetcher.mock.calls[0][1]?.body as FormData;
        expect(fetcher.mock.calls[1][1]?.body).toBe(body);
        expect(JSON.parse(String(body.get("data")))).toMatchObject({
            idempotencyKey: original.key, source: "walk_in", intakeNote: "Подряпини збоку", accessories: ["water_tank"], missingAccessories: ["drip_tray"],
        });
        const uploaded = body.get("file") as File;
        expect(uploaded.name).toBe("tablet-original.jpg");
        expect(uploaded.type).toBe("image/jpeg");
        expect(await uploaded.text()).toBe("smaller");
    });

    it("allows correction if image preparation times out and never sends the expired request", async () => {
        vi.useFakeTimers();
        const fetcher = vi.fn<typeof fetch>();
        vi.stubGlobal("fetch", fetcher);
        let finishPreparation!: () => void;
        vi.stubGlobal("createImageBitmap", () => new Promise((_, reject) => {
            finishPreparation = () => reject(new Error("Cannot decode"));
        }));
        const form = intakeForm("walk_in");
        form.set("file", photo);
        const result = walkIn.createWalkIn(walkIn.prepareWalkIn(form));
        await vi.advanceTimersByTimeAsync(30_000);
        expect(await Promise.race([result, Promise.resolve("still preparing")])).toMatchObject({ ok: false, status: 0, data: { code: "photo_not_prepared" } });
        finishPreparation();
        await vi.advanceTimersByTimeAsync(0);
        expect(fetcher).not.toHaveBeenCalled();
    });
});
