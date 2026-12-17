import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import mongoose from "mongoose";
import JobAttachment from "@/models/jobAttachment";
import JobEvent from "@/models/jobEvent";
import ServiceJob from "@/models/serviceJob";
import { connectToDatabase } from "@/lib/mongodb";
import { logAudit } from "@/lib/audit";
import { ATTACHMENT_KIND_LABELS, ATTACHMENT_LIMITS, type AttachmentKind } from "@/config/repair";
import { RepairError, visibilityFilter } from "@/lib/repair/service";
import type { RepairActor } from "@/lib/repair/rules";
import type { JobDoc } from "@/lib/repair/views";

/**
 * Photos of a machine (condition at intake, findings, repair). Bytes go to MongoDB GridFS — no extra vendor —
 * and the browser downsizes images before upload so a request stays under the ~4.5 MB serverless body limit.
 * The file type is decided by its magic bytes, never by the name or the declared content type.
 */

const BUCKET = "jobfiles";
type ImageType = "image/jpeg" | "image/png" | "image/webp";
const EXT: Record<ImageType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export function sniffImage(bytes: Uint8Array): ImageType | null {
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
    if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
    if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
    return null;
}

const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: BUCKET });

/** Display name only (never used as a path): drops directories and control characters, caps the length. */
export function safeDisplayName(name: string): string {
    const base = name.split(/[\\/]/).pop() ?? "";
    return base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").trim().slice(0, 80);
}

const canSee = (actor: RepairActor) => actor.scopes.includes("front-jobs") || actor.scopes.includes("workshop-queue");

async function visibleJob(jobId: string, actor: RepairActor): Promise<JobDoc> {
    await connectToDatabase();
    if (!mongoose.isValidObjectId(jobId)) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    const visible = visibilityFilter(actor);
    if (!visible) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    const job = (await ServiceJob.findOne({ _id: jobId, ...visible }).lean()) as JobDoc | null;
    if (!job) throw new RepairError(404, "not_found", "Заявку не знайдено.");
    return job;
}

const canUpload = (job: JobDoc, actor: RepairActor) =>
    actor.scopes.includes("front-jobs") || (actor.scopes.includes("workshop-queue") && (actor.role === "admin" || job.assignedMaster === actor.phone));

const present = (a: { _id: unknown; kind: string; caption: string; clientVisible: boolean; size: number; contentType: string; originalName: string; uploadedBy: string; uploadedByName: string; createdAt: Date }, actor: RepairActor) => ({
    id: String(a._id), kind: a.kind, caption: a.caption, clientVisible: a.clientVisible, size: a.size, contentType: a.contentType, name: a.originalName, uploadedByName: a.uploadedByName, createdAt: a.createdAt,
    /** The caller uploaded it (a master may delete only their own). */
    mine: a.uploadedBy === actor.phone,
});

export async function listAttachments(jobId: string, actor: RepairActor) {
    const job = await visibleJob(jobId, actor);
    const filter = { jobId: job._id, ...(canSee(actor) ? {} : { clientVisible: true }) };
    const items = await JobAttachment.find(filter).sort({ createdAt: 1, _id: 1 }).lean();
    return { items: items.map((a) => present(a, actor)), canUpload: canUpload(job, actor), limit: ATTACHMENT_LIMITS.maxPerJob };
}

