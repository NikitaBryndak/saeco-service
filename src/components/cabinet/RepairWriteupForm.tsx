"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { LayoutGrid, Plus, X } from "lucide-react";
import { LIMITS } from "@/config/repair";
import { api } from "@/lib/client-api";
import { actionSchema } from "@/lib/repair/schemas";
import type { RepairLineKind } from "@/lib/resources/types";
import { formatKop, percentOfKop, uahToKop } from "@/shared/money";
import type { Detail } from "@/components/cabinet/types";
import { RepairSuggestions } from "@/components/cabinet/RepairSuggestions";
import { useToast } from "@/components/cabinet/Toasts";
import WorksheetCatalogPicker, { type RepairItem } from "./WorksheetCatalogPicker";
import styles from "./WorksheetCatalogPicker.module.css";

type Row = { key: number; kind: RepairLineKind; title: string; qty: string; price: string; catalogId?: string };

function enteredQuantity(value: string) {
    const qty = Number(value);
    return Number.isInteger(qty) && qty >= 1 && qty <= LIMITS.maxQuantity ? qty : 0;
}

function summarize(rows: Row[]) {
    const quantities = new Map<string, number>();
    let unitCount = 0;
    for (const row of rows) {
        const qty = enteredQuantity(row.qty);
        unitCount += qty;
        if (row.catalogId && !quantities.has(row.catalogId)) quantities.set(row.catalogId, qty);
    }
    return { quantities, unitCount };
}

