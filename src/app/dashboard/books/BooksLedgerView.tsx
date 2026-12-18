"use client";

import { useState } from "react";
import { BarChart3, ClipboardList, ReceiptText, Wallet } from "lucide-react";
import { Empty, Kpi, Skeleton } from "@/components/cabinet/ui";
import { BOOKS_ACCOUNTS, EXPENSE_CATEGORIES, EXPENSE_LABELS, type BooksReport } from "@/lib/books/types";
import { api, formatDateTime } from "@/lib/client-api";
import { useApi } from "@/lib/use-api";
import { formatKop, uahToKop } from "@/shared/money";
import { BooksField, BooksPager } from "./BooksUi";
import BooksView from "./BooksView";

const ledgerTabs = [
    { key: "repairs", label: "Ремонти", icon: ClipboardList },
    { key: "accounts", label: "Рахунки", icon: Wallet },
    { key: "expenses", label: "Витрати", icon: ReceiptText },
    { key: "analytics", label: "Аналітика", icon: BarChart3 },
] as const;

const accountCodes = { cash: "GR", bank: "BO", withdrawal: "VK" } as const;

function ExpenseForm({ account, onAccount, onSaved }: { account: keyof typeof accountCodes; onAccount: (account: keyof typeof accountCodes) => void; onSaved: () => void }) {
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
    return <form className="books-expense-entry" onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const formEl = event.currentTarget;
        const form = new FormData(formEl);
        const value = String(form.get("amount")).trim().replace(/\s/g, "");
        const amountKop = /^\d+(?:[,.]\d{1,2})?$/.test(value) ? uahToKop(value) : null;
        if (amountKop === null || !Number.isSafeInteger(amountKop) || amountKop <= 0) {
            setMessage({ ok: false, text: "Вкажіть суму понад 0 ₴, не більше двох знаків після коми." });
            return;
        }
        setBusy(true); setMessage(null);
        const reference = String(form.get("reference")).trim();
        const result = await api("/api/books/ledger", { method: "POST", body: { account: form.get("account"), category: form.get("category"), amountKop, note: form.get("note"), reference: reference || undefined } });
        setBusy(false);
        if (!result.ok) {
            setMessage({ ok: false, text: result.data.message ?? "Не вдалося записати витрату." });
            return;
        }
        formEl.reset();
        setMessage({ ok: true, text: "Витрату записано сьогодні." });
        onSaved();
    }}>
        <div className="books-expense-fields">
            <BooksField label="Рахунок"><select className="in" name="account" required value={account} onChange={(event) => onAccount(event.target.value as keyof typeof accountCodes)}>{BOOKS_ACCOUNTS.map((account) => <option value={account} key={account}>{accountCodes[account]}</option>)}</select></BooksField>
            <BooksField label="Категорія"><select className="in" name="category" required>{EXPENSE_CATEGORIES.map((category) => <option value={category} key={category}>{EXPENSE_LABELS[category]}</option>)}</select></BooksField>
            <BooksField label="Сума, ₴"><input className="in" name="amount" inputMode="decimal" maxLength={24} required /></BooksField>
            <div className="books-expense-note"><BooksField label="Призначення"><input className="in" name="note" placeholder="Наприклад, оплата рахунка за запчастини" maxLength={500} required /></BooksField></div>
            <BooksField label="Документ (необов’язково)"><input className="in" name="reference" maxLength={120} /></BooksField>
            <button className="btn s" disabled={busy} type="submit">Додати витрату</button>
        </div>
        {message && <p className={message.ok ? "books-success" : "books-error"} role={message.ok ? "status" : "alert"}>{message.text}</p>}
    </form>;
}

