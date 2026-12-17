"use client";

import { useEffect, useId, useRef, useState, type Ref } from "react";
import { api } from "@/lib/client-api";
import { needsBenchRefresh } from "@/components/cabinet/job-detail";
import { ACCESSORIES, ACCESSORY_LABELS, FAULT_CATEGORIES, FAULT_LABELS, KNOWN_BRANDS, STAFF_APPROVAL_CHANNELS, URGENCIES, URGENCY_LABELS } from "@/config/repair";
import QuoteEditor, { type QuoteDraft, type QuoteLineDraft } from "@/components/cabinet/QuoteEditor";
import { useToast } from "@/components/cabinet/Toasts";
import type { MasterLoad } from "@/lib/repair/stats";

export interface ActionContext {
    jobId: string;
    quoteVersion: number | null;
    proposedLines: QuoteLineDraft[];
    isStaff: boolean;
    isAdmin: boolean;
    masters: MasterLoad[];
    defaults: { brand: string; model: string; serial: string; urgency: string; faultCategory: string };
    onDone: () => void;
}

type FieldType = "text" | "textarea" | "minutes" | "channel" | "master" | "urgency" | "brand" | "model" | "serial" | "fault" | "accessories";
interface Field { name: string; label: string; type: FieldType; required?: boolean }
interface Def { label: string; danger?: boolean; primary?: boolean; fields: Field[]; confirm?: string }

export const DEFS: Record<string, Def> = {
    register: { label: "Прийняти пристрій", primary: true, fields: [{ name: "brand", label: "Марка", type: "brand", required: true }, { name: "model", label: "Модель", type: "model" }, { name: "serial", label: "Серійний номер", type: "serial" }, { name: "faultCategory", label: "Несправність", type: "fault" }, { name: "urgency", label: "Терміновість", type: "urgency" }, { name: "accessories", label: "Залишено з апаратом", type: "accessories" }, { name: "note", label: "Нотатка при прийманні", type: "text" }] },
    claim: { label: "Взяти в роботу", primary: true, fields: [] },
    assign: { label: "Призначити майстра", fields: [{ name: "masterPhone", label: "Майстер", type: "master", required: true }] },
    start_bench: { label: "Почати діагностику", fields: [], confirm: "Підтвердьте, що починаєте діагностику зараз. Призначення майстра не фіксує початок." },
    submit_findings: { label: "Результати діагностики", primary: true, fields: [{ name: "diagnosis", label: "Що знайдено", type: "textarea", required: true }] },
    issue_quote: { label: "Скласти кошторис", primary: true, fields: [] },
    approve_quote: { label: "Погодити кошторис", primary: true, fields: [{ name: "channel", label: "Як клієнт повідомив", type: "channel", required: true }] },
    decline_quote: { label: "Відхилити кошторис", danger: true, fields: [{ name: "channel", label: "Як клієнт повідомив", type: "channel", required: true }, { name: "reason", label: "Причина", type: "text" }] },
    start_repair: { label: "Почати ремонт", primary: true, fields: [] },
    request_part: { label: "Потрібна запчастина", fields: [{ name: "note", label: "Яка саме", type: "text", required: true }] },
    parts_arrived: { label: "Запчастину отримано", primary: true, fields: [{ name: "note", label: "Нотатка", type: "text" }] },
    submit_qa: { label: "Ремонт завершено", primary: true, fields: [{ name: "labourMinutes", label: "Витрачено, хв", type: "minutes", required: true }, { name: "workNote", label: "Що зроблено", type: "textarea", required: true }] },
    qa_reject: { label: "На доопрацювання", danger: true, fields: [{ name: "reason", label: "Що виправити", type: "text", required: true }] },
    qa_accept: { label: "Прийняти: готово до видачі", primary: true, fields: [] },
    mark_paid: { label: "Зарахувати оплату", primary: true, fields: [] },
    close: { label: "Видати клієнту", primary: true, fields: [{ name: "handoverNote", label: "Нотатка", type: "text" }] },
    cancel: { label: "Скасувати заявку", danger: true, fields: [{ name: "reason", label: "Причина", type: "text", required: true }] },
    undo_cancel: { label: "Відмінити скасування", fields: [] },
};

/** Buttons for the actions the server says this actor may take (the list comes from the state machine, not from the UI). */
export function ActionButtons({ actions, active, onPick, benchTrigger, benchPending }: { actions: string[]; active: string | null; onPick: (a: string | null) => void; benchTrigger: Ref<HTMLButtonElement>; benchPending: boolean }) {
    return (
        <>
            {actions.filter((a) => DEFS[a]).map((a) => (
                <button key={a} type="button" className={`btn s ${active === a ? "" : DEFS[a].danger ? "d" : DEFS[a].primary ? "" : "o"}`.trim()} aria-expanded={active === a} ref={a === "start_bench" ? benchTrigger : undefined} disabled={a === "start_bench" && benchPending} onClick={() => onPick(active === a ? null : a)}>
                    {DEFS[a].label}
                </button>
            ))}
        </>
    );
}

