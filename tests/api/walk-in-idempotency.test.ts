import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { inspect } from "node:util";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { GET as list, POST as create } from "@/app/api/jobs/route";
import { GET as detail } from "@/app/api/jobs/[id]/route";
import { GET as track } from "@/app/api/public/track/[token]/route";
import { sendSMS } from "@/lib/sms";
import ServiceJob from "@/models/serviceJob";
import JobEvent from "@/models/jobEvent";
import JobAttachment from "@/models/jobAttachment";
import User from "@/models/user";
import AuditLog from "@/models/auditLog";
import { jsonRequest, makeCast, params, photoCreationRequest, signInAs } from "../helpers";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn(async () => ({ provider: "kyivstar", messageId: "accepted-test-message" })) }));

const intake = {
    name: "Test Intake",
    phoneNumber: "0500000314",
    description: "Synthetic test fault",
    device: { brand: "Saeco", serial: "test01" },
    accessories: ["water_tank", "power_cable"],
    sendActivationLink: true,
};
let cast: Awaited<ReturnType<typeof makeCast>>;

const indexKey = { createdBy: 1, "walkInRequest.key": 1 } as const;
const indexOptions = {
    name: "walk_in_actor_key_unique",
    unique: true,
    partialFilterExpression: { "walkInRequest.key": { $type: "string" } },
    collation: { locale: "simple" },
};

beforeAll(async () => {
    await ServiceJob.init();
    expect(await ServiceJob.collection.indexExists(indexOptions.name)).toBe(false);
    await ServiceJob.collection.createIndex(indexKey, indexOptions);
});

beforeEach(async () => {
    cast = await makeCast();
    await signInAs(cast.manager);
    vi.mocked(sendSMS).mockClear();
});

async function submit(body: Record<string, unknown>, photo?: File) {
    const request = body.source === "phone" ? jsonRequest("/api/jobs", "POST", body) : photoCreationRequest("/api/jobs", body, photo);
    const res = await create(request as NextRequest);
    return { status: res.status, body: await res.json() };
}

it("fails closed without provisioning the missing index at runtime", async () => {
    await ServiceJob.collection.dropIndex(indexOptions.name);
    const body = { ...intake, sendActivationLink: false };
    const input = { ...body, idempotencyKey: randomUUID() };
    const error = vi.spyOn(console, "error");
    try {
        expect(await submit(input)).toEqual({ status: 500, body: { message: "Внутрішня помилка сервера" } });
        expect(error).toHaveBeenCalledWith("Unhandled API error:", new Error("Keyed walk-in request failed"));
        expect(await ServiceJob.collection.indexExists(indexOptions.name)).toBe(false);
        expect(await ServiceJob.countDocuments()).toBe(0);
        expect(await JobEvent.countDocuments()).toBe(0);
        expect(await User.countDocuments({ phoneNumber: "+380****0314" })).toBe(0);
        expect((await submit(body)).status).toBe(201);
    } finally {
        error.mockRestore();
        await ServiceJob.collection.createIndex(indexKey, indexOptions);
    }
    expect((await submit(input)).status).toBe(201);
});

it("creates and replays with the index installed and runtime DDL forbidden", async () => {
    const ddl = vi.spyOn(ServiceJob.collection, "createIndex").mockRejectedValue(new Error("DDL forbidden"));
    try {
        const input = { ...intake, idempotencyKey: randomUUID(), sendActivationLink: false };
        const first = await submit(input);
        expect(first.status).toBe(201);
        expect(await submit(input)).toEqual(first);
        expect(ddl).not.toHaveBeenCalled();
    } finally {
        ddl.mockRestore();
    }
});

