"use client";

/**
 * Shrinks a photo in the browser before upload: longest side ≤ maxSide, re-encoded as JPEG. A phone photo of 4–8 MB
 * becomes a few hundred KB, which keeps the request far below the serverless body limit and the GridFS footprint small.
 * Falls back to the original file when it is already small or cannot be decoded (the server validates it either way).
 */
export async function downscaleImage(file: File, maxSide = 1600, quality = 0.82): Promise<Blob> {
    if (!file.type.startsWith("image/")) return file;
    try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
        if (scale === 1 && file.size <= 900_000 && file.type === "image/jpeg") {
            bitmap.close();
            return file;
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        return blob && blob.size < file.size ? blob : file;
    } catch {
        return file;
    }
}

/** Keep photo-free creation requests JSON; downscale selected photos before multipart upload. */
export async function creationPayload(data: object, selected: FormDataEntryValue | null) {
    if (!(selected instanceof File) || !selected.name) return data;
    const image = await downscaleImage(selected);
    const form = new FormData();
    form.set("data", JSON.stringify(data));
    form.set("file", image, image === selected ? selected.name : selected.name.replace(/\.[^.]+$/, "") + ".jpg");
    return form;
}
