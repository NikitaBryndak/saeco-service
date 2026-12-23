"use client";

import { useState, type FormEvent } from "react";
import { Pencil, Plus, Users } from "lucide-react";
import { Empty, Kpi } from "@/components/cabinet/ui";
import { Field, focusHeading, formText, ResourceFormEnd, ResourceResponse, useResourceMutation } from "@/components/cabinet/resources/resource-ui";
import styles from "@/components/cabinet/resources/Resources.module.css";
import { ACCOUNT_LABELS, PAYMENT_ACCOUNTS } from "@/lib/books/types";
import { monthLabel, nextMonth, sumKop } from "@/lib/tenants/months";
import type { TenantView } from "@/lib/tenants/types";
import { useApi } from "@/lib/use-api";
import { formatKop, uahToKop } from "@/shared/money";

const ROOT = "/api/tenants";
type Tenant = TenantView & { version: number };

/** "1800+1460+900" → kopiyky per payment; null when any part is not a positive sum. */
function parseAmounts(value: string) {
    const amounts = value.split("+").map((part) => uahToKop(part.trim()));
    return amounts.every((amount): amount is number => amount !== null && amount > 0) ? amounts : null;
}

export default function TenantsView({ bankAllowed }: { bankAllowed: boolean }) {
    const { result, reload } = useApi<{ month: string; items: Tenant[] }>(ROOT);
    const data = result?.ok ? result.data : null;
    const [picked, setMonth] = useState<string>();
    const [editor, setEditor] = useState<"new" | string | null>(null);
    const [paying, setPaying] = useState<string>();

    const current = data?.month ?? "";
    const month = picked ?? current;
    const months = [];
    if (data) {
        const first = data.items.reduce((min, tenant) => tenant.startMonth < min ? tenant.startMonth : min, current);
        for (let at = first; at <= nextMonth(current); at = nextMonth(at)) months.push(at);
    }
    const rows = (data?.items ?? []).map((tenant) => ({ tenant, entry: tenant.months.find((entry) => entry.month === month) }));
    const dueKop = sumKop(rows.map(({ entry }) => entry?.dueKop ?? 0));
    const paidKop = sumKop(rows.map(({ entry }) => entry?.paidKop ?? 0));
    const leftKop = sumKop(rows.map(({ entry }) => Math.max(0, (entry?.dueKop ?? 0) - (entry?.paidKop ?? 0))));
    const edited = data?.items.find((tenant) => tenant.id === editor);

    return <div className={styles.workspace}>
        <header className={`${styles.panelHeading} ${styles.masthead}`}>
            <div><h1>Орендарі</h1><p className="mute">Щомісячні платежі за оренду</p></div>
            <button type="button" className="btn s sp" aria-expanded={editor === "new"} onClick={() => setEditor(editor === "new" ? null : "new")}><Plus size={16} aria-hidden="true" /> Додати орендаря</button>
        </header>
        <ResourceResponse result={result} reload={reload}>
            {(editor === "new" || edited) && <TenantEditor key={editor} tenant={edited} month={current} close={() => setEditor(null)} changed={reload} />}
            <label className="fld" style={{ justifySelf: "start" }}>Місяць<select className="in s" value={month} onChange={(event) => { setMonth(event.target.value); setPaying(undefined); }}>{months.map((value) => <option key={value} value={value}>{monthLabel(value)}</option>)}</select></label>
            <div className="kpis" aria-label={`Підсумки за ${monthLabel(month)}`}>
                <Kpi label="До сплати" value={formatKop(dueKop)} />
                <Kpi label="Сплачено" value={formatKop(paidKop)} />
                <Kpi label="Залишилось" value={formatKop(leftKop)} tone={leftKop && month < current ? "warn" : undefined} />
            </div>
            {!rows.length ? <div className={styles.catalog}><Empty icon={<Users size={24} />} title="Список порожній">Додайте орендаря та його щомісячну суму.</Empty></div> :
                <div className={styles.catalog}><ul className={styles.rows}>{rows.map(({ tenant, entry }) => {
                    const left = Math.max(0, (entry?.dueKop ?? 0) - (entry?.paidKop ?? 0));
                    const ended = !tenant.amountsKop.length;
                    return <li key={tenant.id} className={styles.detail}>
                        <div className="row wrapf" style={{ gap: 12 }}>
                            <div className={styles.identity}><b>{tenant.name}</b><small className="mute">{ended ? "Оренду завершено" : `${tenant.amountsKop.map((amount) => formatKop(amount)).join(" + ")} щомісяця`}</small></div>
                            <span className={styles.numeral}>{entry ? `${formatKop(entry.paidKop)} з ${formatKop(entry.dueKop)}` : "Не нараховується"}</span>
                            {entry && <span className={`chip ${left ? (month < current ? "bad" : "warn") : "ok"}`}>{left ? (month < current ? `Борг ${formatKop(left)}` : `Очікується ${formatKop(left)}`) : "Сплачено"}</span>}
                            {left > 0 && <button type="button" className="btn s" aria-expanded={paying === tenant.id} onClick={() => setPaying(paying === tenant.id ? undefined : tenant.id)}>Прийняти оплату</button>}
                            <button type="button" className="ib" title="Редагувати" aria-label={`Редагувати: ${tenant.name}`} onClick={() => setEditor(tenant.id)}><Pencil size={17} aria-hidden="true" /></button>
                        </div>
                        {paying === tenant.id && left > 0 && <PaymentForm key={`${tenant.id} ${month} ${left}`} tenant={tenant} month={month} leftKop={left} bankAllowed={bankAllowed} close={() => setPaying(undefined)} changed={reload} />}
                    </li>;
                })}</ul></div>}
        </ResourceResponse>
    </div>;
}

