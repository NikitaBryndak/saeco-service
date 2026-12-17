import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn(async () => ({ provider: "mock", messageId: "m" })), resetSmsState: vi.fn() }));
import type { NextRequest } from "next/server";
import mongoose from "mongoose";
import { POST as publicRequest } from "@/app/api/public/requests/route";
import { POST as jobAction } from "@/app/api/jobs/[id]/actions/route";
import { GET as listGet, POST as uploadPost } from "@/app/api/jobs/[id]/attachments/route";
import { GET as fileGet, PATCH as filePatch, DELETE as fileDelete } from "@/app/api/jobs/[id]/attachments/[aid]/route";
import ServiceJob from "@/models/serviceJob";
import JobAttachment from "@/models/jobAttachment";
import JobEvent from "@/models/jobEvent";
import AuditLog from "@/models/auditLog";
import { sniffImage, safeDisplayName } from "@/lib/repair/attachments";
import { ATTACHMENT_LIMITS } from "@/config/repair";
import { makeCast, signInAs, jsonRequest, params, PHONES, type TestUser } from "../helpers";

let cast: Awaited<ReturnType<typeof makeCast>>;
beforeEach(async () => {
    cast = await makeCast();
});

const jpeg = (size = 2000) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size, 7)]);
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 1)]);
const webp = () => Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x10, 0, 0, 0]), Buffer.from("WEBP"), Buffer.alloc(100, 2)]);

const json = async (r: Response) => ({ status: r.status, body: await r.json() });
const files = () => mongoose.connection.db!.collection("jobfiles.files").countDocuments();

async function newJob(assignTo?: TestUser) {
    const r = await publicRequest(jsonRequest("/api/public/requests", "POST", { name: "Марія Коваль", phoneNumber: PHONES.client, description: "Кавомашина не заварює каву, шумить", device: { brand: "Saeco" } }, { "x-forwarded-for": "80.0.0.1" }) as NextRequest);
    const job = (await ServiceJob.findOne({ number: (await r.json()).number }).lean())!;
    const id = String(job._id);
    await signInAs(cast.manager);
    await jobAction(jsonRequest(`/api/jobs/${id}/actions`, "POST", { action: "register", device: { brand: "Saeco" } }) as NextRequest, params({ id }));
    if (assignTo) {
        await signInAs(cast.manager);
        await jobAction(jsonRequest(`/api/jobs/${id}/actions`, "POST", { action: "assign", masterPhone: assignTo.phoneNumber }) as NextRequest, params({ id }));
    }
    return id;
}

function formRequest(url: string, fields: Record<string, string | { bytes: Buffer; name: string; type: string }>, headers: Record<string, string> = {}) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, typeof v === "string" ? v : new File([new Uint8Array(v.bytes)], v.name, { type: v.type }));
    return new Request(`http://localhost${url}`, { method: "POST", headers: { host: "localhost", origin: "http://localhost", ...headers }, body: form }) as NextRequest;
}
async function upload(who: TestUser | null, id: string, file: { bytes: Buffer; name: string; type: string }, extra: Record<string, string> = {}) {
    await signInAs(who);
    return json(await uploadPost(formRequest(`/api/jobs/${id}/attachments`, { file, ...extra }), params({ id })));
}
async function list(who: TestUser | null, id: string) {
    await signInAs(who);
    return json(await listGet(jsonRequest(`/api/jobs/${id}/attachments`, "GET") as NextRequest, params({ id })));
}
async function download(who: TestUser | null, id: string, aid: string) {
    await signInAs(who);
    return fileGet(jsonRequest(`/api/jobs/${id}/attachments/${aid}`, "GET") as NextRequest, params({ id, aid }));
}

