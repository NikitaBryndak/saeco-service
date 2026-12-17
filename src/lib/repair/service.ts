import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import ServiceJob, { verifyWalkInRequestIndex, type IServiceJob, type WalkInActivationState } from "@/models/serviceJob";
import JobEvent from "@/models/jobEvent";
import User from "@/models/user";
import { connectToDatabase, withTransaction } from "@/lib/mongodb";
import { nextCounterValue } from "@/models/counter";
import { normalizePhone } from "@/lib/phone";
import { logAudit } from "@/lib/audit";
import { addWorkingDays } from "@/lib/working-days";
import { getRoleBySlug } from "@/lib/role-cache";
import { canAccessPage } from "@/lib/role-eval";
import { issueActivationToken, buildActivationLink } from "@/lib/activation";
import { sendSMS } from "@/lib/sms";
import { activationLinkSms } from "@/config/message-templates";
import { BASE_URL } from "@/config/constants";
import { MASTER_ACTIVE_STATUSES, MASTER_WIP_LIMIT, REPAIR_STATUSES, type RepairStatus } from "@/config/repair";
import { availableActions, evaluateAction, type JobState, type RepairActor } from "@/lib/repair/rules";
import type { ActionInput, PublicRequestInput, WalkInInput } from "@/lib/repair/schemas";
import { notifyForEvent } from "@/lib/repair/notify";
import { hasFindings, normalizeBrand, normalizeSerial } from "@/lib/repair/flow";
import { clientView, listItem, staffView, statusLabelOf, trackView, type EventDoc, type JobDoc } from "@/lib/repair/views";
import { focusFilter, sortSpec, type Focus, type Sort } from "@/lib/repair/filters";

export class RepairError extends Error {
    constructor(
        public status: 400 | 403 | 404 | 409,
        public code: string,
        message: string,
    ) {
        super(message);
    }
}

const TOKEN_RE = /^[0-9a-f]{32}$/;
const DUPLICATE_WINDOW_MS = 10 * 60_000;

const formatNumber = (n: number) => `R-${String(n).padStart(6, "0")}`;
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function toJobState(job: IServiceJob): JobState {
    return {
        status: job.status,
        urgency: job.urgency,
        assignedMaster: job.assignedMaster ?? null,
        clientPhone: job.clientPhone,
        cancelled: !!job.cancellation,
        hasDiagnosis: hasFindings(job.diagnosis),
        benchStartedAt: job.benchStartedAt ?? null,
        quote: job.quote ? { version: job.quote.version, validUntil: job.quote.validUntil } : null,
    };
}

/** Which jobs an actor may see at all. null = none. Scopes OR together; the front scope sees everything. */
export function visibilityFilter(actor: RepairActor): Record<string, unknown> | null {
    if (actor.scopes.includes("front-jobs")) return {};
    const clauses: Record<string, unknown>[] = [];
    if (actor.scopes.includes("workshop-queue")) {
        // The master's own jobs, plus the open queue (received, unclaimed, not cancelled) they may claim.
        clauses.push({ assignedMaster: actor.phone }, { status: "received", assignedMaster: null, cancellation: null });
    }
    if (actor.scopes.includes("my-orders")) clauses.push({ clientPhone: actor.phone });
    return clauses.length ? { $or: clauses } : null;
}

async function recordEvent(
    session: mongoose.ClientSession | undefined,
    job: { _id: mongoose.Types.ObjectId; number: string },
    e: { kind: string; actor: { phone: string; name: string; role: string }; from: string; to: string; text: string; publicLabel: string | null; data?: Record<string, unknown>; at: Date },
) {
    await JobEvent.create(
        [{ jobId: job._id, number: job.number, at: e.at, kind: e.kind, byPhone: e.actor.phone, byName: e.actor.name, byRole: e.actor.role, fromStatus: e.from, toStatus: e.to, text: e.text, publicLabel: e.publicLabel, data: e.data ?? {} }],
        { session },
    );
}

async function eventsOf(jobId: mongoose.Types.ObjectId): Promise<EventDoc[]> {
    return (await JobEvent.find({ jobId }).sort({ at: 1, _id: 1 }).lean()) as unknown as EventDoc[];
}

// ─── Creation ────────────────────────────────────────────────────────

