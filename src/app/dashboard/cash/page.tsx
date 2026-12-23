"use client";

import { useState } from "react";
import { api, formatDateTime } from "@/lib/client-api";
import { EXPENSE_CATEGORIES, EXPENSE_LABELS, isOutflow, ledgerTitle, type CashBook } from "@/lib/books/types";
import { useApi } from "@/lib/use-api";
import { formatKop, uahToKop } from "@/shared/money";
import { BooksField, BooksPager } from "../books/BooksUi";
import CashCollections from "../books/CashCollections";
import "../books/books.css";

export default function CashPage() {
    const [page, setPage] = useState(1);
    const { result, reload } = useApi<CashBook>(`/api/books/cash?page=${page}`);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<{ ok: boolean; text: string }>();

    async function save(form: HTMLFormElement, url: string, body: (fields: FormData, amountKop: number) => object, done: string) {
        if (busy) return;
        const fields = new FormData(form);
        const value = String(fields.get("amount")).trim();
        const amountKop = /^\d+(?:[,.]\d{1,2})?$/.test(value) ? uahToKop(value) : null;
        if (amountKop === null || !Number.isSafeInteger(amountKop) || amountKop <= 0) {
            setMessage({ ok: false, text: "Вкажіть суму більшу за нуль." });
            return;
        }
        setBusy(true);
        setMessage(undefined);
        const response = await api(url, { method: "POST", body: body(fields, amountKop) });
        setBusy(false);
        if (!response.ok) { setMessage({ ok: false, text: response.data.message ?? "Не вдалося записати операцію." }); return; }
        form.reset();
        setMessage({ ok: true, text: done });
        setPage(1);
        reload();
    }

    return <div className="books col">
        <header className="row wrapf books-ledger-tools books-board-heading"><h1>Касові операції</h1>
            {result?.ok && <div className="books-cash-total" aria-live="polite"><span>Каса</span><strong className="num">{formatKop(result.data.cashBalanceKop)}</strong></div>}
        </header>
        {result && !result.ok && <p role="alert" className="books-error">{result.data.message ?? "Не вдалося завантажити касу."}</p>}
        {result?.ok && <CashCollections onConfirmed={reload} />}
        {result?.ok && <section className="card p col books-block" aria-label="Прийняти готівку">
            <h2>Прийняти готівку</h2>
            <p className="mute">Оплати ремонтів та оренди потрапляють у касу самі. Тут — інші надходження.</p>
            <form className="col books-form" onSubmit={(event) => {
                event.preventDefault();
                void save(event.currentTarget, "/api/books/cash/income", (fields, amountKop) => ({ amountKop, note: fields.get("note") }), "Надходження записано.");
            }}>
                <div className="frm">
                    <BooksField label="За що"><input className="in" name="note" maxLength={500} required /></BooksField>
                    <BooksField label="Сума, ₴"><input className="in" name="amount" inputMode="decimal" maxLength={24} required /></BooksField>
                </div>
                <button type="submit" className="btn s" disabled={busy}>Прийняти в касу</button>
            </form>
        </section>}
        {result?.ok && <section className="card p col books-block" aria-label="Витрата з каси">
            <h2>Витрата з каси</h2>
            <form className="col books-form" onSubmit={(event) => {
                event.preventDefault();
                void save(event.currentTarget, "/api/books/cash", (fields, amountKop) => ({ category: fields.get("category"), amountKop }), "Витрату записано в GR.");
            }}>
                <div className="frm">
                    <BooksField label="Призначення"><select className="in" name="category" required defaultValue=""><option value="" disabled>Виберіть призначення</option>{EXPENSE_CATEGORIES.map((category) => <option key={category} value={category}>{EXPENSE_LABELS[category]}</option>)}</select></BooksField>
                    <BooksField label="Сума, ₴"><input className="in" name="amount" inputMode="decimal" maxLength={24} required /></BooksField>
                </div>
                <button type="submit" className="btn s" disabled={busy}>Списати з каси</button>
            </form>
        </section>}
        {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "books-success" : "books-error"}>{message.text}</p>}
        {result?.ok && <section className="card p0 books-ledger" aria-label="Касова книга">
            <header className="row wrapf books-pad books-ledger-tools"><h2>Касова книга</h2><span className="mute">{result.data.total} операцій · час Києва</span></header>
            {result.data.entries.length === 0 ? <p className="mute books-pad">Готівкових операцій ще немає.</p> : <div className="tscroll" tabIndex={0} role="region" aria-label="Таблиця касових операцій"><table className="tbl">
                <thead><tr><th scope="col">Коли</th><th scope="col">Операція</th><th scope="col">Записав(ла)</th><th scope="col">Сума</th></tr></thead>
                <tbody>{result.data.entries.map((entry) => <tr key={entry.id}>
                    <td className="nw">{formatDateTime(entry.at)}</td>
                    <td><strong>{ledgerTitle(entry)}</strong>{entry.note && <small className="mute books-entry-note">{entry.note}</small>}</td>
                    <td>{entry.by}</td>
                    <td className={`num nw${isOutflow(entry.kind) ? " books-error" : " books-success"}`}>{isOutflow(entry.kind) ? "" : "+"}{formatKop(isOutflow(entry.kind) ? -entry.amountKop : entry.amountKop)}</td>
                </tr>)}</tbody>
            </table></div>}
            <BooksPager page={page} total={result.data.total} limit={result.data.limit} onPage={setPage} />
        </section>}
    </div>;
}
