"use client";

import { useState } from "react";
import { api } from "@/lib/client-api";
import { EXPENSE_CATEGORIES, EXPENSE_LABELS } from "@/lib/books/types";
import { useApi } from "@/lib/use-api";
import { formatKop, uahToKop } from "@/shared/money";
import { BooksField } from "../books/BooksUi";
import CashCollections from "../books/CashCollections";
import "../books/books.css";

export default function CashPage() {
    const { result, reload } = useApi<{ cashBalanceKop: number }>("/api/books/cash");
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<{ ok: boolean; text: string }>();
    return <div className="books col">
        <header className="row wrapf books-ledger-tools books-board-heading"><h1>Касові операції</h1>
            {result?.ok && <div className="books-cash-total" aria-live="polite"><span>Каса</span><strong className="num">{formatKop(result.data.cashBalanceKop)}</strong></div>}
        </header>
        {result && !result.ok && <p role="alert" className="books-error">{result.data.message ?? "Не вдалося завантажити касу."}</p>}
        {result?.ok && <CashCollections onConfirmed={reload} />}
        {result?.ok && <section className="card p col books-block" aria-label="Витрата з каси">
            <h2>Витрата з каси</h2>
            <form className="col books-form" onSubmit={async (event) => {
                event.preventDefault();
                if (busy) return;
                const form = event.currentTarget;
                const fields = new FormData(form);
                const value = String(fields.get("amount")).trim();
                const amountKop = /^\d+(?:[,.]\d{1,2})?$/.test(value) ? uahToKop(value) : null;
                if (amountKop === null || !Number.isSafeInteger(amountKop) || amountKop <= 0) {
                    setMessage({ ok: false, text: "Вкажіть суму витрати більшу за нуль." });
                    return;
                }
                setBusy(true);
                setMessage(undefined);
                const response = await api("/api/books/cash", { method: "POST", body: { category: fields.get("category"), amountKop } });
                setBusy(false);
                if (!response.ok) { setMessage({ ok: false, text: response.data.message ?? "Не вдалося записати витрату." }); return; }
                form.reset();
                setMessage({ ok: true, text: "Витрату записано в GR." });
                reload();
            }}>
                <div className="frm">
                    <BooksField label="Призначення"><select className="in" name="category" required defaultValue=""><option value="" disabled>Виберіть призначення</option>{EXPENSE_CATEGORIES.map((category) => <option key={category} value={category}>{EXPENSE_LABELS[category]}</option>)}</select></BooksField>
                    <BooksField label="Сума, ₴"><input className="in" name="amount" inputMode="decimal" maxLength={24} required /></BooksField>
                </div>
                <button type="submit" className="btn s" disabled={busy}>Списати з каси</button>
            </form>
        </section>}
        {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "books-success" : "books-error"}>{message.text}</p>}
    </div>;
}