export default function BooksLedgerView({ initialPeriod }: { initialPeriod: { from: string; to: string } }) {
    const [period, setPeriod] = useState(initialPeriod);
    const [tab, setTab] = useState<(typeof ledgerTabs)[number]["key"]>("accounts");
    const [page, setPage] = useState(1);
    const [account, setAccount] = useState<"" | keyof typeof accountCodes>("");
    const [expenseAccount, setExpenseAccount] = useState<keyof typeof accountCodes>("cash");
    const { result, reload } = useApi<BooksReport>(`/api/books/ledger?${new URLSearchParams({ ...period, page: String(page), ...(tab === "expenses" ? { kind: "expense", account: expenseAccount } : account ? { account } : {}) })}`);
    const data = result?.ok ? result.data : null;
    return <>
        <nav className="books-ledger-tabs" aria-label="Розділи бухгалтерського журналу">
            {ledgerTabs.map(({ key, label, icon: Icon }) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => { setTab(key); setPage(1); }}><Icon size={16} aria-hidden="true" />{label}</button>)}
        </nav>
        {tab === "repairs" ? <BooksView /> : <>
        <div className="row wrapf books-ledger-tools">
            <form className="row wrapf books-date-form" onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                setPage(1);
                setPeriod({ from: String(form.get("from")), to: String(form.get("to")) });
            }}>
                <fieldset className="books-date-range">
                    <legend>Період обліку</legend>
                    <div className="books-date-range-fields">
                        <input aria-label="Початок періоду" className="in s" name="from" type="date" defaultValue={period.from} required />
                        <span className="mute" aria-hidden="true">–</span>
                        <input aria-label="Кінець періоду включно" className="in s" name="to" type="date" defaultValue={period.to} required />
                    </div>
                </fieldset>
                <button className="btn o s" type="submit">Застосувати</button>
            </form>
        </div>
        {!result && <Skeleton h={82} count={4} />}
        {result && !result.ok && <div className="card p col books-block"><p className="books-error" role="alert">{result.data.message ?? "Не вдалося завантажити звіт."}</p><button className="btn g s" type="button" onClick={reload}>Спробувати ще раз</button></div>}
        {data && <>
            <div className="kpis books-finance-kpis" aria-label="Фінансові підсумки">
                <Kpi label="Підтверджена виручка" value={formatKop(data.revenueKop)} hint={`${data.paid} оплат за період`} />
                <Kpi label="Зафіксовані витрати" value={formatKop(data.expenseKop)} hint="Оплачені з каси й банку" />
                <Kpi label="Середній чек" value={data.averageCheckKop === null ? "—" : formatKop(data.averageCheckKop)} hint="За підтвердженими оплатами" />
                <Kpi label="Перекази на звірці" value={formatKop(data.pendingBankKop)} hint="Зараз · поза виручкою та залишком" />
            </div>
            {tab === "accounts" &&
                <section className="card p col books-block" aria-label="Залишки за рахунками">
                    <h2>Каса й банк</h2>
                    <p className="mute">Залишки на кінець періоду за записами в системі: надходження мінус витрати з початку обліку.</p>
                    <div className="books-account-grid">{BOOKS_ACCOUNTS.map((key) => {
                        const totals = data.accounts[key];
                        return <section key={key} className="books-account" aria-label={accountCodes[key]}>
                            <h3>{accountCodes[key]} <small className="mute">{key === "cash" ? "Готівка" : key === "bank" ? "Банк" : "Виємка"}</small></h3>
                            <span className="mute">Залишок</span>
                            <strong className="num">{formatKop(totals.balanceKop)}</strong>
                            <dl className="books-totals">
                                <div><dt>Надійшло</dt><dd className="num">{formatKop(totals.revenueKop)}</dd></div>
                                <div><dt>Витрачено</dt><dd className="num">{formatKop(totals.expenseKop)}</dd></div>
                                {key === "cash" && <div><dt>Передано у VK</dt><dd className="num">{formatKop(totals.collectedOutKop)}</dd></div>}
                                {key === "withdrawal" && <div><dt>Отримано з GR</dt><dd className="num">{formatKop(totals.collectedInKop)}</dd></div>}
                            </dl>
                        </section>;
                    })}</div>
                    <p className="mute">Рух за період: <strong className="num">{formatKop(data.revenueKop - data.expenseKop)}</strong>. Це різниця надходжень і зафіксованих витрат, не чистий прибуток.</p>
                </section>
            }
            {tab === "expenses" && <section className="card p col books-block" aria-label="Категорії витрат">
                    <h2>Куди пішли кошти</h2>
                    <dl className="books-totals">{EXPENSE_CATEGORIES.map((category) => <div key={category}><dt>{EXPENSE_LABELS[category]}</dt><dd className="num">{formatKop(data.categories[category])}</dd></div>)}</dl>
                </section>}
            {tab === "analytics" && <section className="card p col books-block" aria-label="Підсумки ремонтів">
                <h2>Ремонти</h2>
                <dl className="books-work-totals">
                    <div><dt>Прийнято за період</dt><dd>{data.received}</dd></div>
                    <div><dt>Зараз у майстрів</dt><dd>{data.inWork}</dd></div>
                    <div><dt>Готово за період</dt><dd>{data.completed}</dd></div>
                    <div><dt>Сума готових ремонтів</dt><dd className="num">{formatKop(data.completedKop)}</dd></div>
                    <div><dt>Видано за період</dt><dd>{data.issued}</dd></div>
                </dl>
            </section>}
        </>}
            {(tab === "accounts" || tab === "expenses") && <section className="card p0 books-ledger" aria-label={tab === "expenses" ? "Журнал витрат" : "Журнал операцій"}>
                {tab === "expenses" ? <ExpenseForm account={expenseAccount} onAccount={(next) => { setExpenseAccount(next); setPage(1); }} onSaved={() => { setPage(1); reload(); }} /> : <div className="tabs books-tabs books-pad" role="group" aria-label="Рахунок журналу">
                    {(["", ...BOOKS_ACCOUNTS] as const).map((key) => <button key={key} type="button" className={`tab${account === key ? " on" : ""}`} aria-pressed={account === key} onClick={() => { setAccount(key); setPage(1); }}>{key ? accountCodes[key] : "Усі операції"}</button>)}
                </div>}
                {data && <><header><h2>{tab === "expenses" ? "Журнал витрат" : "Журнал операцій"}</h2><span className="mute">{data.total} за період · час Києва</span></header>
                {data.entries.length === 0 ? <Empty icon={<ReceiptText size={24} />} title="Операцій за цей період немає">У журналі з’являються підтверджені оплати та записані витрати.</Empty> : <div className="tscroll"><table className="tbl">
                    <thead><tr><th scope="col">Коли</th><th scope="col">Операція</th><th scope="col">Рахунок</th><th scope="col">Записав(ла)</th><th scope="col">Сума</th></tr></thead>
                    <tbody>{data.entries.map((entry) => <tr key={entry.id}>
                        <td className="nw">{formatDateTime(entry.at)}</td><td><strong>{entry.kind === "payment" ? `Оплата · ${entry.jobNumber}` : entry.kind === "collection_in" ? "Інкасація · з GR" : entry.kind === "collection_out" ? "Інкасація · до VK" : entry.category ? EXPENSE_LABELS[entry.category] : "Витрата"}</strong>{(entry.note || entry.reference) && <small className="mute books-entry-note">{[entry.note, entry.reference].filter(Boolean).join(" · ")}</small>}</td><td>{accountCodes[entry.account]}</td><td>{entry.by}</td><td className={`num nw${entry.kind === "expense" || entry.kind === "collection_out" ? " books-error" : ""}`}>{formatKop(entry.kind === "expense" || entry.kind === "collection_out" ? -entry.amountKop : entry.amountKop)}</td>
                    </tr>)}</tbody>
                </table></div>}
                <BooksPager page={page} total={data.total} limit={data.limit} onPage={setPage} />
                </>}
            </section>}
        </>}
    </>;
}
