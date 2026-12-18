"use client";

import { useState, type FormEvent } from "react";
import { Phone, X } from "lucide-react";
import ReadySms from "@/components/cabinet/ReadySms";
import { StatusChip } from "@/components/cabinet/ui";
import { ACCESSORY_LABELS, type Accessory } from "@/config/repair";
import BooksReceipt from "./BooksReceipt";
import type { JobCommand } from "@/lib/books/schemas";
import { ACCOUNT_LABELS, type BooksJob, type BooksSummary } from "@/lib/books/types";
import { formatDateTime } from "@/lib/client-api";
import { formatKop, uahToKop } from "@/shared/money";
import { BooksField } from "./BooksUi";

const decimalMoney = /^(?:\d+)(?:[,.]\d{1,2})?$/;

interface JobPanelProps {
    job: BooksJob;
    busy: boolean;
    access?: BooksSummary["capabilities"];
    onAction: (command: JobCommand) => Promise<void>;
}

function SettlementForm({ job, busy, access, onAction }: JobPanelProps) {
    const payment = job.payment;
    const [mode, setMode] = useState<"cash" | "bank" | "reject">("cash");
    const [error, setError] = useState("");
    const due = job.amountKop;
    if (due === null) return <p className="mute">Немає затвердженої суми для розрахунку.</p>;
    if (payment?.method === "bank" && !access?.confirmBank) return <p className="mute">Підтвердити надходження за випискою може лише адміністратор. До звірки апарат не видається.</p>;
    if (job.amountKop === 0) return <div className="col books-form"><h3>Розрахунок без оплати</h3><button type="button" className="btn s" disabled={busy} onClick={() => void onAction({ action: "no_charge", version: job.version })}>Зафіксувати відсутність оплати</button></div>;

    function submit(event: FormEvent<HTMLFormElement>, amountDue: number) {
        event.preventDefault();
        setError("");
        const form = new FormData(event.currentTarget);
        const version = job.version;
        const reference = String(form.get("reference") ?? "").trim();
        if (payment && mode === "reject") {
            void onAction({ action: "reject_bank", version, reason: reference });
        } else if (!payment && mode === "bank") {
            void onAction({ action: "bank", version });
        } else if (!payment) {
            void onAction({ action: "cash", version, amountKop: amountDue });
        } else {
            const text = String(form.get("amount") ?? "").trim().replace(/\s/g, "");
            const amountKop = decimalMoney.test(text) ? uahToKop(text) : null;
            if (amountKop !== job.amountKop || amountKop === null) {
                setError("Вкажіть фактично отриману суму. Вона має збігатися із сумою до сплати.");
                return;
            }
            void onAction({ action: "confirm_bank", version, amountKop, statementReference: reference });
        }
    }

    const modes = payment ? [["cash", "Підтвердити надходження"], ["reject", "Не зараховувати"]] as const : [["cash", "Готівка"], ["bank", "Переказ"]] as const;
    const needsAmount = mode === "cash";
    const action = mode === "reject" ? "Відхилити переказ" : payment ? "Підтвердити суму за випискою" : mode === "bank" ? "Передати переказ на звірку" : `Підтвердити отримання ${formatKop(due)} готівкою`;
    return <form className="col books-form" onSubmit={(event) => submit(event, due)}>
        <h3>{payment ? "Звірка за банківською випискою" : "Розрахунок"}</h3>
        <div className="books-payment-modes" role="group" aria-label="Дія з оплатою">{modes.map(([value, name]) => <button className={`tab lt${mode === value ? " on" : ""}`} type="button" aria-pressed={mode === value} onClick={() => { setMode(value); setError(""); }} disabled={busy} key={value}>{name}</button>)}</div>
        {payment && <>
            <p className="mute">{mode === "reject" ? "Розрахунок залишиться неоплаченим. Після цього можна записати інший спосіб або новий переказ." : "Зіставте суму та референс із фактичним надходженням у виписці."}</p>
            <div className="books-payment-fields" key={mode}>
                {needsAmount && <BooksField label="Сума за випискою, ₴"><input className="in" name="amount" inputMode="decimal" maxLength={24} required /></BooksField>}
                <BooksField label={mode === "reject" ? "Причина" : "Референс рядка виписки"}><input className="in" name="reference" maxLength={120} required={!!payment} /></BooksField>
            </div>
        </>}
        {error && <p className="books-error" role="alert">{error}</p>}
        <button type="submit" className={`btn s${mode === "reject" ? " d" : ""}`} disabled={busy}>{action}</button>
    </form>;
}

