"use client";

import { useState } from "react";
import Link from "next/link";
import Shell from "@/components/public/Shell";
import CreationConditionFields from "@/components/CreationConditionFields";
import { api } from "@/lib/client-api";
import { creationPayload } from "@/lib/client-image";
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
            body: await creationPayload({
                firstName: data.get("firstName"), lastName: data.get("lastName"), phoneNumber: data.get("phoneNumber"), description: data.get("description"),
                device: { brand: data.get("brand") ?? "", model: data.get("model") ?? "" },
                urgency: data.get("urgent") ? "urgent" : "normal", faultCategory: data.get("faultCategory") || undefined, website: data.get("website") ?? "",
                intakeNote: data.get("intakeNote") || undefined, missingAccessories: data.getAll("missingAccessories"),
            }, data.get("file")),
        });
        setPending(false);
        if (res.ok) setCreated(res.data);
        else setError(res.data.message ?? "Не вдалося надіслати заявку.");
    }

    if (created) {
        return (
            <Shell>
                <h1 className="card request-confirmation">
                    <Link href={created.trackPath} className="num" aria-label={`${created.number} — відстежити ремонт`} ref={(node) => { node?.focus(); }}>{created.number}</Link>
                </h1>
            </Shell>
        );
    }

    return (
        <Shell title="Заявка на ремонт" subtitle="Опишіть проблему — менеджер зв'яжеться з вами, а ви зможете стежити за ремонтом онлайн." photo="/image/machine.jpg" position="50% 35%">
            <form onSubmit={onSubmit} className="card p col" style={{ gap: 18 }} noValidate>
                <div className="frm">
                    <div className="fld"><label htmlFor="firstName">Ім&apos;я</label><input id="firstName" name="firstName" required autoComplete="given-name" className="in" placeholder="Марія" /></div>
                    <div className="fld"><label htmlFor="lastName">Прізвище</label><input id="lastName" name="lastName" required autoComplete="family-name" className="in" placeholder="Коваль" /></div>
                    <div className="fld f2"><label htmlFor="phoneNumber">Телефон</label><input id="phoneNumber" name="phoneNumber" required type="tel" autoComplete="tel" inputMode="tel" className="in" placeholder="068 907 00 70" /></div>
                    <div className="fld"><label htmlFor="brand">Марка кавомашини</label><input id="brand" name="brand" className="in" list="req-brands" placeholder="Saeco, DeLonghi…" /><datalist id="req-brands">{KNOWN_BRANDS.map((b) => <option key={b} value={b} />)}</datalist></div>
                    <div className="fld"><label htmlFor="model">Модель</label><input id="model" name="model" className="in" placeholder="Xelsis, Magnifica…" /></div>
                    <div className="fld f2"><label htmlFor="faultCategory">Що саме не так</label><select id="faultCategory" name="faultCategory" className="in" defaultValue=""><option value="">Оберіть найближче</option>{FAULT_CATEGORIES.map((c) => <option key={c} value={c}>{FAULT_LABELS[c]}</option>)}</select></div>
                    <div className="fld f2"><label htmlFor="description">Опишіть проблему</label><textarea id="description" name="description" required rows={4} className="in" placeholder="Не заварює каву, шумить, тече знизу…" /></div>
                    <CreationConditionFields photo="optional" />
                </div>
                <label className="chk"><input type="checkbox" name="urgent" /> Терміновий ремонт (протягом робочого дня)</label>
                {/* Honeypot: invisible to people, tempting to bots. */}
                <div style={{ position: "absolute", left: -9999, width: 0, height: 0, overflow: "hidden" }} aria-hidden="true"><label>Не заповнюйте це поле<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
                {error && <p role="alert" style={{ color: "var(--bad)", fontSize: 14 }}>{error}</p>}
                <div><button type="submit" disabled={pending} className="btn">{pending ? "Надсилаємо…" : "Надіслати заявку"}</button></div>
            </form>
        </Shell>
    );
}
