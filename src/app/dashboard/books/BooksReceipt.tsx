"use client";

import { useRef, useState } from "react";
import { Printer } from "lucide-react";
import { ACCOUNT_LABELS, type BooksJob } from "@/lib/books/types";
import { formatDateTime } from "@/lib/client-api";
import { formatKop } from "@/shared/money";

const paperStyles = `
@page { margin: 3mm; }
body { margin: 0 auto; max-width: 74mm; background: white; color: black; font: 10pt/1.35 Arial, sans-serif; }
header, footer { text-align: center; }
.promo { display: grid; grid-template-columns: minmax(0, 1fr) 28mm; gap: 1mm 2mm; align-items: center; margin: 4mm 0; }
.promo h1 { margin: 0 0 3mm; font: 900 17pt/1 Arial, sans-serif; text-align: left; }
.promo p, .promo b { font-size: 9pt; }
.promo img { width: 28mm; height: 28mm; }
.order { margin: 5mm 0; text-align: center; }
.contact { margin-bottom: 4mm; }
p { margin: 1mm 0; overflow-wrap: anywhere; }
table { width: 100%; border-collapse: collapse; font-size: 9pt; font-variant-numeric: tabular-nums; }
th, td { padding: 1mm 0 1mm 1mm; text-align: right; vertical-align: top; }
th:nth-child(-n+2), td:nth-child(-n+2) { text-align: left; overflow-wrap: anywhere; }
td:nth-child(n+3) { white-space: nowrap; }
th { font-weight: normal; padding-bottom: 3mm; }
tr, footer { break-inside: avoid; }
.total { display: flex; justify-content: space-between; gap: 2mm; margin-top: 8mm; font-size: 17pt; }
footer { margin-top: 5mm; }
`;

export default function BooksReceipt({ job }: { job: BooksJob }) {
    const paper = useRef<HTMLElement>(null);
    const frame = useRef<HTMLIFrameElement>(null);
    const [error, setError] = useState(false);
    const amount = job.amountKop ?? 0;
    const subtotal = job.receiptLines.reduce((sum, line) => sum + line.qty * line.unitPriceKop, 0);
    const paid = !!job.payment?.confirmedAt;
    const payment = job.payment;
    const date = payment?.confirmedAt ?? job.readyAt ?? job.closedAt;

    async function print() {
        const doc = frame.current?.contentDocument;
        const view = frame.current?.contentWindow;
        if (!doc || !view || !paper.current) { setError(true); return; }
        setError(false);
        doc.documentElement.lang = "uk";
        doc.title = `KFix Service · ${job.number}`;
        const style = doc.createElement("style");
        style.textContent = paperStyles;
        doc.head.replaceChildren(style);
        doc.body.replaceChildren(doc.importNode(paper.current, true));
        try { await doc.querySelector("img")?.decode(); } catch { setError(true); return; }
        view.focus();
        view.print();
    }

    return <>
        <button type="button" className="btn o s" onClick={print}><Printer size={16} aria-hidden="true" /> Друкувати чек</button>
        {error && <p role="alert">Не вдалося відкрити друк. Спробуйте ще раз.</p>}
        <iframe ref={frame} title="Друк чека" tabIndex={-1} aria-hidden="true" style={{ position: "fixed", width: 0, height: 0, border: 0 }} />
        <div hidden><article ref={paper}>
            <header className="promo">
                <div><h1>Скануй QR</h1><p><b>Замовляй широкий асортимент продукції за оптовими цінами</b></p></div>
                {/* eslint-disable-next-line @next/next/no-img-element -- cloned into a standalone print document */}
                <img src="/image/receipt-qr.svg" alt="Instagram KFix Service" width={106} height={106} />
                <b>Підписуйся на наш Instagram</b><span>@SAECO_KHMEL</span>
            </header>
            <div className="order"><div>Замовлення № {job.number}</div>{date && <div>{formatDateTime(date)}</div>}</div>
            <div className="contact"><p><b>ПІБ:</b> {job.clientName}</p><p><b>Телефон:</b> {job.clientPhone}</p></div>
            <table><thead><tr><th>#</th><th>Найменування</th><th>К-ть</th><th>Ціна</th><th>Сума</th></tr></thead>
                <tbody>{job.receiptLines.map((line, index) => <tr key={index}><td>{index + 1}</td><td>{line.title}</td><td>{line.qty}</td><td>{(line.unitPriceKop / 100).toFixed(2)}</td><td>{(line.qty * line.unitPriceKop / 100).toFixed(2)}</td></tr>)}</tbody>
            </table>
            {subtotal > amount && <p>Знижка: {formatKop(subtotal - amount)}</p>}
            <div className="total"><strong>{paid ? "ВСЬОГО" : "ДО СПЛАТИ"}</strong><strong>{formatKop(amount)}</strong></div>
            <footer>
                <p>{paid && payment ? (payment.method === "no_charge" ? "ЗАМОВЛЕННЯ БЕЗ ОПЛАТИ" : `ЗАМОВЛЕННЯ · ${ACCOUNT_LABELS[payment.method].toUpperCase()}`) : "ОПЛАТУ НЕ ПІДТВЕРДЖЕНО"}</p>
                <p>Широкий асортимент кави, чаю, сиропів та супутньої продукції.</p>
                <p>Доставка по м. Хмельницький<br />БЕЗКОШТОВНО (на суму від 800 грн)</p>
                <p>ДЯКУЄМО, що скористалися нашими послугами.</p>
                <p>Не є фіскальним чеком.</p>
            </footer>
        </article></div>
    </>;
}
