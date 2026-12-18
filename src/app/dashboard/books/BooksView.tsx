"use client";

import { useState } from "react";
import { ClipboardList, Search } from "lucide-react";
import { Empty, Skeleton, StatusChip } from "@/components/cabinet/ui";
import { api, formatDateTime } from "@/lib/client-api";
import type { BooksJob, BooksSummary } from "@/lib/books/types";
import type { JobCommand } from "@/lib/books/schemas";
import { useApi } from "@/lib/use-api";
import { formatKop } from "@/shared/money";
import BooksJobPanel from "./BooksJobPanel";
import { BooksPager } from "./BooksUi";

const filters = [["all", "Усі"], ["work", "У сервісі"], ["ready", "До оплати"], ["bank", "На звірці"], ["paid", "До видачі"]] as const;
type Filter = typeof filters[number][0];

export default function BooksView({ section = "orders" }: { section?: "orders" | "transfers" }) {
    const [filter, setFilter] = useState<Filter>("all");
    const [archived, setArchived] = useState(false);
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");
    const [selected, setSelected] = useState<string>();
    const [busy, setBusy] = useState(false);
    const [feedback, setFeedback] = useState<{ ok: boolean; message: string }>();
    const { result, reload } = useApi<BooksSummary>(section === "transfers" ? "/api/books?tab=transfers" : archived ? `/api/books?tab=archive&page=${page}` : "/api/books?tab=active");
    const data = result?.ok ? result.data : null;
    const items = data?.items ?? [];
    const counts = { all: items.length, work: 0, ready: 0, bank: 0, paid: 0 };
    const digits = search.replace(/\D/g, "");
    let matches = 0;
    const cards = items.flatMap((job) => {
        const group = job.status === "paid" ? "paid" : job.status !== "ready" ? "work" : job.payment?.method === "bank" && !job.payment.confirmedAt ? "bank" : "ready";
        counts[group]++;
        if (section === "orders" && !archived && filter !== "all" && group !== filter) return [];
        const match = digits !== "" && job.clientPhone.replace(/\D/g, "").includes(digits);
        if (match) matches++;
        return [{ job, group, match }];
    });
    const job = cards.find(({ job }) => job.id === selected)?.job;

    async function apply(input: JobCommand, target = job) {
        if (!target || busy) return;
        setBusy(true);
        setFeedback(undefined);
        const response = await api<BooksJob>(`/api/books/jobs/${target.id}`, { method: "POST", body: input });
        setBusy(false);
        if (!response.ok) {
            setFeedback({ ok: false, message: response.data.message ?? "Не вдалося зберегти зміни." });
            if (response.status === 404 || response.data.code === "conflict") reload();
            return;
        }
        if (response.data.status === "closed") setSelected(undefined);
        const messages: Partial<Record<JobCommand["action"], string>> = {
            bank: "Переказ передано на підтвердження адміністратору.",
            confirm_bank: "Переказ підтверджено. Заявку перенесено в архів.",
            reject_bank: "Переказ відхилено. Заявка залишається неоплаченою.",
            cash: "Готівку зараховано. Заявку перенесено в архів.",
            handover: "Апарат видано. Заявку перенесено в архів.",
        };
        setFeedback({ ok: true, message: messages[input.action] ?? "Зміни збережено." });
        reload();
    }

    return <div className={`books col${section === "transfers" ? " books-transfers" : ""}`}>
        <header className="books-board-heading books-board-heading-total">
            <h1>{section === "transfers" ? "Непідтверджені оплати" : archived ? "Архів ремонтів" : "Активні ремонти"}</h1>
            {section === "transfers" && <p>Очікують підтвердження: {counts.bank}</p>}
            {section === "orders" && data?.cashBalanceKop !== undefined && <div className="books-cash-total" aria-live="polite">
                <span>Каса</span>
                <strong className="num">{formatKop(data.cashBalanceKop)}</strong>
            </div>}
        {section === "orders" && <div className="tabs books-tabs books-board-switch" role="group" aria-label="Список ремонтів">
            <button type="button" className={`tab${!archived ? " on" : ""}`} aria-pressed={!archived} disabled={busy} onClick={() => { setArchived(false); setSelected(undefined); setFeedback(undefined); }}>Активні ремонти</button>
            <button type="button" className={`tab${archived ? " on" : ""}`} aria-pressed={archived} disabled={busy} onClick={() => { setArchived(true); setPage(1); setSelected(undefined); setFeedback(undefined); }}>Архів</button>
        </div>}
        </header>
        <div className={section === "transfers" ? "books-transfer-tools" : "contents"}>
        <div className="books-board-tools">
            <label className="books-phone-search"><Search size={17} aria-hidden="true" /><span className="sr">Пошук за телефоном</span><input type="search" inputMode="tel" className="in" placeholder="Пошук за телефоном" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
            <span className="mute" role="status">{digits ? `Збігів: ${matches}` : `Показано: ${cards.length}`}</span>
        </div>
        {section === "orders" && !archived && <div className="tabs books-tabs" role="group" aria-label="Етапи ремонту">{filters.map(([key, label]) => <button key={key} type="button" className={`tab${filter === key ? " on" : ""}`} aria-pressed={filter === key} disabled={busy} onClick={() => { setFilter(key); setSelected(undefined); }}>{label}<small>{counts[key]}</small></button>)}</div>}
        </div>
        {feedback && <p className={feedback.ok ? "books-success" : "books-error"} role={feedback.ok ? "status" : "alert"}>{feedback.message}</p>}
        <div className={job ? "books-split" : undefined}>
            {job && <BooksJobPanel key={`${job.id}:${job.version}`} job={job} access={data?.capabilities} reviewTransfers={section === "transfers"} busy={busy} onAction={apply} onClose={() => setSelected(undefined)} />}
            <section className="books-board" aria-label="Активні ремонти">
                {!result && <Skeleton h={88} count={3} />}
                {result && !result.ok && <div role="alert"><p>{result.data.message ?? "Не вдалося завантажити заявки."}</p><button className="btn g" onClick={reload}>Спробувати ще раз</button></div>}
                {data && cards.length === 0 && <Empty icon={<ClipboardList size={24} />} title={section === "transfers" ? "Переказів у цьому списку немає" : "На цьому етапі заявок немає"} />}
                {(section === "transfers" ? [
                    { title: "Очікують підтвердження", rows: cards.filter(({ job }) => !job.payment?.confirmedAt) },
                    { title: "Історія підтверджень", rows: cards.filter(({ job }) => job.payment?.confirmedAt).sort((a, b) => (b.job.payment?.confirmedAt ?? "").localeCompare(a.job.payment?.confirmedAt ?? "")) },
                ] : [{ title: "", rows: cards }]).map(({ title, rows }) => (title || rows.length > 0) && <div key={title} className={title ? "books-transfer-section" : undefined}>
                    {title && <h2>{title} <small className="mute">{rows.length}</small></h2>}
                    <ul className="books-rows books-card-grid">{rows.map(({ job: row, group, match }) => <li key={row.id} data-match={match}>
                    {section === "transfers" ? <div className="books-transfer-row">
                        <span className="books-transfer-info">
                            <strong>{row.number} <span className="mute">· {[row.device.brand, row.device.model].filter(Boolean).join(" ") || "Апарат"}</span></strong>
                            <span>{row.clientName} · <span className={match ? "books-phone-match num" : "num"}>{row.clientPhone}</span></span>
                            {row.payment && <small className="mute">Зареєстровано {formatDateTime(row.payment.recordedAt)} · {row.payment.recordedBy}</small>}
                        </span>
                        <span className="books-transfer-amount"><small className="mute">Сума переказу</small><strong className="num">{row.amountKop === null ? "—" : formatKop(row.amountKop)}</strong></span>
                        {row.payment?.confirmedAt ? <small className="mute">Підтверджено {formatDateTime(row.payment.confirmedAt)} · {row.payment.confirmedBy}</small>
                            : <button className="books-transfer-action" type="button" disabled={busy || row.amountKop === null} onClick={() => {
                                if (row.amountKop !== null) void apply({ action: "confirm_bank", version: row.version, amountKop: row.amountKop }, row);
                            }}>Підтвердити оплату</button>}
                    </div> :
                    <button className="books-order-card" type="button" onClick={() => setSelected(row.id)} aria-pressed={selected === row.id} disabled={busy}>
                        <span className="books-card-line books-card-id">
                            <span className="num">{row.number}</span>
                            <span className="books-card-status"><StatusChip status={row.status} label={row.status === "closed" && row.payment && !row.handover ? "Архів" : group === "bank" ? "Переказ не підтверджено" : row.status === "received" ? "Очікує майстра" : undefined} /></span>
                        </span>
                        <span className="books-card-line">
                            <span className="books-card-device">{[row.device.brand, row.device.model].filter(Boolean).join(" ") || "Апарат"}</span>
                            {row.amountKop !== null && <strong className="num">{formatKop(row.amountKop)}</strong>}
                        </span>
                        <span className="books-card-line books-card-contact">
                            <span>{row.clientName}</span>
                            <span className={match ? "books-phone-match num" : "num"}>{row.clientPhone}</span>
                        </span>
                    </button>}
                </li>)}</ul></div>)}
                {archived && data && <BooksPager page={page} total={data.total} limit={data.limit} onPage={(next) => { setPage(next); setSelected(undefined); }} />}
            </section>
        </div>
    </div>;
}
