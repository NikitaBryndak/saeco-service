"use client";

import { useState } from "react";
import { Clock, Hand, Wrench } from "lucide-react";
import { api } from "@/lib/client-api";
import { timeAgo } from "@/lib/format";
import { formatKop } from "@/shared/money";
import { FAULT_LABELS, type FaultCategory } from "@/config/repair";
import { StatusChip } from "@/components/cabinet/ui";
import IntakeAgeChip from "@/components/cabinet/IntakeAgeChip";
import { useToast } from "@/components/cabinet/Toasts";
import type { BoardMode, ListItem } from "@/components/cabinet/types";
import type { MasterLoad } from "@/lib/repair/stats";

/** One job in a list or a kanban column, with the next move and (where useful) a one-click action. */
const intakeDate = new Intl.DateTimeFormat("uk-UA", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Kyiv" });

export default function JobCard({ job, mode, now, selected, masters, onOpen, onChanged }: { job: ListItem; mode: BoardMode; now?: number; selected: boolean; masters: MasterLoad[]; onOpen: () => void; onChanged: () => void }) {
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const device = [job.device.brand, job.device.model].filter(Boolean).join(" ") || "Пристрій не вказано";
    const unclaimed = job.status === "received" && !job.cancelled && !job.assignedMasterName;
    const received = job.receivedAt;

    async function act(body: Record<string, unknown>, ok: string) {
        setBusy(true);
        const res = await api(`/api/jobs/${job.id}/actions`, { method: "POST", body });
        setBusy(false);
        if (res.ok) { toast.ok(ok); onChanged(); } else toast.bad(res.data.message ?? "Не вдалося виконати дію.");
    }

    return (
        <div className={`jcard${selected ? " on" : ""}${job.urgency === "urgent" ? " urgent" : ""}`}>
            <div className="t">
                <button type="button" className="jopen" onClick={onOpen} aria-current={selected} aria-label={`Відкрити заявку ${job.number}, ${device}`}>{job.number}</button>
                <StatusChip status={job.status} label={job.statusLabel} cancelled={job.cancelled} />
                {job.overdue && <span className="chip bad">Прострочено</span>}
                {job.followUp && <span className="chip warn">Нагадати</span>}
                {job.urgency === "urgent" && !job.overdue && <span className="chip ac">Терміново</span>}
                {mode !== "client" && job.intakeAge && <IntakeAgeChip age={job.intakeAge} />}
                <span className="sp mute nw" style={{ fontSize: 12.5 }} title={job.updatedAt}><Clock size={12} style={{ display: "inline", verticalAlign: "-1px" }} aria-hidden="true" /> {timeAgo(job.updatedAt, now === undefined ? undefined : new Date(now))}</span>
            </div>
            <div className="d">{device}{mode !== "client" && <span className="mute" style={{ fontWeight: 500 }}> · {job.clientName}</span>}</div>
            {!job.cancelled && <div className="nx">{job.next.label}</div>}
            <div className="m">
                {received && mode !== "client" && <time dateTime={received}>Прийнято {intakeDate.format(new Date(received))} · Київ</time>}
                {job.faultCategory && <span>{FAULT_LABELS[job.faultCategory as FaultCategory] ?? job.faultCategory}</span>}
                {job.assignedMasterName && mode !== "client" && <span>{job.assignedMasterName}</span>}
                {job.totalKop !== null && <span className="num">{formatKop(job.totalKop)}</span>}
            </div>
            {unclaimed && mode === "workshop" && (
                <div className="q">
                    <button type="button" className="btn s" disabled={busy} onClick={() => act({ action: "claim" }, `${job.number}: взято в роботу`)}><Hand size={15} aria-hidden="true" /> Взяти в роботу</button>
                </div>
            )}
            {unclaimed && mode === "front" && masters.length > 0 && (
                <div className="q">
                    <label className="sr" htmlFor={`as-${job.id}`}>Призначити майстра для {job.number}</label>
                    <select id={`as-${job.id}`} className="in s" style={{ width: "100%" }} disabled={busy} value="" onChange={(e) => e.target.value && act({ action: "assign", masterPhone: e.target.value }, `${job.number}: майстра призначено`)}>
                        <option value="">Призначити майстра…</option>
                        {masters.map((m) => <option key={m.phoneNumber} value={m.phoneNumber}>{m.name} · {m.active}/{m.limit}{m.urgent ? ` · терм. ${m.urgent}` : ""}</option>)}
                    </select>
                </div>
            )}
            {job.status === "approved" && mode === "workshop" && <span className="mute" style={{ fontSize: 12.5 }}><Wrench size={12} style={{ display: "inline", verticalAlign: "-1px" }} aria-hidden="true" /> Ремонт погоджено — можна починати</span>}
        </div>
    );
}
