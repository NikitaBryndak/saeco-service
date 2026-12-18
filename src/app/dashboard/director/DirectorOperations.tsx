"use client";

import { useState } from "react";
import { Inbox } from "lucide-react";
import IntakeAgeChip from "@/components/cabinet/IntakeAgeChip";
import { Empty, PageHeader, Skeleton } from "@/components/cabinet/ui";
import { formatDateTime } from "@/lib/client-api";
import type { DirectorOperations as Queue } from "@/lib/repair/operations";
import type { OperationBucket, OperationsQuery } from "@/lib/repair/operation-filters";
import { useApi } from "@/lib/use-api";

const VIEWS = [
    ["all", "Усі пристрої"], ["in_work", "У роботі"], ["written_up", "На перевірці"],
    ["archive", "Архів"], ["verify", "Потребують звірки"],
] as const satisfies readonly (readonly [OperationsQuery["view"], string])[];

const BUCKET_LABELS: Record<OperationBucket, string> = {
    enquiry: "Звернення без приймання",
    awaiting_assignment: "Очікує призначення майстра",
    awaiting_bench: "Очікує початку діагностики",
    needs_assignment: "Потрібно призначити майстра",
    bench_not_recorded: "Початок діагностики не зафіксовано",
    bench_recorded: "Діагностику розпочато",
    waiting_quote: "Очікує кошторису",
    waiting_client: "Очікує рішення клієнта",
    waiting_repair_start: "Очікує початку ремонту",
    repair: "У ремонті",
    blocked: "Очікує запчастину",
    qa: "На перевірці",
    pending_pickup: "Очікує видачі",
    archive_handover: "Видачу зафіксовано",
    archive_legacy: "Закрито без підтвердження видачі",
    archive_enquiry: "Закрите звернення без приймання",
    verify_intake: "Потрібно звірити приймання",
    custody_unresolved: "Місцезнаходження не підтверджено",
};

export default function DirectorOperations() {
    const [view, setView] = useState<OperationsQuery["view"]>("all");
    const [page, setPage] = useState(1);
    const { result, reload } = useApi<Queue>(`/api/director/operations?view=${view}&page=${page}`);
    const queue = result?.ok ? result.data : null;
    const pages = queue ? Math.max(1, Math.min(100, Math.ceil(queue.total / queue.limit))) : 1;

    return (
        <div className="col" style={{ gap: 14 }}>
            <PageHeader title="Черга пристроїв" lead="Приймання, стан діагностики та рух пристроїв у сервісі."
                meta={queue ? [`У сервісі: ${queue.counts.knownOnSite}`, `Потребують звірки: ${queue.counts.unresolved}`] : undefined} />
            <div className="tabs" role="group" aria-label="Стан пристроїв">
                {VIEWS.map(([key, label]) => (
                    <button className={`tab${view === key ? " on" : ""}`} type="button" key={key} aria-pressed={view === key} onClick={() => { setView(key); setPage(1); }}>
                        {label}{queue && ` · ${queue.counts.byView[key]}`}
                    </button>
                ))}
            </div>
            {!result && <Skeleton h={64} count={4} />}
            {result && !result.ok && <div className="row wrapf">
                <p role="alert">{result.data.message ?? "Не вдалося завантажити чергу."}</p>
                <button className="btn o s" type="button" onClick={reload}>Оновити</button>
            </div>}
            {queue && <>
                {queue.items.length > 0 ? (
                    <div className="sub tscroll">
                        <table className="tbl" aria-label="Черга пристроїв">
                            <thead><tr><th>Заявка</th><th>Пристрій</th><th>Стан</th><th>Приймання</th><th>Початок діагностики</th><th>Початок роботи</th><th>Закриття</th></tr></thead>
                            <tbody>{queue.items.map((row, index) => (
                                <tr key={row.id ?? index}>
                                    <td>{row.ticket ?? "—"}</td>
                                    <td>{[row.brand, row.model].filter(Boolean).join(" ") || "—"}</td>
                                    <td>{BUCKET_LABELS[row.bucket]}</td>
                                    <td>
                                        {row.receivedAt ? <time dateTime={row.receivedAt}>{formatDateTime(row.receivedAt)}</time> : "—"}
                                        {row.intakeAge && <div><IntakeAgeChip age={row.intakeAge} /></div>}
                                    </td>
                                    <td>{row.benchStartedAt ? <time dateTime={row.benchStartedAt}>{formatDateTime(row.benchStartedAt)}</time> : "—"}</td>
                                    <td>{row.repairStartedAt ? <time dateTime={row.repairStartedAt}>{formatDateTime(row.repairStartedAt)}</time> : "—"}</td>
                                    <td>{row.closedAt ? <time dateTime={row.closedAt}>{formatDateTime(row.closedAt)}</time> : "—"}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </div>
                ) : <Empty icon={<Inbox />} title="У цьому розділі немає пристроїв" />}
                {(pages > 1 || page > 1) && <div className="row wrapf">
                    <button className="btn o s" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Попередня</button>
                    <span className="mute">Сторінка {page} з {Math.max(page, pages)}</span>
                    <button className="btn o s" type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Наступна</button>
                </div>}
            </>}
        </div>
    );
}
