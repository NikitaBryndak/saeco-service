"use client";

import { useRef, useState } from "react";
import { Camera, Eye, EyeOff, Trash2 } from "lucide-react";
import { useApi } from "@/lib/use-api";
import { api } from "@/lib/client-api";
import { downscaleImage } from "@/lib/client-image";
import { ATTACHMENT_KINDS, ATTACHMENT_KIND_LABELS, type AttachmentKind } from "@/config/repair";
import { Empty, Skeleton } from "@/components/cabinet/ui";
import { useToast } from "@/components/cabinet/Toasts";
import type { Photo } from "@/components/cabinet/types";

/** Photos of the machine: condition at intake, findings, repair. The browser shrinks every image before upload. */
export default function PhotosTab({ jobId, isFront }: { jobId: string; isFront: boolean }) {
    const toast = useToast();
    const { result, reload } = useApi<{ items: Photo[]; canUpload: boolean; limit: number; warrantyProtected?: boolean }>(`/api/jobs/${jobId}/attachments`);
    const [kind, setKind] = useState<AttachmentKind>("intake");
    const [visible, setVisible] = useState(false);
    const [busy, setBusy] = useState(false);
    const [over, setOver] = useState(false);
    const [failed, setFailed] = useState<File[]>([]);
    const input = useRef<HTMLInputElement>(null);
    const camera = useRef<HTMLInputElement>(null);

    if (!result) return <Skeleton h={120} />;
    if (!result.ok) return <p role="alert" style={{ color: "var(--bad)" }}>{result.data.message ?? "Не вдалося завантажити фото."}</p>;
    const { items, canUpload, limit, warrantyProtected } = result.data;

    async function send(files: FileList | File[]) {
        if (busy) return;
        const list = Array.from(files).filter((f) => f.type.startsWith("image/")).slice(0, limit - items.length);
        if (list.length === 0) return toast.bad("Оберіть зображення (JPEG, PNG або WebP) або звільніть місце.");
        setBusy(true);
        let okCount = 0;
        const retry: File[] = [];
        for (const file of list) {
            try {
                const blob = await downscaleImage(file);
                const form = new FormData();
                form.set("file", blob, file.name.replace(/\.[^.]+$/, "") + ".jpg");
                form.set("kind", kind);
                form.set("clientVisible", String(isFront && visible));
                const res = await fetch(`/api/jobs/${jobId}/attachments`, { method: "POST", body: form });
                if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message ?? "Не вдалося завантажити фото.");
                okCount++;
            } catch (error) {
                retry.push(file);
                toast.bad(error instanceof Error ? error.message : "Не вдалося завантажити фото.");
            }
        }
        setFailed(retry);
        setBusy(false);
        if (okCount) toast.ok(okCount === 1 ? "Фото додано" : `Додано фото: ${okCount}`);
        reload();
    }

    async function toggle(p: Photo) {
        const res = await api(`/api/jobs/${jobId}/attachments/${p.id}`, { method: "PATCH", body: { clientVisible: !p.clientVisible } });
        if (res.ok) { toast.ok(p.clientVisible ? "Приховано від клієнта" : "Тепер видно клієнту"); reload(); } else toast.bad(res.data.message ?? "Не вдалося зберегти.");
    }
    async function remove(p: Photo) {
        if (!window.confirm("Видалити це фото?")) return;
        const res = await api(`/api/jobs/${jobId}/attachments/${p.id}`, { method: "DELETE" });
        if (res.ok) { toast.ok("Фото видалено"); reload(); } else toast.bad(res.data.message ?? "Не вдалося видалити.");
    }

    return (
        <div className="col" style={{ gap: 16 }}>
            {canUpload && (
                <div className={`drop${over ? " over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); send(e.dataTransfer.files); }}>
                    <div className="row wrapf" style={{ justifyContent: "center", gap: 12 }}>
                        <select aria-label="Тип фото" className="in s" style={{ width: "auto" }} value={kind} onChange={(e) => setKind(e.target.value as AttachmentKind)}>
                            {ATTACHMENT_KINDS.map((k) => <option key={k} value={k}>{ATTACHMENT_KIND_LABELS[k]}</option>)}
                        </select>
                        {isFront && <label className="chk"><input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} /> Показати клієнту</label>}
                        <button type="button" className="btn s" disabled={busy || items.length >= limit} onClick={() => camera.current?.click()}><Camera size={16} aria-hidden="true" /> {busy ? "Завантажуємо…" : "Зняти фото"}</button>
                        <button type="button" className="btn g s" disabled={busy || items.length >= limit} onClick={() => input.current?.click()}>Обрати файл</button>
                        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { if (e.target.files?.length) send(e.target.files); e.target.value = ""; }} />
                        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files?.length) send(e.target.files); e.target.value = ""; }} />
                    </div>
                    <p style={{ marginTop: 10, fontSize: 13 }}>Перетягніть фото сюди або натисніть кнопку. {items.length}/{limit}. Фото автоматично стискаються.</p>
                </div>
            )}
            {failed.length > 0 && <div className="row wrapf">
                <p role="alert">Не всі фото завантажено. Заявку збережено.</p>
                <button type="button" className="btn g s" disabled={busy || items.length >= limit} onClick={() => send(failed)}>Повторити завантаження</button>
            </div>}
            {warrantyProtected && items.length > 0 && <p className="mute">Фото захищено від видалення до завершення гарантійного періоду.</p>}
            {items.length === 0 ? (
                <Empty icon={<Camera size={24} aria-hidden="true" />} title="Фото ще немає">{canUpload ? "Зафіксуйте стан апарата при прийманні — це захищає і вас, і клієнта." : "Майстер або менеджер додасть фото, коли вони з'являться."}</Empty>
            ) : (
                <div className="photos">
                    {items.map((p) => (
                        <figure key={p.id} className="photo" style={{ margin: 0 }}>
                            <a href={`/api/jobs/${jobId}/attachments/${p.id}`} target="_blank" rel="noopener noreferrer" aria-label={`Відкрити фото: ${ATTACHMENT_KIND_LABELS[p.kind as AttachmentKind] ?? p.kind}`}>
                                {/* eslint-disable-next-line @next/next/no-img-element -- authenticated, same-origin, already downscaled */}
                                <img src={`/api/jobs/${jobId}/attachments/${p.id}`} alt={p.caption || ATTACHMENT_KIND_LABELS[p.kind as AttachmentKind] || "Фото"} loading="lazy" />
                            </a>
                            <figcaption className="cap">{ATTACHMENT_KIND_LABELS[p.kind as AttachmentKind] ?? p.kind}{p.caption ? ` · ${p.caption}` : ""}{isFront && p.clientVisible ? " · видно клієнту" : ""}</figcaption>
                            {(isFront || p.mine) && (
                                <div className="acts">
                                    {isFront && <button type="button" className="btn g sq xs" style={{ width: 28 }} aria-label={p.clientVisible ? "Приховати від клієнта" : "Показати клієнту"} onClick={() => toggle(p)}>{p.clientVisible ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}</button>}
                                    {!warrantyProtected && <button type="button" className="btn d sq xs" style={{ width: 28 }} aria-label="Видалити фото" onClick={() => remove(p)}><Trash2 size={14} aria-hidden="true" /></button>}
                                </div>
                            )}
                        </figure>
                    ))}
                </div>
            )}
        </div>
    );
}