function HandoverForm({ job, access, busy, onAction }: JobPanelProps) {
    if (!job.payment?.confirmedAt) return <p className="mute">Немає підтвердженого запису розрахунку. Видача недоступна.</p>;
    if (!access?.handover) return <p className="mute">Апарат досі в сервісі. Фактичну передачу оформлює адміністратор.</p>;
    return <form className="col books-form" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        if (!form.has("handedOver")) return;
        void onAction({ action: "handover", version: job.version, recipient: String(form.get("recipient")).trim(), note: String(form.get("note")).trim(), physicallyHandedOver: true });
    }}>
        <h3>Фактична видача</h3>
        <p className="mute">Звірте отримувача та комплект. Оформлення видачі закриє заявку й перенесе її в архів.</p>
        <BooksField label="Ім’я отримувача"><input className="in" name="recipient" maxLength={120} required /></BooksField>
        <BooksField label="Примітка до видачі"><input className="in" name="note" maxLength={500} /></BooksField>
        <label className="chk"><input name="handedOver" type="checkbox" required /> Апарат фактично передано отримувачу</label>
        <button type="submit" className="btn s" disabled={busy}>Оформити видачу й закрити</button>
    </form>;
}

export default function BooksJobPanel(props: JobPanelProps & { onClose: () => void; reviewTransfers: boolean }) {
    const { job, busy, onClose } = props;
    const { payment, handover } = job;
    const pending = payment?.method === "bank" && !payment.confirmedAt;
    const basis = job.basis?.kind === "writeup" ? "Затверджена відомість" : job.basis?.kind === "quote" ? `Погоджений кошторис v${job.basis.version}` : "—";
    return <section className="card p col books-details" aria-label={`Заявка ${job.number}`}>
        <div className="row books-title">
            <div><h2>{job.number}</h2><p>{[job.device.brand, job.device.model].filter(Boolean).join(" ") || "Апарат"} · {job.clientName}</p></div>
            <button type="button" className="ib" aria-label="Закрити картку заявки" onClick={onClose} disabled={busy}><X size={18} aria-hidden="true" /></button>
        </div>
        <div className="books-bill"><StatusChip status={job.status} label={job.status === "closed" && payment && !handover ? "Архів" : pending ? "Переказ не підтверджено" : payment?.method === "no_charge" && job.status === "paid" ? "Розрахунок завершено" : undefined} /><strong className="num">{job.amountKop === null ? "—" : formatKop(job.amountKop)}</strong></div>
        {job.status === "ready" && (
            pending && !props.reviewTransfers
                ? <p className="mute" role="status">Переказ зареєстровано. Очікує підтвердження адміністратором.</p>
                : <SettlementForm {...props} />
        )}
        {job.status === "paid" && <>
            {payment?.method === "bank" && payment.confirmedAt && <p className="books-success">Переказ підтверджено</p>}
            <HandoverForm {...props} />
        </>}
        <div className="books-panel-contact">
            <div className="row wrapf">
                <a className="btn o s" href={`tel:${job.clientPhone}`}><Phone size={15} aria-hidden="true" /> {job.clientPhone}</a>
                {job.amountKop !== null && <BooksReceipt job={job} />}
            </div>
            {job.status === "ready" && !pending && <ReadySms jobId={job.id} />}
        </div>
        <details className="books-panel-meta">
            <summary>Деталі заявки</summary>
        <dl className="books-dl">
            <dt>Підстава</dt><dd>{basis}</dd>
            <dt>Серійний номер</dt><dd>{job.device.serial || "—"}</dd>
            <dt>Комплект</dt><dd>{job.accessories.map((name) => ACCESSORY_LABELS[name as Accessory] ?? name).join(", ") || "Не зазначено"}</dd>
            {job.contact?.appointmentAt && <><dt>Заплановано</dt><dd>{formatDateTime(job.contact.appointmentAt)}</dd></>}
            {payment && <><dt>Спосіб розрахунку</dt><dd>{payment.method === "no_charge" ? "Без оплати" : ACCOUNT_LABELS[payment.method]}</dd><dt>Запис</dt><dd>{formatDateTime(payment.recordedAt)} · {payment.recordedBy}{payment.reference && ` · ${payment.reference}`}</dd></>}
            {payment?.confirmedAt && <><dt>Підтверджено</dt><dd>{formatDateTime(payment.confirmedAt)} · {payment.confirmedBy}{payment.statementReference && ` · ${payment.statementReference}`}</dd></>}
        </dl>
        </details>
        {job.status === "closed" && payment && !handover && <p className="books-success">{payment.method === "bank" ? "Переказ підтверджено." : "Готівку зараховано."} Заявку закрито {formatDateTime(job.closedAt)}.</p>}
        {job.status === "closed" && handover && <div className="col books-form">
            <h3>Історія видачі</h3>
            <dl className="books-dl">
                <dt>Видано</dt><dd>{formatDateTime(handover?.at ?? job.closedAt)}{handover?.by && ` · ${handover.by}`}</dd>
                <dt>Отримувач</dt><dd>{handover?.recipient || "Не зазначено"}</dd>
                {handover?.note && <><dt>Примітка</dt><dd>{handover.note}</dd></>}
                <dt>Роботи й деталі</dt><dd>{job.receiptLines.map((line) => line.title).join(" · ") || "Не зазначено"}</dd>
                <dt>Умови ремонту</dt><dd>{job.warrantyNote || "Окремі умови гарантії не записано."}</dd>
            </dl>
        </div>}
    </section>;
}