export default function RepairWriteupForm({ job, review, onClose, onDone }: { job: Detail; review: boolean; onClose: () => void; onDone: () => void }) {
    const id = useId();
    const toast = useToast();
    const [rows, setRows] = useState<Row[]>(() => job.repairWriteup?.lines.map((line, key) => ({ ...line, key, qty: String(line.qty), price: String(line.unitPriceKop / 100) })) ?? []);
    const nextKey = useRef(rows.length);
    const editorRef = useRef<HTMLDialogElement>(null);
    const [pickerOpen, setPickerOpen] = useState(true);
    const [manualKey, setManualKey] = useState<number>();
    const [consent, setConsent] = useState("");
    const [pending, setPending] = useState(false);
    const [error, setError] = useState("");
    const quote = job.quote && job.quote.approvedVersion === job.quote.version ? job.quote : null;
    const lines = rows.map(({ kind, title, qty, price, catalogId }) => ({ kind, title, qty: Number(qty), unitPriceKop: uahToKop(price), catalogId }));
    const amountsValid = lines.length > 0 && lines.every(({ qty, unitPriceKop }) => Number.isInteger(qty) && qty >= 1 && qty <= LIMITS.maxQuantity && unitPriceKop !== null && unitPriceKop >= 0 && unitPriceKop <= LIMITS.maxUnitKop);
    const subtotal = amountsValid ? lines.reduce((sum, line) => sum + line.qty * (line.unitPriceKop ?? 0), 0) : 0;
    const discount = percentOfKop(subtotal, quote?.discountPercent ?? 0);
    const total = subtotal - discount;
    const needsConsent = review && amountsValid && !!quote && total > quote.totalKop;
    const label = review ? "Перевірити звіт про ремонт" : "Звіт про виконаний ремонт";
    const selection = pickerOpen ? summarize(rows) : null;

    function update(key: number, fields: Partial<Row>) {
        setRows((current) => current.map((row) => row.key === key ? { ...row, ...fields } : row));
        setConsent("");
    }

    function addCatalog(item: RepairItem) {
        const key = nextKey.current++;
        setRows((current) => {
            const existing = current.find((row) => row.catalogId === item.id);
            if (existing) {
                const qty = enteredQuantity(existing.qty);
                return qty < LIMITS.maxQuantity ? current.map((row) => row === existing ? { ...row, qty: String(qty + 1) } : row) : current;
            }
            return current.length < LIMITS.maxLines
                ? [...current, { key, kind: item.kind, title: item.name, qty: "1", price: String(item.price / 100), catalogId: item.id }]
                : current;
        });
        setConsent("");
    }

    function addManual() {
        const key = nextKey.current++;
        setRows((current) => current.length < LIMITS.maxLines ? [...current, { key, kind: "work", title: "", qty: "1", price: "" }] : current);
        setManualKey(key);
        setPickerOpen(false);
        setConsent("");
    }

    useLayoutEffect(() => {
        if (pickerOpen) return;
        const editor = editorRef.current;
        if (!editor) return;
        editor.showModal();
        editor.querySelector<HTMLElement>("[data-focus-line]")?.focus();
        return () => editor.close();
    }, [pickerOpen]);

    async function submit(action: "submit_writeup" | "revise_writeup" | "approve_writeup") {
        if (!lines.length) {
            setError("Додайте до звіту хоча б одну позицію.");
            return;
        }
        const parsed = actionSchema.safeParse({ action, lines, jobVersion: job.version, consentChannel: needsConsent && consent ? consent : undefined });
        if (!parsed.success) {
            setError("Перевірте назву, цілу кількість і ціну кожної позиції та згоду клієнта, якщо вона потрібна.");
            return;
        }
        setPending(true);
        setError("");
        const response = await api(`/api/jobs/${job.id}/actions`, { method: "POST", body: parsed.data });
        setPending(false);
        if (!response.ok) return setError(response.data.message ?? "Не вдалося зберегти звіт.");
        toast.ok(action === "approve_writeup" ? "Роботи й запчастини погоджено" : action === "revise_writeup" ? "Виправлення збережено" : "Перелік передано на погодження");
        onClose();
        onDone();
    }

    if (selection) return <WorksheetCatalogPicker jobNumber={job.number} clientName={job.clientName} clientPhone={job.clientPhone} {...selection}
        selectedLines={lines.map((line, index) => ({ ...line, key: rows[index].key }))}
        totalKop={amountsValid ? total : null}
        onAdd={addCatalog} onManual={addManual} onClose={onClose}
        onSubmit={() => void submit(review ? "revise_writeup" : "submit_writeup")} pending={pending} error={error}
        approval={review ? { onApprove: () => void submit("approve_writeup"), needsConsent, consent, onConsent: setConsent } : undefined}
        onRemove={(key) => { setRows((current) => current.filter((row) => row.key !== key)); setConsent(""); }} />;

    return (
        <dialog ref={editorRef} className={styles.dialog} aria-labelledby={`${id}-heading`}
            onCancel={(event) => { event.preventDefault(); if (!pending) onClose(); }}>
        <section className={`${styles.inner} col`} style={{ paddingBlock: 20, gap: 16 }}>
            <header className={styles.headingRow}>
                <div><h2 id={`${id}-heading`} tabIndex={-1}>{label}</h2><p className="mute">{job.number}</p></div>
                <button type="button" className={`ib ${styles.close}`} aria-label="Закрити звіт" disabled={pending} onClick={onClose}><X size={20} aria-hidden="true" /></button>
            </header>
            {!review && <RepairSuggestions jobId={job.id} />}
            <form className="col" style={{ gap: 16 }} onSubmit={(event) => { event.preventDefault(); void submit(review ? "approve_writeup" : "submit_writeup"); }}>
                <fieldset disabled={pending} className="col" style={{ border: 0, padding: 0, margin: 0, minWidth: 0, gap: 14 }}>
                    <div className="row wrapf" style={{ gap: 8 }}>
                        <button type="button" className="btn g" onClick={() => setPickerOpen(true)}><LayoutGrid size={16} aria-hidden="true" /> Додати з каталогу</button>
                        <button type="button" className="btn g" disabled={rows.length >= LIMITS.maxLines} onClick={addManual}><Plus size={16} aria-hidden="true" /> Власна позиція</button>
                    </div>
                    {rows.length === 0 && <p className="mute">Додайте роботи чи запчастини з каталогу або введіть їх вручну.</p>}
                    {rows.map((row, index) => (
                        <fieldset key={row.key} className="col" style={{ border: 0, borderTop: "1px solid var(--line)", padding: "8px 0 0", margin: 0, minWidth: 0, gap: 8 }}>
                            <legend className="mute">Позиція {index + 1}</legend>
                            <div className="row wrapf" style={{ gap: 8 }}>
                                <label className="fld">Тип<select className="in s" value={row.kind} onChange={(event) => update(row.key, { kind: event.target.value as RepairLineKind, catalogId: undefined })}><option value="work">Робота</option><option value="part">Запчастина</option></select></label>
                                <label className="fld" style={{ flex: "1 1 11rem", minWidth: 0 }}>Назва<input data-focus-line={row.key === manualKey ? "" : undefined} className="in s" required maxLength={LIMITS.lineLabel.max} value={row.title} onChange={(event) => update(row.key, { title: event.target.value, catalogId: undefined })} /></label>
                            </div>
                            <div className="row wrapf" style={{ gap: 8, alignItems: "end" }}>
                                <label className="fld" style={{ width: "6rem" }}>Кількість<input className="in s" type="number" required min={1} max={LIMITS.maxQuantity} value={row.qty} onChange={(event) => update(row.key, { qty: event.target.value })} /></label>
                                <label className="fld" style={{ flex: "1 1 7rem", minWidth: 0 }}>Ціна за од., грн<input className="in s" required inputMode="decimal" value={row.price} onChange={(event) => update(row.key, { price: event.target.value })} /></label>
                                <button type="button" className="btn g sq s" aria-label={`Видалити позицію ${index + 1}`} onClick={() => { setRows((current) => current.filter((line) => line.key !== row.key)); setConsent(""); }}><X size={16} aria-hidden="true" /></button>
                            </div>
                        </fieldset>
                    ))}
                    <div className="row wrapf" style={{ justifyContent: "space-between" }}>
                        <span className="mute">{quote ? `Погоджено раніше: ${formatKop(quote.totalKop)} · знижка ${quote.discountPercent}%` : "Без попереднього кошторису"}</span>
                        {rows.length > 0 && <strong className="num">{amountsValid ? `Разом: ${formatKop(total)}` : "Вкажіть ціни та кількість"}</strong>}
                    </div>
                    {needsConsent && <div className="fld">
                        <label htmlFor={`${id}-consent`}>Як клієнт погодив нову суму?</label>
                        <p className="hint">Нова сума вища за погоджену. Отримайте згоду до затвердження звіту.</p>
                        <select id={`${id}-consent`} className="in" value={consent} onChange={(event) => setConsent(event.target.value)} required>
                            <option value="">Згоди ще немає</option><option value="phone">По телефону</option><option value="in_person">Особисто</option>
                        </select>
                    </div>}
                    {error && <p role="alert" style={{ color: "var(--bad)" }}>{error}</p>}
                    <div className="row wrapf" style={{ gap: 8 }}>
                        <button type="submit" className="btn s">{pending ? "Зберігаємо…" : review ? "Погодити роботи й запчастини" : "Передати на погодження"}</button>
                        {review && <button type="button" className="btn g s" onClick={() => void submit("revise_writeup")}>Зберегти виправлення</button>}
                        <button type="button" className="btn g s" onClick={onClose}>Закрити форму</button>
                    </div>
                </fieldset>
            </form>
        </section>
        </dialog>
    );
}