describe("file type detection", () => {
    it("recognises JPEG, PNG and WebP by magic bytes only", () => {
        expect(sniffImage(jpeg())).toBe("image/jpeg");
        expect(sniffImage(png())).toBe("image/png");
        expect(sniffImage(webp())).toBe("image/webp");
    });
    it.each([
        ["empty", Buffer.alloc(0)], ["text", Buffer.from("hello world")], ["html", Buffer.from("<html><script>alert(1)</script></html>")], ["svg", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')],
        ["pdf", Buffer.from("%PDF-1.7 ....")], ["gif", Buffer.from("GIF89a....")], ["exe", Buffer.from("MZ\x90\x00")], ["truncated jpeg", Buffer.from([0xff, 0xd8])], ["riff but not webp", Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE")])],
    ])("rejects %s", (_n, bytes) => expect(sniffImage(bytes)).toBeNull());
    it("display names never carry paths or control characters", () => {
        expect(safeDisplayName("../../etc/passwd")).toBe("passwd");
        expect(safeDisplayName("C:\\Users\\a\\photo.jpg")).toBe("photo.jpg");
        expect(safeDisplayName("a\u0000b\nc.jpg")).toBe("abc.jpg");
        expect(safeDisplayName("x".repeat(200)).length).toBe(80);
    });
});

describe("uploading", () => {
    it("stores the bytes in GridFS and the metadata next to the job; the file comes back byte for byte", async () => {
        const id = await newJob();
        const bytes = jpeg(5000);
        const up = await upload(cast.manager, id, { bytes, name: "IMG_001.jpg", type: "image/jpeg" }, { kind: "intake", caption: "Подряпина на корпусі" });
        expect(up.status).toBe(201);
        expect(up.body).toMatchObject({ kind: "intake", caption: "Подряпина на корпусі", clientVisible: false, size: bytes.length, contentType: "image/jpeg", name: "IMG_001.jpg", uploadedByName: cast.manager.name });
        expect(await files()).toBe(1);

        const res = await download(cast.manager, id, up.body.id);
        expect(res.status).toBe(200);
        expect(Buffer.from(await res.arrayBuffer()).equals(bytes)).toBe(true);
        expect(res.headers.get("content-type")).toBe("image/jpeg");
        expect(res.headers.get("x-content-type-options")).toBe("nosniff");
        expect(res.headers.get("content-security-policy")).toContain("sandbox");
        expect(res.headers.get("cache-control")).toContain("private");
    });

    it("records a timeline entry and an audit row (no bytes, no file names in the audit)", async () => {
        const id = await newJob();
        const up = await upload(cast.manager, id, { bytes: png(), name: "секретна-назва.png", type: "image/png" }, { kind: "diagnosis" });
        expect(up.status).toBe(201);
        expect(await JobEvent.countDocuments({ jobId: id, kind: "attachment", publicLabel: null })).toBe(1);
        const audit = (await AuditLog.findOne({ action: "repair.attachment_added" }).lean()) as unknown as { details: Record<string, unknown> };
        expect(audit?.details).toMatchObject({ kind: "diagnosis", size: png().length });
        expect(JSON.stringify(audit)).not.toContain("секретна");
    });

    it("decides the type by content, not by the declared MIME type or the extension", async () => {
        const id = await newJob();
        const html = Buffer.from("<html><script>alert(document.cookie)</script></html>");
        expect((await upload(cast.manager, id, { bytes: html, name: "photo.jpg", type: "image/jpeg" })).body.code).toBe("bad_type");
        expect((await upload(cast.manager, id, { bytes: Buffer.from('<svg onload="alert(1)"/>'), name: "x.png", type: "image/png" })).status).toBe(400);
        expect((await upload(cast.manager, id, { bytes: Buffer.from("%PDF-1.4"), name: "scan.jpg", type: "image/jpeg" })).status).toBe(400);
        // a real PNG with a lying name and MIME is stored as what it is
        const ok = await upload(cast.manager, id, { bytes: png(), name: "oops.txt", type: "text/plain" });
        expect(ok.status).toBe(201);
        expect(ok.body.contentType).toBe("image/png");
        expect(await files()).toBe(1);
        expect(await JobAttachment.countDocuments()).toBe(1);
    });

    it("rejects empty, oversized and missing files", async () => {
        const id = await newJob();
        expect((await upload(cast.manager, id, { bytes: Buffer.alloc(0), name: "e.jpg", type: "image/jpeg" })).body.code).toBe("empty_file");
        const big = await upload(cast.manager, id, { bytes: jpeg(ATTACHMENT_LIMITS.maxBytes + 10), name: "big.jpg", type: "image/jpeg" });
        expect([400, 413]).toContain(big.status);
        await signInAs(cast.manager);
        const none = await json(await uploadPost(formRequest(`/api/jobs/${id}/attachments`, { caption: "без файлу" }), params({ id })));
        expect(none.status).toBe(400);
        const notForm = await json(await uploadPost(jsonRequest(`/api/jobs/${id}/attachments`, "POST", { file: "x" }) as NextRequest, params({ id })));
        expect(notForm.status).toBe(400);
        expect(await files()).toBe(0);
        expect(await JobAttachment.countDocuments()).toBe(0);
    });

    it("rejects a body that declares itself too large before reading it", async () => {
        const id = await newJob();
        await signInAs(cast.manager);
        const req = formRequest(`/api/jobs/${id}/attachments`, { file: { bytes: jpeg(100), name: "a.jpg", type: "image/jpeg" } }, { "content-length": String(ATTACHMENT_LIMITS.maxBytes + 1_000_000) });
        expect((await uploadPost(req, params({ id }))).status).toBe(413);
    });

    it("caps the number of photos per job", async () => {
        const id = await newJob();
        for (let i = 0; i < ATTACHMENT_LIMITS.maxPerJob; i++) expect((await upload(cast.manager, id, { bytes: jpeg(100 + i), name: `p${i}.jpg`, type: "image/jpeg" })).status).toBe(201);
        const over = await upload(cast.manager, id, { bytes: jpeg(50), name: "extra.jpg", type: "image/jpeg" });
        expect(over.status).toBe(409);
        expect(over.body.code).toBe("too_many");
        expect(await files()).toBe(ATTACHMENT_LIMITS.maxPerJob);
    });

    it("falls back to safe defaults for bad metadata instead of failing", async () => {
        const id = await newJob();
        const up = await upload(cast.manager, id, { bytes: jpeg(), name: "a.jpg", type: "image/jpeg" }, { kind: "banana", clientVisible: "maybe", caption: "x".repeat(500) });
        expect(up.status).toBe(201);
        expect(up.body).toMatchObject({ kind: "other", clientVisible: false });
    });

    it("leaves no orphaned bytes when saving the metadata fails", async () => {
        const id = await newJob();
        const spy = vi.spyOn(JobAttachment, "create").mockRejectedValueOnce(new Error("db down"));
        vi.spyOn(console, "error").mockImplementation(() => {});
        const up = await upload(cast.manager, id, { bytes: jpeg(), name: "a.jpg", type: "image/jpeg" });
        spy.mockRestore();
        expect(up.status).toBe(500);
        expect(await files()).toBe(0);
        expect(await JobAttachment.countDocuments()).toBe(0);
    });
});

describe("who may upload", () => {
    const photo = { bytes: jpeg(), name: "a.jpg", type: "image/jpeg" };

    it("the manager and admin on any job; the assigned master on their own; nobody else", async () => {
        const id = await newJob(cast.master);
        expect((await upload(cast.manager, id, photo)).status).toBe(201);
        expect((await upload(cast.admin, id, photo)).status).toBe(201);
        expect((await upload(cast.master, id, photo)).status).toBe(201);
        expect((await upload(cast.master2, id, photo)).status).toBe(404); // not their job: invisible
        expect((await upload(cast.client, id, photo)).status).toBe(403);
        expect((await upload(null, id, photo)).status).toBe(401);
    });

    it("a master who can merely see a job in the open queue cannot attach to it until it is theirs", async () => {
        const id = await newJob();
        const r = await upload(cast.master, id, photo);
        expect(r.status).toBe(403);
        expect(await files()).toBe(0);
    });

    it("rejects cross-origin uploads (CSRF)", async () => {
        const id = await newJob();
        await signInAs(cast.manager);
        const req = formRequest(`/api/jobs/${id}/attachments`, { file: photo }, { origin: "https://evil.example" });
        expect((await uploadPost(req, params({ id }))).status).toBe(403);
    });
});

describe("who may see photos", () => {
    const photo = (n: number) => ({ bytes: jpeg(300 + n), name: `p${n}.jpg`, type: "image/jpeg" });

    it("staff see all; the client sees only what the manager marked visible", async () => {
        const id = await newJob(cast.master);
        const hidden = (await upload(cast.manager, id, photo(1), { caption: "Внутрішнє" })).body;
        const shown = (await upload(cast.manager, id, photo(2), { clientVisible: "true", caption: "Для клієнта" })).body;
        expect((await list(cast.manager, id)).body.items).toHaveLength(2);
        expect((await list(cast.master, id)).body.items).toHaveLength(2);
        const clientList = await list(cast.client, id);
        expect(clientList.body.items.map((i: { id: string }) => i.id)).toEqual([shown.id]);
        expect(clientList.body.canUpload).toBe(false);
        expect((await download(cast.client, id, shown.id)).status).toBe(200);
        expect((await download(cast.client, id, hidden.id)).status).toBe(404); // for the client it does not exist
    });

    it("another client, another master and anonymous visitors get nothing", async () => {
        const id = await newJob(cast.master);
        const a = (await upload(cast.manager, id, photo(3), { clientVisible: "true" })).body;
        expect((await download(cast.client2, id, a.id)).status).toBe(404);
        expect((await list(cast.client2, id)).status).toBe(404);
        expect((await download(cast.master2, id, a.id)).status).toBe(404);
        expect((await download(null, id, a.id)).status).toBe(401);
    });

    it("an attachment id from one job does not open under another job's URL", async () => {
        const first = await newJob(cast.master);
        const a = (await upload(cast.manager, first, photo(4))).body;
        await publicRequest(jsonRequest("/api/public/requests", "POST", { name: "Інший Клієнт", phoneNumber: "+380679000011", description: "Інша кавомашина не вмикається", device: { brand: "Philips" } }, { "x-forwarded-for": "80.0.0.9" }) as NextRequest);
        const other = String((await ServiceJob.findOne({ clientPhone: "+380679000011" }).lean())!._id);
        await signInAs(cast.manager);
        expect((await download(cast.manager, other, a.id)).status).toBe(404);
        expect((await download(cast.manager, first, "not-an-id")).status).toBe(404);
        expect((await download(cast.manager, first, "000000000000000000000000")).status).toBe(404);
    });
});

describe("editing and deleting", () => {
    const photo = { bytes: jpeg(), name: "a.jpg", type: "image/jpeg" };
    const patch = async (who: TestUser | null, id: string, aid: string, body: unknown) => {
        await signInAs(who);
        return json(await filePatch(jsonRequest(`/api/jobs/${id}/attachments/${aid}`, "PATCH", body) as NextRequest, params({ id, aid })));
    };
    const del = async (who: TestUser | null, id: string, aid: string) => {
        await signInAs(who);
        return json(await fileDelete(jsonRequest(`/api/jobs/${id}/attachments/${aid}`, "DELETE") as NextRequest, params({ id, aid })));
    };

    it("only the manager (or admin) changes visibility, caption and kind; the client sees the change at once", async () => {
        const id = await newJob(cast.master);
        const a = (await upload(cast.master, id, photo)).body;
        expect((await patch(cast.master, id, a.id, { clientVisible: true })).status).toBe(403);
        expect((await patch(cast.client, id, a.id, { clientVisible: true })).status).toBe(403);
        expect((await list(cast.client, id)).body.items).toHaveLength(0);
        const ok = await patch(cast.manager, id, a.id, { clientVisible: true, caption: "Фото для вас", kind: "repair" });
        expect(ok.status).toBe(200);
        expect(ok.body).toMatchObject({ clientVisible: true, caption: "Фото для вас", kind: "repair" });
        expect((await list(cast.client, id)).body.items).toHaveLength(1);
        await patch(cast.manager, id, a.id, { clientVisible: false });
        expect((await list(cast.client, id)).body.items).toHaveLength(0);
        expect((await patch(cast.manager, id, a.id, {})).status).toBe(400);
        expect((await patch(cast.manager, id, a.id, { kind: "weird" })).status).toBe(400);
    });

    it("the manager deletes any photo, a master only their own; the bytes go too", async () => {
        const id = await newJob(cast.master);
        const byManager = (await upload(cast.manager, id, photo)).body;
        const byMaster = (await upload(cast.master, id, { ...photo, bytes: jpeg(900) })).body;
        expect(await files()).toBe(2);
        expect((await del(cast.master, id, byManager.id)).status).toBe(403);
        expect((await del(cast.client, id, byMaster.id)).status).toBe(403);
        expect((await del(cast.master, id, byMaster.id)).status).toBe(200);
        expect(await files()).toBe(1);
        expect((await del(cast.manager, id, byManager.id)).status).toBe(200);
        expect(await files()).toBe(0);
        expect(await JobAttachment.countDocuments()).toBe(0);
        expect((await download(cast.manager, id, byMaster.id)).status).toBe(404);
        expect(await AuditLog.countDocuments({ action: "repair.attachment_deleted" })).toBe(2);
    });

    it("deleting frees a slot under the per-job cap", async () => {
        const id = await newJob();
        const ids: string[] = [];
        for (let i = 0; i < ATTACHMENT_LIMITS.maxPerJob; i++) ids.push((await upload(cast.manager, id, { bytes: jpeg(100 + i), name: `p${i}.jpg`, type: "image/jpeg" })).body.id);
        expect((await upload(cast.manager, id, photo)).status).toBe(409);
        await del(cast.manager, id, ids[0]);
        expect((await upload(cast.manager, id, photo)).status).toBe(201);
    });
});
