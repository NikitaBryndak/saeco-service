"use client";

import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/client-api";
import { FAULT_CATEGORIES, FAULT_LABELS, KNOWN_BRANDS } from "@/config/repair";

interface Created { number: string; trackPath: string; duplicate: boolean }

export default function RequestForm() {
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [created, setCreated] = useState<Created | null>(null);

    async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setPending(true);
        setError(null);
        const res = await api<Created>("/api/public/requests", {
            method: "POST",
            body: {
                name: data.get("name"), phoneNumber: data.get("phoneNumber"), description: data.get("description"),
                device: { brand: data.get("brand") ?? "", model: data.get("model") ?? "" },
                urgency: data.get("urgent") ? "urgent" : "normal", faultCategory: data.get("faultCategory") || undefined, website: data.get("website") ?? "",
            },
        });
        setPending(false);
        if (res.ok) setCreated(res.data);
        else setError(res.data.message ?? "Не вдалося надіслати заявку.");
    }

    if (created) {
        return (
            <div className="card p col" style={{ gap: 12 }} role="status">
                <span className="chip ok" style={{ alignSelf: "flex-start" }}>Заявку отримано</span>
                <h2 style={{ fontSize: 28 }}>{created.number}</h2>
                <p className="soft">Менеджер зв&apos;яжеться з вами найближчим часом. Збережіть посилання — за ним можна стежити за ремонтом та погодити кошторис.</p>
                <div><Link href={created.trackPath} className="btn">Відстежити ремонт</Link></div>
            </div>
        );
    }

    return (
        <form onSubmit={onSubmit} className="card p col" style={{ gap: 18 }} noValidate>
            <div className="frm">
                <div className="fld"><label htmlFor="name">Ім&apos;я</label><input id="name" name="name" required autoComplete="name" className="in" placeholder="Марія" /></div>
                <div className="fld"><label htmlFor="phoneNumber">Телефон</label><input id="phoneNumber" name="phoneNumber" required type="tel" autoComplete="tel" inputMode="tel" className="in" placeholder="068 907 00 70" /></div>
                <div className="fld"><label htmlFor="brand">Марка кавомашини</label><input id="brand" name="brand" className="in" list="req-brands" placeholder="Saeco, DeLonghi…" /><datalist id="req-brands">{KNOWN_BRANDS.map((b) => <option key={b} value={b} />)}</datalist></div>
                <div className="fld"><label htmlFor="model">Модель</label><input id="model" name="model" className="in" placeholder="Xelsis, Magnifica…" /></div>
                <div className="fld f2"><label htmlFor="faultCategory">Що саме не так</label><select id="faultCategory" name="faultCategory" className="in" defaultValue=""><option value="">Оберіть найближче</option>{FAULT_CATEGORIES.map((c) => <option key={c} value={c}>{FAULT_LABELS[c]}</option>)}</select></div>
                <div className="fld f2"><label htmlFor="description">Опишіть проблему</label><textarea id="description" name="description" required rows={4} className="in" placeholder="Не заварює каву, шумить, тече знизу…" /></div>
            </div>
            <label className="chk"><input type="checkbox" name="urgent" /> Терміновий ремонт (протягом робочого дня)</label>
            {/* Honeypot: invisible to people, tempting to bots. */}
            <div style={{ position: "absolute", left: -9999, width: 0, height: 0, overflow: "hidden" }} aria-hidden="true"><label>Не заповнюйте це поле<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
            {error && <p role="alert" style={{ color: "var(--bad)", fontSize: 14 }}>{error}</p>}
            <div><button type="submit" disabled={pending} className="btn">{pending ? "Надсилаємо…" : "Надіслати заявку"}</button></div>
        </form>
    );
}