export async function createPublicRequest(input: PublicRequestInput, now = new Date()): Promise<{ number: string; publicToken: string; duplicate: boolean }> {
    await connectToDatabase();
    const phone = normalizePhone(input.phoneNumber);
    if (!phone) throw new RepairError(400, "invalid_phone", "Невірний формат номера телефону");

    // Idempotency: a double-clicked or retried submit within minutes returns the same request instead of creating another.
    const recent = await ServiceJob.findOne({ clientPhone: phone, description: input.description, status: "pool", createdAt: { $gte: new Date(now.getTime() - DUPLICATE_WINDOW_MS) } }).lean();
    if (recent) return { number: recent.number, publicToken: recent.publicToken, duplicate: true };

    const number = formatNumber(await nextCounterValue("repair-job"));
    const publicToken = randomBytes(16).toString("hex");
    const device = { brand: normalizeBrand(input.device?.brand ?? ""), model: input.device?.model ?? "", serial: normalizeSerial(input.device?.serial ?? "") };
    const urgency = input.urgency ?? "normal";

    const job = await withTransaction(async (session) => {
        const [created] = await ServiceJob.create(
            [{ number, publicToken, source: "web", clientName: input.name, clientPhone: phone, description: input.description, device, urgency, faultCategory: input.faultCategory ?? "", status: "pool", createdBy: "public" }],
            { session },
        );
        await recordEvent(session, created, { kind: "created", actor: { phone: "", name: input.name, role: "public" }, from: "", to: "pool", text: "Заявку подано через сайт", publicLabel: "Заявку отримано", at: now });
        return created;
    });

    await logAudit({ action: "repair.created", entityType: "repair-job", entityId: job._id.toString(), userId: phone, userPhone: phone, userName: input.name, details: { number, source: "web" } });
    await notifyForEvent(job, "created", "");
    return { number, publicToken, duplicate: false };
}

export interface WalkInResult {
    id: string;
    number: string;
    publicToken: string;
    activation: { requested: boolean; sent: boolean; error?: string };
}

function walkInActivation(state: WalkInActivationState): WalkInResult["activation"] {
    switch (state) {
        case "not_requested": return { requested: false, sent: false };
        case "sent": return { requested: true, sent: true };
        case "mocked": return { requested: true, sent: false, error: "SMS не надіслано: тестовий режим." };
        case "already_active": return { requested: true, sent: false, error: "Акаунт клієнта вже активовано." };
        case "failed": return { requested: true, sent: false, error: "Не вдалося надіслати SMS." };
        case "pending": return { requested: true, sent: false, error: "Надсилання SMS ще не підтверджено." };
    }
}

export async function createWalkIn(actor: RepairActor, input: WalkInInput, opts: { baseUrl?: string; now?: Date } = {}): Promise<WalkInResult> {
    if (!actor.scopes.includes("front-jobs")) throw new RepairError(403, "forbidden", "Недостатньо прав для цієї дії.");
    try {
        return await persistWalkIn(actor, input, opts);
    } catch (error) {
        if (!input.idempotencyKey || error instanceof RepairError) throw error;
        // Mongo errors can embed indexed values or the operation's document. Never log these for keyed intake.
        throw new Error("Keyed walk-in request failed");
    }
}

