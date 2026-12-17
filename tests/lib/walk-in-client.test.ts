import { afterEach, describe, expect, it, vi } from "vitest";
import * as walkIn from "@/components/cabinet/walk-in-client";
import { downscaleImage } from "@/lib/client-image";

vi.mock("@/lib/client-image", () => ({ downscaleImage: vi.fn() }));

const saved = { id: "job-1", number: "R-000001", activation: { requested: false, sent: false } };

function intakeForm() {
    const form = new FormData();
    form.set("name", "Тест");
    form.set("phoneNumber", "0000000000");
    form.set("brand", "Saeco");
    form.set("description", "Тестовий опис");
    form.set("source", "walk_in");
    return form;
}

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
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
        const original = walkIn.prepareWalkIn(intakeForm(), ["drip_tray"]);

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
        expect(JSON.parse(String(retry?.body))).toMatchObject({ idempotencyKey: original.key, accessories: ["drip_tray"] });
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
        const first = walkIn.prepareWalkIn(form, ["water_tank", "drip_tray"]);
        expect((await walkIn.createWalkIn(first)).ok).toBe(false);
        form.set("phoneNumber", "+38 (000) 000-00-00");
        form.set("brand", " SAECO ");
        form.set("serial", "SN AB");
        form.set("urgency", "normal");
        form.delete("source");
        const retry = walkIn.prepareWalkIn(form, ["drip_tray", "water_tank", "drip_tray"], first);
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
        const original = walkIn.prepareWalkIn(form, []);
        expect((await walkIn.createWalkIn(original)).ok).toBe(false);
        form.set("description", "Змінений опис");
        expect(() => walkIn.prepareWalkIn(form, [], original)).toThrow();
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect((await walkIn.createWalkIn(original)).ok).toBe(true);
        expect(fetcher.mock.calls[1][1]?.body).toBe(fetcher.mock.calls[0][1]?.body);

        const newIntake = walkIn.prepareWalkIn(form, []);
        expect(newIntake.key).not.toBe(original.key);
        expect(newIntake.body.description).toBe("Змінений опис");
    });

    it("uses a cryptographic UUID v4 fallback when randomUUID is unavailable", () => {
        const getRandomValues = vi.fn((bytes: Uint8Array) => bytes.fill(0xff));
        vi.stubGlobal("crypto", { getRandomValues });

        expect(walkIn.prepareWalkIn(intakeForm(), []).key).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
        expect(getRandomValues).toHaveBeenCalledTimes(1);
    });

    it("refuses new intake keys when secure randomness is unavailable but can still replay an existing attempt", () => {
        const form = intakeForm();
        const original = walkIn.prepareWalkIn(form, []);
        vi.stubGlobal("crypto", undefined);

        expect(() => walkIn.prepareWalkIn(form, [])).toThrow("Secure UUID generation unavailable");
        expect(walkIn.prepareWalkIn(form, [], original)).toBe(original);
    });
});

describe("intake photo", () => {
    const photo = new File(["test photo"], "tablet-original.png", { type: "image/png" });
    const confirmation = { id: "photo-1", kind: "intake", clientVisible: false };

    it("retries a failed photo against the saved job without repeating the intake POST", async () => {
        const fetcher = vi.fn<typeof fetch>()
            .mockImplementationOnce(async () => Response.json(saved, { status: 201 }))
            .mockImplementationOnce(async () => Response.json({ message: "Файл завеликий." }, { status: 413 }))
            .mockImplementationOnce(async () => Response.json(confirmation, { status: 201 }));
        vi.stubGlobal("fetch", fetcher);
        vi.mocked(downscaleImage).mockResolvedValue(new Blob(["smaller"], { type: "image/jpeg" }));

        const job = await walkIn.createWalkIn(walkIn.prepareWalkIn(intakeForm(), []));
        expect(job.ok).toBe(true);
        expect(await walkIn.uploadIntakePhoto(job.data.id, photo)).toEqual({ ok: false, message: "Файл завеликий." });
        expect(await walkIn.uploadIntakePhoto(job.data.id, photo)).toEqual({ ok: true });

        expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
            ["/api/jobs", "POST"],
            ["/api/jobs/job-1/attachments", "POST"],
            ["/api/jobs/job-1/attachments", "POST"],
        ]);
        expect(vi.mocked(downscaleImage).mock.calls).toEqual([[photo], [photo]]);
        for (const [, init] of fetcher.mock.calls.slice(1)) {
            const body = init?.body as FormData;
            expect(body.get("kind")).toBe("intake");
            expect(body.get("clientVisible")).toBe("false");
            const file = body.get("file") as File;
            expect(file.name).toBe("intake-photo.jpg");
            expect(file.type).toBe("image/jpeg");
            expect(await file.text()).toBe("smaller");
        }
    });

    it("does not report success for a network failure or a response without an attachment confirmation", async () => {
        const fetcher = vi.fn<typeof fetch>()
            .mockRejectedValueOnce(new TypeError("offline"))
            .mockImplementationOnce(async () => new Response("<html>Login</html>"));
        vi.stubGlobal("fetch", fetcher);
        vi.mocked(downscaleImage).mockResolvedValue(photo);

        expect(await walkIn.uploadIntakePhoto(saved.id, photo)).toMatchObject({ ok: false, uncertain: true });
        expect(await walkIn.uploadIntakePhoto(saved.id, photo)).toMatchObject({ ok: false, uncertain: true });
    });

    it.each(["fetch", "response body"])("returns an uncertain outcome after a stalled %s and aborts the request", async (stall) => {
        vi.useFakeTimers();
        const stuck = new Promise<never>(() => {});
        const response = new Response(null, { status: 201 });
        response.json = () => stuck;
        const fetcher = vi.fn<typeof fetch>().mockImplementation(() => stall === "fetch" ? stuck : Promise.resolve(response));
        vi.stubGlobal("fetch", fetcher);
        vi.mocked(downscaleImage).mockResolvedValue(photo);

        const result = walkIn.uploadIntakePhoto(saved.id, photo);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(await Promise.race([result, Promise.resolve("still uploading")])).toMatchObject({ ok: false, uncertain: true });
        expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
    });

    it("does not send a photo if preparation finishes after the timeout", async () => {
        vi.useFakeTimers();
        const fetcher = vi.fn<typeof fetch>();
        vi.stubGlobal("fetch", fetcher);
        let finishPreparation!: (blob: Blob) => void;
        vi.mocked(downscaleImage).mockReturnValue(new Promise((resolve) => { finishPreparation = resolve; }));

        const result = walkIn.uploadIntakePhoto(saved.id, photo);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(await Promise.race([result, Promise.resolve("still preparing")])).toMatchObject({ ok: false });
        expect(await result).not.toHaveProperty("uncertain");
        finishPreparation(photo);
        await vi.advanceTimersByTimeAsync(0);
        expect(fetcher).not.toHaveBeenCalled();
    });
});