it.each([
    { label: "reversed keys", key: { "walkInRequest.key": 1, createdBy: 1 } as const, options: indexOptions },
    { label: "wrong partial filter", key: indexKey, options: { ...indexOptions, partialFilterExpression: { "walkInRequest.key": { $type: "int" } } } },
    { label: "no uniqueness", key: indexKey, options: { ...indexOptions, unique: false } },
])("rejects an installed index with $label, even after a verified request", async ({ key, options }) => {
    const body = { ...intake, sendActivationLink: false };
    const original = { ...body, idempotencyKey: randomUUID() };
    const first = await submit(original);
    expect(first.status).toBe(201);
    await ServiceJob.collection.dropIndex(indexOptions.name);
    try {
        await ServiceJob.collection.createIndex(key, options);
        expect((await submit({ ...body, idempotencyKey: randomUUID() })).status).toBe(500);
        expect(await ServiceJob.countDocuments()).toBe(1);
    } finally {
        await ServiceJob.collection.dropIndex(indexOptions.name);
        await ServiceJob.collection.createIndex(indexKey, indexOptions);
    }
    expect(await submit(original)).toEqual(first);
});

it("replays the original result for the same normalized walk-in", async () => {
    const idempotencyKey = randomUUID();
    const first = await submit({ ...intake, idempotencyKey });
    expect(first.status).toBe(201);
    expect(first.body.activation).toEqual({ requested: true, sent: true });
    const replay = await submit({
        ...intake,
        idempotencyKey: idempotencyKey.toUpperCase(),
        phoneNumber: "+380 (50) 000-03-14",
        description: ` ${intake.description} `,
        device: { brand: " saeco ", model: "", serial: "TEST01" },
        accessories: ["power_cable", "water_tank", "water_tank"],
        urgency: "normal",
        source: "walk_in",
    });
    expect(replay).toEqual(first);
    expect(Object.keys(first.body).sort()).toEqual(["activation", "id", "number", "publicToken"]);
    expect(await ServiceJob.countDocuments()).toBe(1);
    expect(await JobEvent.countDocuments()).toBe(3);
    expect(sendSMS).toHaveBeenCalledTimes(1);
});

it("rejects changed intake fields for a key, independently of ignored request fields", async () => {
    const idempotencyKey = randomUUID();
    const first = await submit({ ...intake, idempotencyKey, unrelated: "ignored-a" });
    expect(first.status).toBe(201);
    expect(await submit({ ...intake, idempotencyKey, unrelated: "ignored-b" })).toEqual(first);
    const changed = await submit({ ...intake, idempotencyKey, sendActivationLink: false });
    expect(changed.status).toBe(409);
    expect(changed.body.code).toBe("idempotency_conflict");
    expect(await ServiceJob.countDocuments()).toBe(1);
    expect(await JobEvent.countDocuments()).toBe(3);
    expect(sendSMS).toHaveBeenCalledTimes(1);
});

it("does not duplicate the intake attachment on replay and rejects changed condition or photo bytes", async () => {
    const input = { ...intake, idempotencyKey: randomUUID(), intakeNote: "Подряпини збоку", missingAccessories: ["drip_tray", "bean_hopper"], sendActivationLink: false };
    const first = await submit(input);
    expect(first.status).toBe(201);
    expect(await submit({ ...input, intakeNote: " Подряпини збоку ", missingAccessories: ["bean_hopper", "drip_tray"] })).toEqual(first);
    for (const changed of [
        await submit({ ...input, intakeNote: "Тріщина збоку" }),
        await submit({ ...input, missingAccessories: ["drip_tray"] }),
        await submit(input, new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x11])], "intake.png", { type: "image/png" })),
    ]) {
        expect(changed).toMatchObject({ status: 409, body: { code: "idempotency_conflict" } });
    }
    expect(await JobAttachment.find({ jobId: first.body.id }).lean()).toMatchObject([{ kind: "intake", clientVisible: false }]);
    expect(await mongoose.connection.db!.collection("jobfiles.files").countDocuments()).toBe(1);
    expect(await ServiceJob.countDocuments()).toBe(1);
});