export function ActionForm({ name, ctx, onClose, onPendingChange }: { name: string; ctx: ActionContext; onClose: (refreshing?: boolean) => void; onPendingChange?: (pending: boolean) => void }) {
    const def = DEFS[name];
    const isBench = name === "start_bench";
    const formRef = useRef<HTMLFormElement>(null);
    const promptId = useId();
    const submitting = useRef(false);
    const toast = useToast();
    const [values, setValues] = useState<Record<string, string>>({ brand: ctx.defaults.brand, model: ctx.defaults.model, serial: ctx.defaults.serial, faultCategory: ctx.defaults.faultCategory, urgency: ctx.defaults.urgency });
    const [acc, setAcc] = useState<string[]>([]);
    const [quote, setQuote] = useState<QuoteDraft | null>(null);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const set = (k: string, v: string) => setValues((p) => ({ ...p, [k]: v }));

    useEffect(() => {
        if (isBench) formRef.current?.focus();
    }, [isBench]);

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        if (isBench && submitting.current) return;
        const body: Record<string, unknown> = { action: name };
        for (const f of def.fields) {
            if (f.type === "accessories") { if (acc.length) body.accessories = acc; continue; }
            const v = (values[f.name] ?? "").trim();
            if (v) body[f.name] = f.type === "minutes" ? Number(v) : v;
        }
        if (name === "register") {
            body.device = { brand: values.brand ?? "", model: values.model ?? "", serial: values.serial ?? "" };
            delete body.brand; delete body.model; delete body.serial;
        }
        if (name === "issue_quote") {
            if (!quote) return setError("Заповніть кошторис коректно.");
            Object.assign(body, quote);
        }
        if (name === "approve_quote" || name === "decline_quote") body.version = ctx.quoteVersion;
        submitting.current = true;
        setPending(true);
        onPendingChange?.(true);
        setError(null);
        const res = await api(`/api/jobs/${ctx.jobId}/actions`, { method: "POST", body });
        submitting.current = false;
        setPending(false);
        onPendingChange?.(false);
        if (!res.ok) {
            const message = res.data.message ?? "Не вдалося виконати дію.";
            if (isBench && needsBenchRefresh(res)) {
                toast.bad(message);
                onClose(true);
                ctx.onDone();
                return;
            }
            return setError(message);
        }
        toast.ok(`${def.label}: готово`);
        onClose(true);
        ctx.onDone();
    }

    const fields = def.fields.filter((f) => f.type !== "channel" || ctx.isStaff);
    return (
        <form ref={formRef} tabIndex={isBench ? -1 : undefined} onSubmit={submit} className="sub" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 14 }} aria-label={def.label} aria-describedby={def.confirm ? promptId : undefined}>
            <h3>{def.label}</h3>
            {def.confirm && <p id={promptId} className="mute">{def.confirm}</p>}
            {name === "issue_quote" && <QuoteEditor initial={ctx.proposedLines} isAdmin={ctx.isAdmin} onChange={setQuote} />}
            {fields.map((f) => (
                <div key={f.name} className="fld">
                    <label htmlFor={`f-${f.name}`}>{f.label}</label>
                    {f.type === "textarea" ? (
                        <textarea id={`f-${f.name}`} rows={4} required={f.required} className="in" value={values[f.name] ?? ""} onChange={(e) => set(f.name, e.target.value)} />
                    ) : f.type === "channel" ? (
                        <select id={`f-${f.name}`} required className="in" value={values[f.name] ?? ""} onChange={(e) => set(f.name, e.target.value)}>
                            <option value="">Оберіть…</option>
                            {STAFF_APPROVAL_CHANNELS.map((c) => <option key={c} value={c}>{c === "phone" ? "По телефону" : "Особисто"}</option>)}
                        </select>
                    ) : f.type === "urgency" ? (
                        <select id={`f-${f.name}`} className="in" value={values[f.name] ?? ""} onChange={(e) => set(f.name, e.target.value)}>
                            {URGENCIES.map((u) => <option key={u} value={u}>{URGENCY_LABELS[u]}</option>)}
                        </select>
                    ) : f.type === "fault" ? (
                        <select id={`f-${f.name}`} className="in" value={values[f.name] ?? ""} onChange={(e) => set(f.name, e.target.value)}>
                            <option value="">Не вказано</option>
                            {FAULT_CATEGORIES.map((c) => <option key={c} value={c}>{FAULT_LABELS[c]}</option>)}
                        </select>
                    ) : f.type === "accessories" ? (
                        <div className="row wrapf" style={{ gap: "8px 18px" }}>
                            {ACCESSORIES.map((a) => (
                                <label key={a} className="chk"><input type="checkbox" checked={acc.includes(a)} onChange={(e) => setAcc((p) => (e.target.checked ? [...p, a] : p.filter((x) => x !== a)))} /> {ACCESSORY_LABELS[a]}</label>
                            ))}
                        </div>
                    ) : f.type === "master" ? (
                        <select id={`f-${f.name}`} required className="in" value={values[f.name] ?? ""} onChange={(e) => set(f.name, e.target.value)}>
                            <option value="">Оберіть майстра…</option>
                            {ctx.masters.map((m) => <option key={m.phoneNumber} value={m.phoneNumber}>{m.name} — {m.active}/{m.limit} в роботі{m.urgent ? `, термінових ${m.urgent}` : ""}</option>)}
                        </select>
                    ) : (
                        <>
                            <input id={`f-${f.name}`} required={f.required} list={f.type === "brand" ? "brands" : undefined} inputMode={f.type === "minutes" ? "numeric" : undefined} className="in" value={values[f.name] ?? ""} onChange={(e) => set(f.name, e.target.value)} />
                            {f.type === "brand" && <datalist id="brands">{KNOWN_BRANDS.map((b) => <option key={b} value={b} />)}</datalist>}
                        </>
                    )}
                </div>
            ))}
            {error && <p role="alert" style={{ color: "var(--bad)", fontSize: 14 }}>{error}</p>}
            <div className="row">
                <button type="submit" className="btn s" disabled={!isBench && pending} aria-disabled={isBench && pending || undefined}>{pending ? "Зберігаємо…" : "Підтвердити"}</button>
                <button type="button" className="btn g s" onClick={() => onClose()}>Скасувати</button>
            </div>
        </form>
    );
}
