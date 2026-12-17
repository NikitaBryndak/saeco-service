"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { QUOTE_LINE_KINDS, QUOTE_LINE_LABELS, MANAGER_DISCOUNT_CAP_PERCENT, type QuoteLineKind } from "@/config/repair";
import { computeQuote } from "@/lib/repair/quote";
import { formatKop, uahToKop } from "@/shared/money";

export interface QuoteLineDraft { kind: QuoteLineKind; label: string; quantity: number; unitKop: number }
export interface QuoteDraft { lines: QuoteLineDraft[]; discountPercent: number; clientNote: string }

interface Row { kind: QuoteLineKind; label: string; quantity: string; price: string }
const toRow = (l: QuoteLineDraft): Row => ({ kind: l.kind, label: l.label, quantity: String(l.quantity), price: String(l.unitKop / 100) });
const emptyRow = (): Row => ({ kind: "labour", label: "", quantity: "1", price: "" });

/** Line items with a live total. Reports a validated draft upward (null while incomplete or over the manager's discount cap). */
export default function QuoteEditor({ initial, isAdmin, onChange }: { initial?: QuoteLineDraft[]; isAdmin: boolean; onChange: (draft: QuoteDraft | null) => void }) {
    const [rows, setRows] = useState<Row[]>(initial && initial.length ? initial.map(toRow) : [emptyRow()]);
    const [discount, setDiscount] = useState("0");
    const [note, setNote] = useState("");

    const parsed = useMemo(() => {
        const lines: QuoteLineDraft[] = [];
        for (const r of rows) {
            const unitKop = uahToKop(r.price);
            const quantity = Number(r.quantity);
            if (!r.label.trim() || unitKop === null || unitKop < 0 || !Number.isInteger(quantity) || quantity < 1) return null;
            lines.push({ kind: r.kind, label: r.label.trim(), quantity, unitKop });
        }
        const discountPercent = Number(discount);
        if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) return null;
        return { lines, discountPercent, clientNote: note.trim() };
    }, [rows, discount, note]);

    const totals = parsed ? computeQuote(parsed.lines, parsed.discountPercent) : null;
    const overCap = !isAdmin && parsed !== null && parsed.discountPercent > MANAGER_DISCOUNT_CAP_PERCENT;

    useEffect(() => {
        onChange(overCap ? null : parsed);
    }, [parsed, overCap, onChange]);

    const patch = (i: number, p: Partial<Row>) => setRows((all) => all.map((x, j) => (j === i ? { ...x, ...p } : x)));

    return (
        <div className="col" style={{ gap: 12 }}>
            {rows.map((r, i) => (
                <div key={i} style={{ display: "grid", gridTemplateColumns: "110px minmax(0,1fr) 64px 110px 40px", gap: 8 }}>
                    <select aria-label="Тип позиції" className="in s" value={r.kind} onChange={(e) => patch(i, { kind: e.target.value as QuoteLineKind })}>
                        {QUOTE_LINE_KINDS.map((k) => <option key={k} value={k}>{QUOTE_LINE_LABELS[k]}</option>)}
                    </select>
                    <input aria-label="Назва" className="in s" placeholder="Назва" value={r.label} onChange={(e) => patch(i, { label: e.target.value })} />
                    <input aria-label="Кількість" className="in s" inputMode="numeric" value={r.quantity} onChange={(e) => patch(i, { quantity: e.target.value })} />
                    <input aria-label="Ціна, грн" className="in s" inputMode="decimal" placeholder="грн" value={r.price} onChange={(e) => patch(i, { price: e.target.value })} />
                    <button type="button" className="btn g sq s" aria-label="Видалити позицію" disabled={rows.length === 1} onClick={() => setRows((all) => all.filter((_, j) => j !== i))}><X size={16} aria-hidden="true" /></button>
                </div>
            ))}
            <div><button type="button" className="btn g s" onClick={() => setRows((all) => [...all, emptyRow()])}><Plus size={15} aria-hidden="true" /> Позиція</button></div>
            <div className="frm">
                <div className="fld">
                    <label htmlFor="q-discount">Знижка, %</label>
                    <input id="q-discount" className="in s" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
                    {!isAdmin && <span className="hint">Максимум {MANAGER_DISCOUNT_CAP_PERCENT}% для менеджера</span>}
                </div>
                <div className="fld">
                    <label htmlFor="q-note">Коментар для клієнта</label>
                    <input id="q-note" className="in s" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
                </div>
            </div>
            <p className="num" style={{ textAlign: "right", fontFamily: "var(--fh)", fontSize: 20 }}>
                {totals ? `Разом: ${formatKop(totals.totalKop)}` : <span className="mute" style={{ fontFamily: "inherit", fontSize: 14 }}>Заповніть усі позиції</span>}
                {overCap && <span style={{ color: "var(--bad)", fontSize: 13, marginLeft: 12 }}>Знижка перевищує ліміт</span>}
            </p>
        </div>
    );
}
