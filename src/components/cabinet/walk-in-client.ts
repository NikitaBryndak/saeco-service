import { api, type ApiResult } from "@/lib/client-api";
import { creationPayload } from "@/lib/client-image";
import { normalizePhone } from "@/lib/phone";
import { normalizeBrand, normalizeSerial } from "@/lib/repair/flow";

type SavedWalkIn = { id: string; number: string; activation: { requested: boolean; sent: boolean; error?: string } };

function intakeBody(form: FormData) {
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const list = (name: string) => {
        const values = form.getAll(name);
        return values.length ? values.map(String).sort() : undefined;
    };
    return {
        name: text("name"), phoneNumber: form.get("phoneNumber"), description: text("description"),
        device: { brand: text("brand"), model: text("model"), serial: text("serial") },
        urgency: form.get("urgency") || undefined, source: form.get("source") || undefined, faultCategory: form.get("faultCategory") || undefined,
        accessories: list("accessories"), intakeNote: text("intakeNote") || undefined, missingAccessories: list("missingAccessories"),
        sendActivationLink: form.get("sendActivationLink") === "on",
    };
}

export type WalkInAttempt = { body: ReturnType<typeof intakeBody>; key: string; photo?: File; preparedPayload?: object };

// Compare server-normalized fields, but always replay the original payload and prepared image.
function intakeIdentity(body: WalkInAttempt["body"]) {
    return JSON.stringify([
        body.name, normalizePhone(body.phoneNumber) ?? body.phoneNumber, body.description,
        normalizeBrand(body.device.brand), body.device.model, normalizeSerial(body.device.serial),
        body.urgency ?? "normal", body.faultCategory ?? "", [...new Set(body.accessories)].sort(),
        body.source ?? "walk_in", body.sendActivationLink, body.intakeNote ?? "", [...new Set(body.missingAccessories)].sort(),
    ]);
}

export class WalkInPayloadChangedError extends Error {}

function newKey() {
    const browserCrypto = globalThis.crypto;
    if (typeof browserCrypto?.randomUUID === "function") return browserCrypto.randomUUID();
    // randomUUID requires a secure context; getRandomValues also works on a shop's local HTTP network.
    if (typeof browserCrypto?.getRandomValues !== "function") throw new Error("Secure UUID generation unavailable");
    const bytes = browserCrypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export function prepareWalkIn(form: FormData, previous?: WalkInAttempt): WalkInAttempt {
    const body = intakeBody(form);
    const selected = form.get("file");
    const photo = selected instanceof File && selected.name ? selected : undefined;
    if (!previous) return { body, key: newKey(), photo };
    if (previous.photo !== photo || intakeIdentity(previous.body) !== intakeIdentity(body)) throw new WalkInPayloadChangedError();
    return previous;
}

const WALK_IN_TIMEOUT_MS = 30_000;

export async function createWalkIn(attempt: WalkInAttempt): Promise<ApiResult<SavedWalkIn>> {
    const controller = new AbortController();
    const notPrepared: ApiResult<SavedWalkIn> = { ok: false, status: 0, data: {
        code: "photo_not_prepared", message: "Не вдалося підготувати фото до завантаження.",
    } as ApiResult<SavedWalkIn>["data"] };
    let sent = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<ApiResult<SavedWalkIn>>((resolve) => {
        timer = setTimeout(() => {
            resolve(sent ? { ok: false, status: 0, data: { message: "Не вдалося підтвердити створення заявки." } as ApiResult<SavedWalkIn>["data"] } : notPrepared);
            controller.abort();
        }, WALK_IN_TIMEOUT_MS);
    });
    async function send() {
        let body = attempt.preparedPayload;
        if (!body) {
            body = { ...attempt.body, idempotencyKey: attempt.key };
            if (attempt.photo) {
                const payload = await creationPayload(body, attempt.photo).catch(() => undefined);
                if (!payload || controller.signal.aborted) return notPrepared;
                body = attempt.preparedPayload = payload;
            }
        }
        sent = true;
        return api<SavedWalkIn>("/api/jobs", {
            method: "POST",
            body,
            signal: controller.signal,
        });
    }
    try {
        // Bound photo preparation, fetch and JSON parsing even if any of them ignores the abort signal.
        return await Promise.race([send(), timeout]);
    } finally {
        clearTimeout(timer);
    }
}