export async function uploadAttachment(jobId: string, file: { bytes: Buffer; name: string }, meta: { kind: AttachmentKind; caption: string; clientVisible: boolean }, actor: RepairActor) {
    const job = await visibleJob(jobId, actor);
    if (!canUpload(job, actor)) throw new RepairError(403, "forbidden", "Недостатньо прав для завантаження фото.");
    if (file.bytes.length === 0) throw new RepairError(400, "empty_file", "Файл порожній.");
    if (file.bytes.length > ATTACHMENT_LIMITS.maxBytes) throw new RepairError(400, "too_large", `Файл завеликий (максимум ${Math.round(ATTACHMENT_LIMITS.maxBytes / 1_000_000)} МБ).`);
    const type = sniffImage(file.bytes);
    if (!type) throw new RepairError(400, "bad_type", "Підтримуються лише зображення JPEG, PNG та WebP.");
    if ((await JobAttachment.countDocuments({ jobId: job._id })) >= ATTACHMENT_LIMITS.maxPerJob) {
        throw new RepairError(409, "too_many", `До заявки можна додати не більше ${ATTACHMENT_LIMITS.maxPerJob} фото.`);
    }

    const storedName = `${job._id.toString()}/${randomUUID()}.${EXT[type]}`;
    const fileId = await new Promise<mongoose.Types.ObjectId>((resolve, reject) => {
        const up = bucket().openUploadStream(storedName, { contentType: type, metadata: { jobId: job._id.toString() } });
        up.on("error", reject);
        up.on("finish", () => resolve(up.id as mongoose.Types.ObjectId));
        up.end(file.bytes);
    });
    try {
        const doc = await JobAttachment.create({
            jobId: job._id, number: job.number, fileId, contentType: type, size: file.bytes.length, kind: meta.kind, caption: meta.caption.slice(0, 200),
            clientVisible: meta.clientVisible, originalName: safeDisplayName(file.name), uploadedBy: actor.phone, uploadedByName: actor.name,
        });
        await JobEvent.create([{ jobId: job._id, number: job.number, at: new Date(), kind: "attachment", byPhone: actor.phone, byName: actor.name, byRole: actor.role, fromStatus: job.status, toStatus: job.status, text: `Додано фото: ${ATTACHMENT_KIND_LABELS[meta.kind]}`, publicLabel: null, data: { attachmentId: String(doc._id) } }]);
        await logAudit({ action: "repair.attachment_added", entityType: "repair-job", entityId: job._id.toString(), userId: actor.phone, userPhone: actor.phone, userName: actor.name, details: { number: job.number, size: file.bytes.length, kind: meta.kind } });
        return present(doc, actor);
    } catch (error) {
        // Never leave orphaned bytes behind if the metadata could not be saved.
        await bucket().delete(fileId).catch(() => undefined);
        throw error;
    }
}

async function loadOwned(jobId: string, attachmentId: string, actor: RepairActor) {
    const job = await visibleJob(jobId, actor);
    if (!mongoose.isValidObjectId(attachmentId)) throw new RepairError(404, "not_found", "Фото не знайдено.");
    const att = await JobAttachment.findOne({ _id: attachmentId, jobId: job._id }).lean();
    // Clients only ever see what staff marked visible; for them an invisible file simply does not exist.
    if (!att || (!canSee(actor) && !att.clientVisible)) throw new RepairError(404, "not_found", "Фото не знайдено.");
    return { job, att };
}

export async function readAttachment(jobId: string, attachmentId: string, actor: RepairActor) {
    const { att } = await loadOwned(jobId, attachmentId, actor);
    const chunks: Buffer[] = [];
    for await (const chunk of bucket().openDownloadStream(att.fileId)) chunks.push(chunk as Buffer);
    return { bytes: Buffer.concat(chunks), contentType: att.contentType, name: att.originalName };
}

export async function updateAttachment(jobId: string, attachmentId: string, patch: { caption?: string; clientVisible?: boolean; kind?: AttachmentKind }, actor: RepairActor) {
    if (!actor.scopes.includes("front-jobs")) throw new RepairError(403, "forbidden", "Недостатньо прав для цієї дії.");
    const { job, att } = await loadOwned(jobId, attachmentId, actor);
    const set: Record<string, unknown> = {};
    if (patch.caption !== undefined) set.caption = patch.caption.slice(0, 200);
    if (patch.clientVisible !== undefined) set.clientVisible = patch.clientVisible;
    if (patch.kind !== undefined) set.kind = patch.kind;
    const updated = await JobAttachment.findByIdAndUpdate(att._id, { $set: set }, { new: true }).lean();
    await logAudit({ action: "repair.attachment_updated", entityType: "repair-job", entityId: job._id.toString(), userId: actor.phone, userPhone: actor.phone, userName: actor.name, details: { number: job.number, ...set } });
    return present(updated!, actor);
}

export async function deleteAttachment(jobId: string, attachmentId: string, actor: RepairActor) {
    const { job, att } = await loadOwned(jobId, attachmentId, actor);
    const own = actor.scopes.includes("workshop-queue") && att.uploadedBy === actor.phone;
    if (!actor.scopes.includes("front-jobs") && !own) throw new RepairError(403, "forbidden", "Недостатньо прав для цієї дії.");
    await bucket().delete(att.fileId).catch(() => undefined);
    await JobAttachment.deleteOne({ _id: att._id });
    await logAudit({ action: "repair.attachment_deleted", entityType: "repair-job", entityId: job._id.toString(), userId: actor.phone, userPhone: actor.phone, userName: actor.name, details: { number: job.number, attachmentId } });
    return { deleted: true };
}

export const streamOf = (bytes: Buffer) => Readable.toWeb(Readable.from(bytes)) as ReadableStream;
