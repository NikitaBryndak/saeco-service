import { api, type ApiResult } from "@/lib/client-api";
import { downscaleImage } from "@/lib/client-image";
import { normalizePhone } from "@/lib/phone";
import { normalizeBrand, normalizeSerial } from "@/lib/repair/flow";

export type SavedWalkIn = { id: string; number: string; activation: { requested: boolean; sent: boolean; error?: string } };

function intakeBody(form: FormData, accessories: readonly string[]) {
    const text = (name: string) => String(form.get(name) ?? "").trim();
    return {
        name: text("name"), phoneNumber: form.get("phoneNumber"), description: text("description"),
        device: { brand: text("brand"), model: text("model"), serial: text("serial") },
        urgency: form.get("urgency") || undefined, source: form.get("source") || undefined, faultCategory: form.get("faultCategory") || undefined,
        accessories: accessories.length ? [...accessories].sort() : undefined, sendActivationLink: form.get("sendActivationLink") === "on",
    };
}

export type WalkInAttempt = { body: ReturnType<typeof intakeBody>; key: string };

// Keep aligned with the walkInSchema → persistWalkIn fingerprint (walk-in-v1).
// Compare the normalized fields but always replay the original wire body.
function intakeIdentity(body: WalkInAttempt["body"]) {
    return JSON.stringify([
        body.name, normalizePhone(body.phoneNumber) ?? body.phoneNumber, body.description,
        normalizeBrand(body.device.brand), body.device.model, normalizeSerial(body.device.serial),
        body.urgency ?? "normal", body.faultCategory ?? "", [...new Set(body.accessories)].sort(),
        body.source ?? "walk_in", body.sendActivationLink,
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

export function prepareWalkIn(form: FormData, accessories: readonly string[], previous?: WalkInAttempt): WalkInAttempt {
    const body = intakeBody(form, accessories);
    if (!previous) return { body, key: newKey() };
    if (intakeIdentity(previous.body) !== intakeIdentity(body)) throw new WalkInPayloadChangedError();
    return previous;
}

const WALK_IN_TIMEOUT_MS = 30_000;

export async function createWalkIn(attempt: WalkInAttempt): Promise<ApiResult<SavedWalkIn>> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<ApiResult<SavedWalkIn>>((resolve) => {
        timer = setTimeout(() => {
            resolve({ ok: false, status: 0, data: { message: "Не вдалося підтвердити створення заявки." } as ApiResult<SavedWalkIn>["data"] });
            controller.abort();
        }, WALK_IN_TIMEOUT_MS);
    });
    try {
        // Bound fetch and JSON parsing even if either ignores the abort signal.
        return await Promise.race([api<SavedWalkIn>("/api/jobs", {
            method: "POST",
            body: { ...attempt.body, idempotencyKey: attempt.key },
            signal: controller.signal,
        }), timeout]);
    } finally {
        clearTimeout(timer);
    }
}

type PhotoResult = { ok: true } | { ok: false; message: string; uncertain?: true };
const photoUnconfirmed: PhotoResult = { ok: false, uncertain: true, message: "Не вдалося підтвердити завантаження фото." };
const photoNotSent: PhotoResult = { ok: false, message: "Не вдалося підготувати фото до завантаження." };
const PHOTO_TIMEOUT_MS = 30_000;

export async function uploadIntakePhoto(jobId: string, file: File): Promise<PhotoResult> {
    if (file.type && !file.type.startsWith("image/")) return { ok: false, message: "Оберіть зображення (JPEG, PNG або WebP)." };
    const controller = new AbortController();
    let sent = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<PhotoResult>((resolve) => {
        timer = setTimeout(() => {
            controller.abort();
            resolve(sent ? photoUnconfirmed : photoNotSent);
        }, PHOTO_TIMEOUT_MS);
    });
    async function upload(): Promise<PhotoResult> {
        const blob = await downscaleImage(file);
        if (controller.signal.aborted) return photoNotSent;
        const ext = blob.type === "image/jpeg" ? ".jpg" : blob.type === "image/png" ? ".png" : blob.type === "image/webp" ? ".webp" : "";
        const body = new FormData();
        body.set("file", blob, `intake-photo${ext}`);
        body.set("kind", "intake");
        body.set("clientVisible", "false");
        sent = true;
        const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/attachments`, { method: "POST", body, signal: controller.signal });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
            const rejected = [400, 401, 403, 404, 409, 413].includes(res.status);
            return rejected && typeof data?.message === "string" && data.message ? { ok: false, message: data.message } : photoUnconfirmed;
        }
        return typeof data?.id === "string" && data.id && data.kind === "intake" && data.clientVisible === false ? { ok: true } : photoUnconfirmed;
    }
    try {
        // Bound both photo preparation and network I/O, including reading the confirmation body.
        return await Promise.race([upload(), timeout]);
    } catch {
        return sent ? photoUnconfirmed : photoNotSent;
    } finally {
        clearTimeout(timer);
    }
}