async function persistWalkIn(actor: RepairActor, input: WalkInInput, opts: { baseUrl?: string; now?: Date }): Promise<WalkInResult> {
    await connectToDatabase();
    const now = opts.now ?? new Date();
    const phone = normalizePhone(input.phoneNumber);
    if (!phone) throw new RepairError(400, "invalid_phone", "Невірний формат номера телефону");

    const urgency = input.urgency ?? "normal";
    const device = { brand: normalizeBrand(input.device.brand), model: input.device.model, serial: normalizeSerial(input.device.serial) };
    const source = input.source ?? "walk_in";
    const accessories = input.accessories ?? [];
    const faultCategory = input.faultCategory ?? "";
    const key = input.idempotencyKey;
    let activationState: WalkInActivationState = input.sendActivationLink ? "pending" : "not_requested";
    // Fixed allowlist of normalized intake values, never the raw request, generated tokens or other credentials.
    const fingerprint = key && createHash("sha256").update(JSON.stringify([
        "walk-in-v1", input.name, phone, input.description, device.brand, device.model, device.serial,
        urgency, faultCategory, [...new Set(accessories)].sort(), source, !!input.sendActivationLink,
    ])).digest("hex");
    const replay = async (): Promise<WalkInResult | null> => {
        const job = await ServiceJob.findOne({ createdBy: actor.phone, "walkInRequest.key": key })
            .read("primary").select("number publicToken +walkInRequest").lean();
        if (!job?.walkInRequest) return null;
        if (job.walkInRequest.fingerprint !== fingerprint) {
            throw new RepairError(409, "idempotency_conflict", "Цей ключ уже використано для іншої заявки.");
        }
        return { id: String(job._id), number: job.number, publicToken: job.publicToken, activation: walkInActivation(job.walkInRequest.activation) };
    };
    if (key) {
        await verifyWalkInRequestIndex();
        const result = await replay();
        if (result) return result;
    }

    // A client without an account gets a pending one (no password) so the job shows up in their cabinet once they activate.
    async function provisionClient(session?: mongoose.ClientSession) {
        const query = User.findOne({ phoneNumber: phone }, { _id: 1 });
        if (session) query.session(session);
        if (await query.lean()) return;
        try {
            await User.create([{ name: input.name, phoneNumber: phone, role: "client" }], { session });
        } catch (error) {
            // A transaction must abort on duplicate; the keyed caller can retry it once.
            if (session || !(error instanceof mongoose.mongo.MongoServerError && error.code === 11000)) throw error;
        }
    }
    if (!key) await provisionClient();

    const number = formatNumber(await nextCounterValue("repair-job"));
    const publicToken = randomBytes(16).toString("hex");

    const insert = () => withTransaction(async (session) => {
        const [created] = await ServiceJob.create(
            [
                {
                    number, publicToken, source, clientName: input.name, clientPhone: phone, description: input.description, device, urgency, status: "received",
                    faultCategory, accessories, receivedAt: now, receivedBy: actor.phone, createdBy: actor.phone, ...(urgency === "urgent" ? { slaDueAt: addWorkingDays(now, 1) } : {}),
                    ...(key ? { walkInRequest: { key, fingerprint, activation: activationState } } : {}),
                },
            ],
            { session },
        );
        // Do not create any client account for a competing request that loses the key constraint.
        if (key) await provisionClient(session);
        const who = { phone: actor.phone, name: actor.name, role: actor.role };
        await recordEvent(session, created, { kind: "created", actor: who, from: "", to: "pool", text: "Заявку створено менеджером", publicLabel: "Заявку отримано", at: now });
        await recordEvent(session, created, { kind: "register", actor: who, from: "pool", to: "received", text: "Пристрій прийнято в сервіс", publicLabel: "Пристрій прийнято в сервіс", at: new Date(now.getTime() + 1) });
        return created;
    });

    let job: Awaited<ReturnType<typeof insert>>;
    for (let attempt = 0; ; attempt++) {
        try {
            job = await insert();
            break;
        } catch (error) {
            if (!key || !(error instanceof mongoose.mongo.MongoServerError) || error.code !== 11000) throw error;
            // The winning transaction has already reserved activation. A loser must stop before all side effects.
            const result = await replay();
            if (result) return result;
            // A different intake (or account registration) may have provisioned this customer concurrently.
            if (attempt !== 0 || error.keyPattern?.phoneNumber !== 1) throw error;
        }
    }

    if (input.sendActivationLink) {
        let attemptedDelivery = false;
        try {
            const token = await issueActivationToken(phone, now);
            if (token) {
                const message = activationLinkSms(input.name, buildActivationLink(opts.baseUrl ?? BASE_URL, token));
                attemptedDelivery = true;
                const result = key ? await sendSMS(phone, message, { redactLogs: true }) : await sendSMS(phone, message);
                activationState = key && result.provider === "mock" ? "mocked" : "sent";
            } else {
                activationState = "already_active";
            }
        } catch (error) {
            if (key) console.error("Keyed walk-in activation failed");
            else console.error("Activation SMS failed:", error);
            // A transport error can occur after acceptance. Never resend on replay or assert non-delivery.
            activationState = key && attemptedDelivery ? "pending" : "failed";
        }
        if (key && activationState !== "pending") {
            try {
                await ServiceJob.updateOne({ _id: job._id }, { $set: { "walkInRequest.activation": activationState } }, { timestamps: false });
            } catch {
                // Creation committed already. Return the job, without promising more than a retry can verify.
                console.error("Keyed walk-in activation outcome could not be recorded");
                activationState = "pending";
            }
        }
    }

    const activation = walkInActivation(activationState);
    await logAudit(
        { action: "repair.created", entityType: "repair-job", entityId: job._id.toString(), userId: actor.phone, userPhone: actor.phone, userName: actor.name, details: { number, source, activationSent: activation.sent } },
        key ? { redactLogs: true } : undefined,
    );
    return { id: job._id.toString(), number, publicToken, activation };
}