it("a competing changed request loses to the unique constraint without creating a pending account", async () => {
    const idempotencyKey = randomUUID();
    const phoneNumbers = ["0500000314", "0500000315"];
    const insert = ServiceJob.create.bind(ServiceJob);
    let release!: () => void;
    const bothAtInsert = new Promise<void>((resolve) => { release = resolve; });
    let arrivals = 0;
    const spy = vi.spyOn(ServiceJob, "create").mockImplementation((async (...args: Parameters<typeof insert>) => {
        if (++arrivals === 2) release();
        await bothAtInsert;
        return insert(...args);
    }) as typeof ServiceJob.create);
    try {
        const results = await Promise.all(phoneNumbers.map((phoneNumber) => submit({ ...intake, phoneNumber, idempotencyKey })));
        expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
        const indexes = await ServiceJob.collection.indexes();
        expect(indexes).toContainEqual(expect.objectContaining({ key: { createdBy: 1, "walkInRequest.key": 1 }, unique: true }));
        expect(await ServiceJob.countDocuments()).toBe(1);
        expect(await JobEvent.countDocuments()).toBe(3);
        expect(await User.countDocuments({ phoneNumber: { $in: ["+380500000314", "+380500000315"] } })).toBe(1);
        expect(await JobAttachment.countDocuments()).toBe(1);
        expect(await mongoose.connection.db!.collection("jobfiles.files").countDocuments()).toBe(1);
        expect(sendSMS).toHaveBeenCalledTimes(1);
    } finally {
        spy.mockRestore();
    }
});

it("keeps the transport timeout unconfirmed and never issues another activation on replay", async () => {
    vi.mocked(sendSMS).mockRejectedValueOnce(new Error("Synthetic timeout after possible acceptance"));
    const input = { ...intake, idempotencyKey: randomUUID() };
    const first = await submit(input);
    expect(first.status).toBe(201);
    expect(first.body.activation).toEqual({ requested: true, sent: false, error: "Надсилання SMS ще не підтверджено." });
    expect(await submit(input)).toEqual(first);
    expect(sendSMS).toHaveBeenCalledTimes(1);
    const pendingAccount = await User.findOne({ phoneNumber: "+380500000314" }).lean();
    expect(pendingAccount?.activationSends).toHaveLength(1);
});

it("overlapping retries return the already-committed identity while activation is still in flight", async () => {
    let started!: () => void;
    let release!: () => void;
    const smsStarted = new Promise<void>((resolve) => { started = resolve; });
    const smsReleased = new Promise<void>((resolve) => { release = resolve; });
    vi.mocked(sendSMS).mockImplementationOnce(async () => {
        started();
        await smsReleased;
        return { provider: "kyivstar", messageId: "accepted-test-message" };
    });
    const body = { ...intake, idempotencyKey: randomUUID() };
    const initial = submit(body);
    try {
        await Promise.race([smsStarted, initial.then(() => { throw new Error("Creation finished before the SMS attempt"); })]);
        const replay = await submit(body);
        expect(replay.status).toBe(201);
        expect(replay.body.activation).toEqual({ requested: true, sent: false, error: "Надсилання SMS ще не підтверджено." });
        release();
        const first = await initial;
        expect(replay.body).toEqual({ ...first.body, activation: replay.body.activation });
        expect(first.body.activation).toEqual({ requested: true, sent: true });
        expect(await submit(body)).toEqual(first);
        expect(await ServiceJob.countDocuments()).toBe(1);
        expect(await JobEvent.countDocuments()).toBe(3);
        expect(sendSMS).toHaveBeenCalledTimes(1);
    } finally {
        release();
        await initial;
    }
});

it("keeps lookup metadata private from staff and public views", async () => {
    const idempotencyKey = randomUUID();
    const first = await submit({ ...intake, idempotencyKey });
    expect(first.status).toBe(201);
    const { id, publicToken } = first.body;
    const saved = await ServiceJob.findById(id).select("+walkInRequest").lean();
    expect(saved?.walkInRequest).toEqual({ key: idempotencyKey, fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/), activation: "sent" });
    const get = (path: string) => jsonRequest(path, "GET") as NextRequest;
    for (const response of await Promise.all([
        list(get("/api/jobs")), detail(get(`/api/jobs/${id}`), params({ id })),
        track(get(`/api/public/track/${publicToken}`), params({ token: publicToken })),
    ])) {
        expect(response.status).toBe(200);
        const data = await response.text();
        for (const internal of [idempotencyKey, saved!.walkInRequest!.fingerprint, "walkInRequest", "idempotencyKey"]) {
            expect(data).not.toContain(internal);
        }
    }
});

