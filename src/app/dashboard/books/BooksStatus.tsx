"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { StatusChip } from "@/components/cabinet/ui";
import { formatDateTime } from "@/lib/client-api";
import { useApi } from "@/lib/use-api";
import type { RepairStatus } from "@/config/repair";

type Results = { truncated: boolean; items: { number: string; device: { brand: string; model: string }; status: RepairStatus; cancelled: boolean; updatedAt: string }[] };

export default function BooksStatus() {
    const [phone, setPhone] = useState("");
    const [query, setQuery] = useState("");
    const { result, reload } = useApi<Results>(query ? `/api/books/status?${new URLSearchParams({ phone: query })}` : null);
    return <section className="card p col" style={{ gap: 16 }} aria-label="Пошук статусу ремонту">
        <form className="row wrapf books-search" onSubmit={(event) => { event.preventDefault(); if (query === phone.trim()) reload(); else setQuery(phone.trim()); }}>
            <input type="tel" className="in" value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="off" required maxLength={32} placeholder="+380 або 0…" aria-label="Телефон клієнта" />
            <button type="submit" className="btn"><Search size={16} aria-hidden="true" /> Знайти ремонти</button>
        </form>
        {!query ? <p className="mute">Введіть повний номер. Пошук охоплює всі етапи, включно з архівом.</p> : !result ? <p role="status">Шукаємо…</p> : !result.ok ? <p role="alert">{result.data.message ?? "Не вдалося виконати пошук."}</p> : result.data.items.length === 0 ? <p role="status">За цим номером заявок немає.</p> : <>
            <ul className="books-rows books-card-grid">{result.data.items.map((row) => <li key={row.number}>
                <div className="books-row" style={{ gridTemplateColumns: "minmax(0, 1fr) auto" }}>
                    <span><strong>{row.number}</strong><span>{[row.device.brand, row.device.model].filter(Boolean).join(" ") || "Апарат"}</span></span>
                    <span><StatusChip status={row.status} cancelled={row.cancelled} /><small>{formatDateTime(row.updatedAt)}</small></span>
                </div>
            </li>)}</ul>
            {result.data.truncated && <p className="mute">Показано 25 найновіших заявок.</p>}
        </>}
    </section>;
}