// ─── Transitions ─────────────────────────────────────────────────────

async function resolveMaster(phoneInput: string): Promise<{ phone: string; name: string } | null> {
    const phone = normalizePhone(phoneInput);
    if (!phone) return null;
    const user = await User.findOne({ phoneNumber: phone, active: { $ne: false } }, { name: 1, role: 1, phoneNumber: 1 }).lean();
    if (!user) return null;
    const role = await getRoleBySlug(user.role);
    return canAccessPage(role, "workshop-queue") ? { phone: user.phoneNumber, name: user.name } : null;
}

/** Jobs currently occupying a master's bench (every pre-"ready" status they are assigned to). */
export async function countActiveFor(masterPhone: string): Promise<number> {
    await connectToDatabase();
    return ServiceJob.countDocuments({ assignedMaster: masterPhone, cancellation: null, status: { $in: [...MASTER_ACTIVE_STATUSES] } });
}

async function applyAction(job: JobDoc, input: ActionInput, actor: RepairActor, now: Date): Promise<JobDoc> {
    // Self-service claiming is capped so nobody hoards the queue; managers (assign) and the admin are not limited.
    if (input.action === "claim" && actor.role !== "admin" && (await countActiveFor(actor.phone)) >= MASTER_WIP_LIMIT) {
        throw new RepairError(409, "wip_limit", `У вас уже ${MASTER_WIP_LIMIT} активних заявок. Завершіть одну з них, щоб узяти нову.`);
    }
    const master = input.action === "assign" ? await resolveMaster(input.masterPhone) : undefined;
    const result = evaluateAction(toJobState(job), input, actor, { now, master });
    if (!result.ok) throw new RepairError(result.status, result.code, result.message);
    const { plan } = result;

    const filter: Record<string, unknown> = { _id: job._id, status: job.status, version: job.version };
    if (input.action === "claim") filter.assignedMaster = null;
    const benchStart = input.action === "start_bench";
    if (benchStart) Object.assign(filter, { assignedMaster: actor.phone, cancellation: null, benchStartedAt: null });
    const update: Record<string, unknown> = { $set: { ...plan.set, status: plan.to }, $inc: { version: 1 } };
    if (plan.unset.length) update.$unset = Object.fromEntries(plan.unset.map((k) => [k, ""]));

    const updated = await withTransaction(async (session) => {
        // Compare-and-set on (status, version): of two concurrent writers exactly one matches; the other gets a 409.
        // Bench confirmation is internal; updatedAt is visible to customers and drives idle age/sort.
        const doc = (await ServiceJob.findOneAndUpdate(filter, update, { new: true, session, ...(benchStart ? { timestamps: false } : {}) }).lean()) as JobDoc | null;
        if (!doc) throw new RepairError(409, "conflict", "Заявку щойно змінено. Оновіть сторінку й повторіть дію.");
        await recordEvent(session, doc, {
            kind: plan.event.kind, actor: { phone: actor.phone, name: actor.name, role: actor.role }, from: job.status, to: plan.to, text: plan.event.text, publicLabel: plan.event.publicLabel, data: plan.event.data, at: now,
        });
        return doc;
    });

    await logAudit({
        action: `repair.${input.action}`, entityType: "repair-job", entityId: job._id.toString(), userId: actor.phone || "track_link", userPhone: actor.phone, userName: actor.name,
        details: { number: job.number, from: job.status, to: plan.to, via: actor.via ?? "session", ...plan.event.data },
    });
    await notifyForEvent(updated, input.action, actor.phone);
    return updated;
}

