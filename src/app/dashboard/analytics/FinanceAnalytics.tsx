"use client";

import { useState } from "react";
import { Banknote, Landmark, Wallet } from "lucide-react";
import { Kpi, Skeleton } from "@/components/cabinet/ui";
import { reportDays } from "@/lib/books/dates";
import { EXPENSE_CATEGORIES, EXPENSE_LABELS, type BooksReport } from "@/lib/books/types";
import { useApi } from "@/lib/use-api";
import { formatKop } from "@/shared/money";

import CashCollections from "../books/CashCollections";

const accounts = [{ key: "cash", code: "GR", label: "Готівка", icon: Banknote }, { key: "bank", code: "BO", label: "Банк", icon: Landmark }, { key: "withdrawal", code: "VK", label: "Виємка", icon: Wallet }] as const;

const presets = [[1, "1 д"], [7, "7 д"], [30, "30 д"], [90, "90 д"], [365, "1 рік"]] as const;

export default function FinanceAnalytics({ initialPeriod }: { initialPeriod: { from: string; to: string } }) {
    const [period, setPeriod] = useState(initialPeriod);
    const [draft, setDraft] = useState(initialPeriod);
    const [preset, setPreset] = useState<number>();
    const [customOpen, setCustomOpen] = useState(false);
    const { result, reload } = useApi<BooksReport>(`/api/books/analytics?${new URLSearchParams(period)}`);
    const data = result?.ok ? result.data : null;
    return <div className="books finance-analytics">
        <header className="finance-analytics-header">
            <h1>Фінансова аналітика</h1>
            <div className="finance-period">
                <div className="finance-period-presets" role="group" aria-label="Швидкий вибір періоду">
                    {presets.map(([days, label]) => <button key={days} className="tab" type="button" aria-pressed={preset === days} onClick={() => {
                        const { to } = reportDays(new Date());
                        const start = new Date(`${to}T12:00Z`);
                        start.setUTCDate(start.getUTCDate() - days + 1);
                        const next = { from: start.toISOString().slice(0, 10), to };
                        setDraft(next);
                        setPeriod(next);
                        setPreset(days);
                        setCustomOpen(false);
                    }}>{label}</button>)}
                    <button className="tab" type="button" aria-expanded={customOpen} onClick={() => { setDraft(period); setCustomOpen(!customOpen); }}>Власні дати</button>
                </div>
                <p className="mute">{period.from.split("-").reverse().join(".")} – {period.to.split("-").reverse().join(".")}</p>
            </div>
        </header>
        {customOpen && <form className="row wrapf books-date-form finance-custom-period" onSubmit={(event) => {
                event.preventDefault();
                setPeriod(draft);
                setPreset(undefined);
                setCustomOpen(false);
            }}>
                <fieldset className="books-date-range"><legend>Період обліку</legend><div className="books-date-range-fields">
                    <input className="in s" type="date" name="from" aria-label="Початок періоду" value={draft.from} max={draft.to || undefined} onChange={(event) => setDraft({ ...draft, from: event.target.value })} required />
                    <span className="mute" aria-hidden="true">–</span>
                    <input className="in s" type="date" name="to" aria-label="Кінець періоду" value={draft.to} min={draft.from || undefined} onChange={(event) => setDraft({ ...draft, to: event.target.value })} required />
                </div></fieldset>
                <button className="btn o s" type="submit">Застосувати</button>
        </form>}
        {!result && <Skeleton h={120} count={3} />}
        {result && !result.ok && <div><p role="alert" className="books-error">{result.data.message ?? "Не вдалося завантажити аналітику."}</p><button className="btn g s" onClick={reload}>Спробувати ще раз</button></div>}
        {data && <>
            <section className="finance-ledger" aria-labelledby="finance-ledger-title">
                <header><h2 id="finance-ledger-title">Залишки за рахунками</h2><span className="mute">На кінець періоду</span></header>
                <div className="finance-account-grid">
                {accounts.map(({ key, code, label, icon: Icon }) => {
                    const account = data.accounts[key];
                    return <article className="finance-account" key={key} data-account={key}>
                        <header><span className="finance-account-icon"><Icon size={20} aria-hidden="true" /></span><h3>{code} <small>{label}</small></h3></header>
                        <strong className="num finance-account-balance">{formatKop(account.balanceKop)}</strong>
                        {key === "withdrawal" ? <dl><div><dt>Отримано з GR</dt><dd className="num">{formatKop(account.collectedInKop)}</dd></div><div><dt>Витрати за період</dt><dd className="num">{formatKop(account.expenseKop)}</dd></div></dl> :
                            <dl><div><dt>Надходження за період</dt><dd className="num">{formatKop(account.revenueKop)}</dd></div><div><dt>Витрати за період</dt><dd className="num">{formatKop(account.expenseKop)}</dd></div>
                                {key === "cash" && <div><dt>Передано у VK</dt><dd className="num">{formatKop(account.collectedOutKop)}</dd></div>}
                            </dl>}
                    </article>;
                })}
                </div>
            </section>
            <section className="finance-kpis" aria-label="Підсумки за період">
                <Kpi label="Виручка" value={formatKop(data.revenueKop)} hint={`${data.paid} оплат`} />
                <Kpi label="Витрати" value={formatKop(data.expenseKop)} hint="GR, BO і VK" />
                <Kpi label="Середній чек" value={data.averageCheckKop === null ? "—" : formatKop(data.averageCheckKop)} hint="За підтвердженими оплатами" />
                <Kpi label="Перекази на звірці" value={formatKop(data.pendingBankKop)} hint="Ще не зараховані до BO" />
            </section>
            <div className="finance-detail-grid">
                <section className="card p col books-block"><h2>Витрати за категоріями</h2><dl className="books-totals">{EXPENSE_CATEGORIES.map((key) => <div key={key}><dt>{EXPENSE_LABELS[key]}</dt><dd className="num">{formatKop(data.categories[key])}</dd></div>)}</dl></section>
                <section className="card p col books-block"><h2>Робота сервісу</h2><dl className="books-totals"><div><dt>Прийнято за період</dt><dd>{data.received}</dd></div><div><dt>Зараз у майстрів</dt><dd>{data.inWork}</dd></div><div><dt>Готово за період</dt><dd>{data.completed}</dd></div><div><dt>Сума готових ремонтів</dt><dd className="num">{formatKop(data.completedKop)}</dd></div></dl></section>
            </div>
            <CashCollections request />
        </>}
    </div>;
}