function PaymentForm({ tenant, month, leftKop, bankAllowed, close, changed }: { tenant: Tenant; month: string; leftKop: number; bankAllowed: boolean; close: () => void; changed: () => void }) {
    const { write, busy } = useResourceMutation();
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const ok = await write(`${ROOT}/${tenant.id}/payments`, "POST", { month, amountKop: uahToKop(formText(fields, "amount")), account: fields.get("account") ?? "cash" }, "Оплату прийнято.");
        changed();
        if (ok) close();
    }
    return <form className="frm" style={{ marginTop: 12 }} aria-label={`Оплата: ${tenant.name}`} onSubmit={submit}>
        <Field label={`Сума за ${monthLabel(month)}, ₴`} name="amount" type="number" value={leftKop / 100} min={0.01} step="0.01" max={leftKop / 100} />
        {bankAllowed && <label className="fld">Куди надійшло<select className="in" name="account">{PAYMENT_ACCOUNTS.map((account) => <option key={account} value={account}>{ACCOUNT_LABELS[account]}</option>)}</select></label>}
        {!bankAllowed && <p className="mute f2">Приймаєте готівку в касу. Переказ на банк фіксує адміністратор.</p>}
        <ResourceFormEnd label="Записати оплату" busy={busy} onCancel={close} />
    </form>;
}

function TenantEditor({ tenant, month, close, changed }: { tenant?: Tenant; month: string; close: () => void; changed: () => void }) {
    const { write, busy } = useResourceMutation();
    const [error, setError] = useState<string>();
    const [ending, setEnding] = useState(false);

    async function save(method: "POST" | "PATCH" | "DELETE", body: unknown, done: string) {
        const ok = await write(tenant ? `${ROOT}/${tenant.id}` : ROOT, method, body, done);
        changed();
        if (ok) close();
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const text = formText(fields, "amounts").trim();
        // An ended lease has no sum: leaving the field empty only renames.
        const amountsKop = text ? parseAmounts(text) : undefined;
        if (amountsKop === null) return setError("Вкажіть суму в гривнях; кілька платежів — через «+».");
        setError(undefined);
        const name = formText(fields, "name");
        if (!tenant) return void save("POST", { name, amountsKop, startMonth: formText(fields, "startMonth") }, "Орендаря додано.");
        void save("PATCH", { version: tenant.version, name, ...(amountsKop && { amountsKop }) }, "Зміни збережено.");
    }

    const title = tenant ? `Редагувати: ${tenant.name}` : "Новий орендар";
    return <form className="card p frm" aria-label={title} onSubmit={submit}>
        <h3 className="f2" tabIndex={-1} ref={focusHeading}>{title}</h3>
        <Field label="Прізвище або назва" name="name" value={tenant?.name} max={120} />
        <Field label="Щомісяця, ₴ (кілька платежів через «+»)" name="amounts" value={tenant?.amountsKop.map((amount) => amount / 100).join("+")} max={200} required={!tenant} />
        {tenant ? <p className="mute f2">Нова сума діє з {monthLabel(month)}. Попередні місяці не змінюються.</p>
            : <label className="fld">Перший місяць оплати<input className="in" type="month" name="startMonth" defaultValue={month} required /></label>}
        {error && <p role="alert" className={`${styles.alert} f2`}>{error}</p>}
        <ResourceFormEnd label="Зберегти" busy={busy} onCancel={close} />
        {tenant && <div className="row wrapf f2">
            {tenant.amountsKop.length > 0 && <button type="button" className="btn g s" aria-expanded={ending} onClick={() => setEnding(!ending)}>Завершити оренду</button>}
            <button type="button" className="btn g s" disabled={busy} onClick={() => void save("DELETE", undefined, "Орендаря видалено.")}>Видалити зі списку</button>
        </div>}
        {tenant && ending && <div className="row wrapf f2">
            <label className="fld">Останній місяць оплати<input className="in" type="month" id="last-month" defaultValue={month} /></label>
            <button type="button" className="btn s" disabled={busy} onClick={() => {
                const lastMonth = (document.getElementById("last-month") as HTMLInputElement).value;
                if (lastMonth) void save("PATCH", { version: tenant.version, lastMonth }, "Оренду завершено.");
            }}>Підтвердити</button>
        </div>}
    </form>;
}
