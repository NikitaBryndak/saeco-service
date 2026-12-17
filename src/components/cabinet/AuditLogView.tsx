"use client";

import { useState } from "react";
import { ScrollText } from "lucide-react";
import { useApi } from "@/lib/use-api";
import { formatDateTime } from "@/lib/client-api";
import { timeAgo } from "@/lib/format";
import { Empty, PageHeader, Skeleton } from "@/components/cabinet/ui";

interface Row { eventId: string; action: string; entityType: string; entityId: string; userName: string; userPhone: string; details: Record<string, unknown>; createdAt: string }

const GROUPS: Array<[string, string]> = [["", "Усі"], ["repair", "Заявки"], ["user", "Користувачі"], ["auth", "Вхід"]];

export default function AuditLogView() {
    const [page, setPage] = useState(1);
    const [group, setGroup] = useState("");
    const [action, setAction] = useState("");
    const limit = 40;
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (action.trim()) params.set("action", action.trim());
    const { result } = useApi<{ items: Row[]; total: number }>(`/api/admin/audit-log?${params}`);
    const all = result?.ok ? result.data.items : [];
    const rows = group ? all.filter((r) => r.action.startsWith(group)) : all;
    const total = result?.ok ? result.data.total : 0;
    const pages = Math.max(1, Math.ceil(total / limit));

    return (
        <>
            <PageHeader title="Журнал дій" lead="Хто, що і коли зробив у системі. Записи не редагуються." meta={result?.ok ? [`Записів: ${total}`] : undefined} photo="/image/geminis.jpg" position="50% 70%" />
            <div className="row wrapf" style={{ gap: 10 }}>
                <div className="tabs" role="tablist" aria-label="Тип подій">
                    {GROUPS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={group === k} className={`tab${group === k ? " on" : ""}`} onClick={() => setGroup(k)}>{label}</button>)}
                </div>
                <input aria-label="Точна дія" className="in s sp" style={{ maxWidth: 280 }} placeholder="Точна дія, напр. repair.cancel" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} />
            </div>
            <div className="card p0">
                {!result && <div style={{ padding: 18 }}><Skeleton h={44} count={6} /></div>}
                {result && !result.ok && <p role="alert" style={{ padding: 22, color: "var(--bad)" }}>{result.data.message ?? "Не вдалося завантажити журнал."}</p>}
                {result?.ok && rows.length === 0 && <Empty icon={<ScrollText size={24} aria-hidden="true" />} title="Записів немає">Спробуйте інший фільтр.</Empty>}
                {rows.length > 0 && (
                    <div className="tscroll">
                        <table className="tbl">
                            <thead><tr><th>Коли</th><th>Дія</th><th>Хто</th><th>Об&apos;єкт</th><th>Деталі</th></tr></thead>
                            <tbody>
                                {rows.map((r) => (
                                    <tr key={r.eventId}>
                                        <td className="nw"><span title={formatDateTime(r.createdAt)}>{timeAgo(r.createdAt)}</span></td>
                                        <td><b style={{ fontSize: 13.5 }}>{r.action}</b></td>
                                        <td>{r.userName || r.userPhone || "—"}</td>
                                        <td className="mute nw">{r.entityType}{r.entityId ? ` · …${r.entityId.slice(-6)}` : ""}</td>
                                        <td className="mute" style={{ fontSize: 12.5, maxWidth: 360, wordBreak: "break-word" }}>{Object.entries(r.details).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(" · ")}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
            <div className="row" style={{ justifyContent: "space-between" }}>
                <button type="button" className="btn g s" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Новіші</button>
                <span className="mute">{page} / {pages}</span>
                <button type="button" className="btn g s" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Старіші →</button>
            </div>
        </>
    );
}