/** Runs one action on a job the actor can see. Not-visible and not-found are indistinguishable (404). */
export async function performAction(jobId: string, input: ActionInput, actor: RepairActor, now = new Date()) {
    await connectToDatabase();
    if (!mongoose.isValidObjectId(jobId)) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    const visible = visibilityFilter(actor);
    if (!visible) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    const job = (await ServiceJob.findOne({ _id: jobId, ...visible }).lean()) as JobDoc | null;
    if (!job) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    const updated = await applyAction(job, input, actor, now);
    return presentForActor(updated, actor, now);
}

// ─── Reading ─────────────────────────────────────────────────────────

async function presentForActor(job: JobDoc, actor: RepairActor, now = new Date()) {
    void now;
    const events = await eventsOf(job._id);
    const actions = availableActions(toJobState(job), actor);
    const staff = actor.scopes.includes("front-jobs") || actor.scopes.includes("workshop-queue");
    return staff ? staffView(job, events, actor, actions) : clientView(job, events, actions);
}

export async function getJobForActor(jobId: string, actor: RepairActor) {
    await connectToDatabase();
    if (!mongoose.isValidObjectId(jobId)) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    const visible = visibilityFilter(actor);
    if (!visible) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    const job = (await ServiceJob.findOne({ _id: jobId, ...visible }).lean()) as JobDoc | null;
    if (!job) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    return presentForActor(job, actor);
}

export interface ListQuery {
    status?: RepairStatus;
    q?: string;
    page: number;
    limit: number;
    /** "open" hides closed and cancelled jobs; "archive" shows only those. */
    scope?: "open" | "all" | "archive";
    focus?: Focus;
    sort?: Sort;
}

export async function listJobs(actor: RepairActor, query: ListQuery, now = new Date()) {
    await connectToDatabase();
    const visible = visibilityFilter(actor);
    if (!visible) return { items: [], total: 0, page: query.page, limit: query.limit };

    const and: Record<string, unknown>[] = [visible];
    if (query.status && (REPAIR_STATUSES as readonly string[]).includes(query.status)) and.push({ status: query.status });
    if (query.scope === "open") and.push({ status: { $ne: "closed" }, cancellation: null });
    if (query.scope === "archive") and.push({ $or: [{ status: "closed" }, { cancellation: { $ne: null } }] });
    // Free-text search is a manager tool: it matches client phones and names, which other roles must not be able to probe.
    if (query.q && actor.scopes.includes("front-jobs")) {
        const rx = new RegExp(escapeRegex(query.q.trim().slice(0, 60)), "i");
        const digits = query.q.replace(/\D/g, "");
        and.push({ $or: [{ number: rx }, { clientName: rx }, { "device.brand": rx }, { "device.model": rx }, ...(digits.length >= 4 ? [{ clientPhone: new RegExp(escapeRegex(digits)) }] : [])] });
    }
    if (query.focus) {
        const focused = focusFilter(query.focus, actor, now);
        if (!focused) return { items: [], total: 0, page: query.page, limit: query.limit };
        and.push(focused);
    }
    const filter = { $and: and };
    const [docs, total] = await Promise.all([
        ServiceJob.find(filter).sort(sortSpec(query.sort ?? "updated")).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
        ServiceJob.countDocuments(filter),
    ]);
    return { items: (docs as unknown as JobDoc[]).map((j) => listItem(j, actor, now)), total, page: query.page, limit: query.limit };
}

// ─── Public tracking (capability URL) ────────────────────────────────

const TOKEN_ACTOR: RepairActor = { phone: "", name: "Клієнт (посилання)", role: "client", scopes: ["my-orders"], via: "token" };

async function jobByToken(token: string): Promise<JobDoc> {
    if (!TOKEN_RE.test(token)) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    await connectToDatabase();
    const job = (await ServiceJob.findOne({ publicToken: token }).lean()) as JobDoc | null;
    if (!job) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    return job;
}

export async function getTrackView(token: string) {
    const job = await jobByToken(token);
    return trackView(job, await eventsOf(job._id), availableActions(toJobState(job), TOKEN_ACTOR));
}

