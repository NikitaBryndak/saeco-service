import { randomUUID } from "node:crypto";
import { finished } from "node:stream/promises";
import mongoose from "mongoose";
import { ATTACHMENT_LIMITS } from "@/config/repair";

type ImageType = (typeof ATTACHMENT_LIMITS.types)[number];
const EXT: Record<ImageType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export function sniffImage(bytes: Uint8Array): ImageType | null {
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
    if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
    if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
    return null;
}

/** Display name only: the original name never becomes a storage path. */
export function safeDisplayName(name: string): string {
    const base = name.split(/[\\/]/).pop() ?? "";
    return base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").trim().slice(0, 80);
}

export const photoBucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: "jobfiles" });

export interface PreparedPhoto { bytes: Buffer; type: ImageType; name: string }

export async function storePhoto(jobId: mongoose.Types.ObjectId, photo: PreparedPhoto) {
    const bucket = photoBucket();
    const up = bucket.openUploadStream(`${jobId}/${randomUUID()}.${EXT[photo.type]}`, { contentType: photo.type, metadata: { jobId: jobId.toString() } });
    const fileId = up.id as mongoose.Types.ObjectId;
    try {
        const completion = finished(up);
        up.end(photo.bytes);
        await completion;
    } catch (error) {
        await bucket.delete(fileId).catch(() => undefined);
        throw error;
    }
    return { fileId, contentType: photo.type, size: photo.bytes.length, originalName: safeDisplayName(photo.name) };
}