it("returns the committed job without resending if recording the SMS outcome fails", async () => {
    const input = { ...intake, idempotencyKey: randomUUID() };
    const failure = vi.spyOn(ServiceJob, "updateOne").mockRejectedValueOnce(new Error("Synthetic storage failure"));
    try {
        const first = await submit(input);
        expect(first.status).toBe(201);
        expect(first.body.activation).toEqual({ requested: true, sent: false, error: "Надсилання SMS ще не підтверджено." });
        expect(await submit(input)).toEqual(first);
        expect(sendSMS).toHaveBeenCalledTimes(1);
        expect(await JobEvent.countDocuments()).toBe(3);
    } finally {
        failure.mockRestore();
    }
});

it("scopes keys to the authorizing staff actor", async () => {
    const body = { ...intake, idempotencyKey: randomUUID(), sendActivationLink: false };
    const first = await submit(body);
    expect(first.status).toBe(201);
    await signInAs(cast.master);
    expect((await submit(body)).status).toBe(403);
    await signInAs(cast.manager2);
    const other = await submit(body);
    expect(other.status).toBe(201);
    expect(other.body.id).not.toBe(first.body.id);
    expect(await submit(body)).toEqual(other);
    expect(await ServiceJob.countDocuments()).toBe(2);
});

it("validates optional keys without changing unkeyed creation", async () => {
    const body = { ...intake, sendActivationLink: false };
    expect((await submit({ ...body, idempotencyKey: "not-a-uuid" })).status).toBe(400);
    expect(await ServiceJob.countDocuments()).toBe(0);
    const first = await submit(body);
    const second = await submit(body);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.id).not.toBe(first.body.id);
    expect(second.body.activation).toEqual({ requested: false, sent: false });
});

it("logs only a fixed diagnostic for a keyed mock SMS and never reports it sent", async () => {
    const sms = await vi.importActual<typeof import("@/lib/sms")>("@/lib/sms");
    vi.mocked(sendSMS).mockImplementationOnce(sms.sendSMS);
    const log = vi.spyOn(console, "log");
    try {
        const input = { ...intake, idempotencyKey: randomUUID() };
        const first = await submit(input);
        expect(first.status).toBe(201);
        expect(log.mock.calls.filter(([message]) => String(message).startsWith("[SMS mock]")))
            .toEqual([["[SMS mock] Delivery simulated; no SMS sent."]]);
        const output = inspect(log.mock.calls);
        expect(output).not.toContain("+380****0314");
        expect(output).not.toContain(input.name);
        expect(output).not.toContain("/activate?token=");
        expect(first.body.activation).toEqual({ requested: true, sent: false, error: "SMS не надіслано: тестовий режим." });
        expect(await submit(input)).toEqual(first);
        expect(sendSMS).toHaveBeenCalledTimes(1);
        const audit = await AuditLog.findOne({ action: "repair.created", entityId: first.body.id }).lean();
        expect(audit).toMatchObject({ userPhone: cast.manager.phoneNumber, userName: cast.manager.name, details: { activationSent: false } });
    } finally {
        log.mockRestore();
    }
});

it("does not print staff identity from a keyed audit write failure", async () => {
    const input = { ...intake, idempotencyKey: randomUUID(), sendActivationLink: false };
    const failure = new mongoose.mongo.MongoServerError({
        message: `Synthetic write failure for ${cast.manager.name} (${cast.manager.phoneNumber})`,
        code: 11000,
        keyValue: { userPhone: cast.manager.phoneNumber },
    });
    const write = vi.spyOn(AuditLog, "create").mockRejectedValueOnce(failure);
    const error = vi.spyOn(console, "error");
    try {
        const first = await submit(input);
        expect(first.status).toBe(201);
        expect(await submit(input)).toEqual(first);
        expect(write).toHaveBeenCalledTimes(1);
        expect(error).toHaveBeenCalled();
        const output = inspect(error.mock.calls);
        expect(output).not.toContain(cast.manager.phoneNumber);
        expect(output).not.toContain(cast.manager.name);
        expect(output).not.toContain("Synthetic write failure");
    } finally {
        error.mockRestore();
        write.mockRestore();
    }
});