export async function decideByToken(token: string, decision: "approve" | "decline", version: number, reason?: string, now = new Date()) {
    const job = await jobByToken(token);
    const input: ActionInput = decision === "approve" ? { action: "approve_quote", version } : { action: "decline_quote", version, reason };
    const updated = await applyAction(job, input, TOKEN_ACTOR, now);
    return trackView(updated, await eventsOf(updated._id), availableActions(toJobState(updated), TOKEN_ACTOR));
}

// ─── Distribution: take the next job ─────────────────────────────────

/**
 * A master asks for "the next one": urgent first, then the earliest SLA, then the oldest. Several masters pressing
 * the button at once never get the same job: a lost compare-and-set simply moves on to the next candidate.
 */
export async function claimNext(actor: RepairActor, now = new Date()) {
    if (!actor.scopes.includes("workshop-queue")) throw new RepairError(403, "forbidden", "Недостатньо прав для цієї дії.");
    await connectToDatabase();
    const candidates = (await ServiceJob.find({ status: "received", assignedMaster: null, cancellation: null }).sort({ urgency: -1, slaDueAt: 1, createdAt: 1, _id: 1 }).limit(8).lean()) as unknown as JobDoc[];
    for (const job of candidates) {
        try {
            const updated = await applyAction(job, { action: "claim" }, actor, now);
            return presentForActor(updated, actor, now);
        } catch (error) {
            if (error instanceof RepairError && (error.code === "conflict" || error.code === "already_assigned" || error.code === "wrong_status" || error.code === "cancelled")) continue;
            throw error;
        }
    }
    throw new RepairError(404, "queue_empty", "У черзі немає вільних заявок.");
}

// ─── Notes and history ───────────────────────────────────────────────

/**
 * Internal note on a job. Deliberately outside the state machine: it does not touch the job document, so a note
 * never collides with a concurrent transition. Allowed on closed and cancelled jobs too (it is a record, not a step).
 */
export async function addNote(jobId: string, text: string, actor: RepairActor, now = new Date()) {
    await connectToDatabase();
    if (!mongoose.isValidObjectId(jobId)) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    const visible = visibilityFilter(actor);
    const front = actor.scopes.includes("front-jobs");
    const workshop = actor.scopes.includes("workshop-queue");
    if (!visible || (!front && !workshop)) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    const job = (await ServiceJob.findOne({ _id: jobId, ...visible }).lean()) as JobDoc | null;
    if (!job) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    if (!front && actor.role !== "admin" && job.assignedMaster !== actor.phone) throw new RepairError(403, "not_assigned", "Нотатки можна додавати лише до власних заявок.");

    await recordEvent(undefined, job, { kind: "note", actor: { phone: actor.phone, name: actor.name, role: actor.role }, from: job.status, to: job.status, text, publicLabel: null, at: now });
    await logAudit({ action: "repair.note", entityType: "repair-job", entityId: jobId, userId: actor.phone, userPhone: actor.phone, userName: actor.name, details: { number: job.number, length: text.length } });
    return presentForActor(job, actor, now);
}

// ─── Context for the manager: this client's and this machine's history ─

export async function relatedJobs(jobId: string, actor: RepairActor) {
    if (!actor.scopes.includes("front-jobs")) throw new RepairError(403, "forbidden", "Недостатньо прав для цієї дії.");
    await connectToDatabase();
    if (!mongoose.isValidObjectId(jobId)) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    const job = (await ServiceJob.findById(jobId).lean()) as JobDoc | null;
    if (!job) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    const brief = (j: JobDoc) => ({
        id: j._id.toString(), number: j.number, status: j.status, statusLabel: statusLabelOf(j), cancelled: !!j.cancellation,
        device: { brand: j.device.brand, model: j.device.model }, createdAt: j.createdAt, totalKop: j.quote?.totalKop ?? null,
    });
    const [sameClient, sameDevice] = await Promise.all([
        ServiceJob.find({ clientPhone: job.clientPhone, _id: { $ne: job._id } }).sort({ createdAt: -1 }).limit(10).lean(),
        job.device.serial ? ServiceJob.find({ "device.serial": job.device.serial, _id: { $ne: job._id } }).sort({ createdAt: -1 }).limit(10).lean() : Promise.resolve([]),
    ]);
    return { sameClient: (sameClient as unknown as JobDoc[]).map(brief), sameDevice: (sameDevice as unknown as JobDoc[]).map(brief) };
}
