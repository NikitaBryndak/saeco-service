"use client";

import { useState } from "react";
import { api, formatDateTime } from "@/lib/client-api";
import { useApi } from "@/lib/use-api";
import { formatKop, uahToKop } from "@/shared/money";
import { BooksField } from "./BooksUi";

type Pending = { id: string; requestedAt: string; requestedBy: string; amountKop: number };

export default function CashCollections({ request = false, onConfirmed }: { request?: boolean; onConfirmed?: () => void }) {
    const path = "/api/books/collections";
    const { result, reload } = useApi<{ items: Pending[] }>(path);
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<{ ok: boolean; text: string }>();

    async function save(body: { id: string } | { amountKop: number }) {
        if (busy) return;
        setBusy(true);
        setMessage(undefined);
        const response = await api(path, { method: request ? "POST" : "PATCH", body });
        setBusy(false);
        if (!response.ok) { setMessage({ ok: false, text: response.data.message ?? "Не вдалося зберегти операцію." }); reload(); return; }
        setOpen(false);
        setMessage({ ok: true, text: request ? "Запит надіслано. Готівку ще не переміщено." : "Передачу підтверджено. Готівку переміщено з GR до VK." });
        reload();
        if (!request) onConfirmed?.();
    }

    return <section className="card p col books-block" aria-label="Інкасація">
        <header className="row wrapf books-ledger-tools"><div><h2>Інкасація{request && " · GR → VK"}</h2><p className="mute">{request ? "Кошти переміщуються після підтвердження передачі касиром." : "Підтверджуйте лише після фактичної передачі готівки."}</p></div>
            {request && <button className="btn o s" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Запросити інкасацію</button>}
        </header>
        {open && <form className="row wrapf books-date-form" onSubmit={(event) => {
            event.preventDefault();
            const value = String(new FormData(event.currentTarget).get("amount")).trim();
            const amountKop = /^\d+(?:[,.]\d{1,2})?$/.test(value) ? uahToKop(value) : null;
            if (amountKop === null || !Number.isSafeInteger(amountKop) || amountKop <= 0) { setMessage({ ok: false, text: "Вкажіть суму більшу за нуль." }); return; }
            void save({ amountKop });
        }}><BooksField label="Сума, ₴"><input className="in s" name="amount" inputMode="decimal" maxLength={24} required /></BooksField><button className="btn s" disabled={busy}>Надіслати запит</button></form>}
        {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "books-success" : "books-error"}>{message.text}</p>}
        {!result ? <p className="mute" role="status">Завантаження…</p> : !result.ok ? <p role="alert" className="books-error">{result.data.message ?? "Не вдалося завантажити запити."}</p> : result.data.items.length === 0 ? <p className="mute">Немає запитів, що очікують передачі.</p> : <ul className="books-rows cash-collection-list">
            {result.data.items.map((row) => <li key={row.id} className="row wrapf"><div><strong className="num">{formatKop(row.amountKop)}</strong><small className="mute">{row.requestedBy} · {formatDateTime(row.requestedAt)}</small></div>
                {request ? <span className="mute">Очікує передачі</span> : <button className="btn s" type="button" disabled={busy} onClick={() => void save({ id: row.id })}>Підтвердити передачу</button>}</li>)}
        </ul>}
    </section>;
}
