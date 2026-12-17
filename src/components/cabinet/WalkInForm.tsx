"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { api } from "@/lib/client-api";
import { ACCESSORIES, ACCESSORY_LABELS, FAULT_CATEGORIES, FAULT_LABELS, KNOWN_BRANDS, URGENCIES, URGENCY_LABELS } from "@/config/repair";
import { useToast } from "@/components/cabinet/Toasts";

/** Manager registers a customer who came in or phoned. The job starts as "received" with the intake data filled in. */
export default function WalkInForm({ onCreated, onClose }: { onCreated: (id: string) => void; onClose: () => void }) {
    const toast = useToast();
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [acc, setAcc] = useState<string[]>([]);

    async function submit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setPending(true);
        setError(null);
        const res = await api<{ id: string; number: string; activation: { requested: boolean; sent: boolean; error?: string } }>("/api/jobs", {
            method: "POST",
            body: {
                name: f.get("name"), phoneNumber: f.get("phoneNumber"), description: f.get("description"),
                device: { brand: f.get("brand"), model: f.get("model"), serial: f.get("serial") },
                urgency: f.get("urgency") || undefined, source: f.get("source") || undefined, faultCategory: f.get("faultCategory") || undefined,
                accessories: acc.length ? acc : undefined, sendActivationLink: f.get("sendActivationLink") === "on",
            },
        });
        setPending(false);
        if (!res.ok) return setError(res.data.message ?? "Не вдалося створити заявку.");
        toast.ok(`Заявку ${res.data.number} прийнято`);
        if (res.data.activation.requested && !res.data.activation.sent) toast.bad(res.data.activation.error ?? "SMS для кабінету не надіслано.");
        onCreated(res.data.id);
    }

    return (
        <>
            <div className="overlay" onClick={onClose} aria-hidden="true" />
            <aside className="drawer" role="dialog" aria-modal="true" aria-label="Нова заявка">
                <header><h2 style={{ fontSize: 22 }}>Нова заявка</h2><button type="button" className="ib sp" aria-label="Закрити" onClick={onClose}><X size={18} aria-hidden="true" /></button></header>
                <form onSubmit={submit} className="body" style={{ gap: 16 }}>
                    <div className="frm">
                        <div className="fld"><label htmlFor="w-name">Ім&apos;я клієнта</label><input id="w-name" name="name" required className="in" autoComplete="off" /></div>
                        <div className="fld"><label htmlFor="w-phone">Телефон</label><input id="w-phone" name="phoneNumber" type="tel" required className="in" placeholder="068 907 00 70" /></div>
                        <div className="fld"><label htmlFor="w-brand">Марка</label><input id="w-brand" name="brand" required className="in" list="w-brands" /><datalist id="w-brands">{KNOWN_BRANDS.map((b) => <option key={b} value={b} />)}</datalist></div>
                        <div className="fld"><label htmlFor="w-model">Модель</label><input id="w-model" name="model" className="in" /></div>
                        <div className="fld"><label htmlFor="w-serial">Серійний номер</label><input id="w-serial" name="serial" className="in" /><span className="hint">За ним ми знайдемо історію апарата</span></div>
                        <div className="fld"><label htmlFor="w-fault">Несправність</label><select id="w-fault" name="faultCategory" className="in" defaultValue=""><option value="">Не вказано</option>{FAULT_CATEGORIES.map((c) => <option key={c} value={c}>{FAULT_LABELS[c]}</option>)}</select></div>
                        <div className="fld f2"><label htmlFor="w-desc">Що сталося</label><textarea id="w-desc" name="description" required rows={3} className="in" /></div>
                        <div className="fld f2">
                            <label>Залишено з апаратом</label>
                            <div className="row wrapf" style={{ gap: "8px 18px" }}>{ACCESSORIES.map((a) => <label key={a} className="chk"><input type="checkbox" checked={acc.includes(a)} onChange={(e) => setAcc((p) => (e.target.checked ? [...p, a] : p.filter((x) => x !== a)))} /> {ACCESSORY_LABELS[a]}</label>)}</div>
                        </div>
                        <div className="fld"><label htmlFor="w-urgency">Терміновість</label><select id="w-urgency" name="urgency" className="in" defaultValue="normal">{URGENCIES.map((u) => <option key={u} value={u}>{URGENCY_LABELS[u]}</option>)}</select></div>
                        <div className="fld"><label htmlFor="w-source">Звернення</label><select id="w-source" name="source" className="in" defaultValue="walk_in"><option value="walk_in">Прийшов особисто</option><option value="phone">Дзвінок</option></select></div>
                        <label className="chk f2"><input type="checkbox" name="sendActivationLink" /> Надіслати клієнту SMS для входу в кабінет</label>
                    </div>
                    {error && <p role="alert" style={{ color: "var(--bad)", fontSize: 14 }}>{error}</p>}
                    <div className="row"><button type="submit" className="btn" disabled={pending}>{pending ? "Створюємо…" : "Прийняти апарат"}</button><button type="button" className="btn g" onClick={onClose}>Скасувати</button></div>
                </form>
            </aside>
        </>
    );
}
