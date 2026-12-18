"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Clock, MessageSquare, Phone, TriangleAlert, User, X } from "lucide-react";
import { useApi } from "@/lib/use-api";
import { api } from "@/lib/client-api";
import { formatDateTime } from "@/lib/client-api";
import { formatKop } from "@/shared/money";
import { timeAgo } from "@/lib/format";
import { ACCESSORY_LABELS, BALL_LABELS, FAULT_LABELS, MISSING_ACCESSORY_LABELS, QUOTE_LINE_LABELS, URGENCY_LABELS, type Accessory, type FaultCategory } from "@/config/repair";
import { ActionButtons, ActionForm, type ActionContext } from "@/components/cabinet/Actions";
import { drawerActions, useJobDetail } from "@/components/cabinet/job-detail";
import IntakeAgeChip from "@/components/cabinet/IntakeAgeChip";
import RepairWriteupForm from "@/components/cabinet/RepairWriteupForm";
import PhotosTab from "@/components/cabinet/PhotosTab";
import { Skeleton, Stepper, StatusChip } from "@/components/cabinet/ui";
import { useToast } from "@/components/cabinet/Toasts";
import type { BoardMode, Detail, Related } from "@/components/cabinet/types";
import type { MasterLoad } from "@/lib/repair/stats";

type Tab = "overview" | "photos" | "history" | "client";

type DrawerProps = { jobId: string; mode: BoardMode; masters: MasterLoad[]; onClose: () => void; onChanged: () => void };

/** Slide-over with everything about one job: overview and next move, photos, timeline with notes, the client's and machine's history. */
export default function JobDrawer(props: DrawerProps) {
    return <JobDrawerContent key={props.jobId} {...props} />;
}

function JobDrawerContent({ jobId, mode, masters, onClose, onChanged }: DrawerProps) {
    const { detail: d, error, benchBlocked, reload } = useJobDetail(jobId);
    const [tab, setTab] = useState<Tab>("overview");
    const [action, setAction] = useState<string | null>(null);
    const [benchPending, setBenchPending] = useState(false);
    const closeRef = useRef<HTMLButtonElement>(null);
    const benchTrigger = useRef<HTMLButtonElement>(null);
    const benchPanel = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null;
        closeRef.current?.focus();
        document.body.style.overflow = "hidden";
        return () => {
            document.body.style.overflow = "";
            opener?.focus?.();
        };
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("dialog:modal")) onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    const isStaff = mode !== "client";
    const actions = drawerActions(d, isStaff, benchBlocked)?.filter((name) => name !== "revise_writeup" && name !== "issue_quote");
    const refresh = (afterBench = false) => { reload(afterBench); onChanged(); };
    function closeBench(refreshing = false) {
        if (benchPanel.current?.contains(document.activeElement)) {
            const trigger = benchTrigger.current;
            (refreshing || !trigger || trigger.disabled ? closeRef.current : trigger)?.focus();
        }
        setAction((active) => active === "start_bench" ? null : active);
    }
    const actionContext: ActionContext | null = d && {
        jobId: d.id, jobVersion: d.version, quoteVersion: d.quote?.version ?? null, isStaff, masters,
        defaults: { brand: d.device.brand, model: d.device.model, serial: d.device.serial ?? "", urgency: d.urgency, faultCategory: d.faultCategory ?? "" }, onDone: refresh,
    };
    const tabs: Array<[Tab, string, React.ReactNode]> = [["overview", "Огляд", null], ["photos", "Фото", <Camera key="c" size={14} aria-hidden="true" />], ["history", "Історія", <Clock key="h" size={14} aria-hidden="true" />]];
    if (mode === "front") tabs.push(["client", "Клієнт і апарат", <User key="u" size={14} aria-hidden="true" />]);

    return (
        <>
            <div className="overlay" onClick={onClose} aria-hidden="true" />
            <aside className="drawer job-detail" role="dialog" aria-modal="true" aria-label={d ? `Заявка ${d.number}` : "Заявка"}>
                <header>
                    <div style={{ minWidth: 0 }}>
                        {d ? (
                            <>
                                <h2 style={{ fontSize: 22 }}>{d.number}</h2>
                                <div className="row wrapf" style={{ gap: 8, marginTop: 8 }}>
                                    <StatusChip status={d.status} label={d.statusLabel} cancelled={!!(d.cancellation ?? d.cancelled)} />
                                    {d.urgency === "urgent" && <span className="chip ac">Терміново</span>}
                                    <span className="mute" style={{ fontSize: 13 }}>оновлено {timeAgo(d.updatedAt)}</span>
                                </div>
                            </>
                        ) : <div className="skel" style={{ width: 200, height: 48 }} />}
                    </div>
                    <button ref={closeRef} type="button" className="ib sp" aria-label="Закрити" onClick={onClose}><X size={18} aria-hidden="true" /></button>
                </header>

                <div className="job-detail-tabs">
                    <div className="tabs" role="tablist" aria-label="Розділи заявки">
                        {tabs.map(([key, label, icon]) => (
                            <button key={key} type="button" role="tab" aria-selected={tab === key} className={`tab lt${tab === key ? " on" : ""}`} onClick={() => setTab(key)}>{icon}{label}</button>
                        ))}
                    </div>
                </div>

                <div className="body">
                    {error && <p role="alert" style={{ color: "var(--bad)" }}>{error}</p>}
                    {!d && !error && <Skeleton h={90} count={4} />}
                    {d && actionContext && action && action !== "start_bench" && actions?.includes(action) && (
                        action === "submit_writeup" || action === "approve_writeup"
                            ? <RepairWriteupForm key={action} job={d} review={action === "approve_writeup"} onClose={() => setAction(null)} onDone={refresh} />
                            : <ActionForm key={action} name={action} onClose={() => setAction(null)} ctx={actionContext} />
                    )}
                    {d && tab === "overview" && <Overview d={d} mode={mode} onReview={actions?.includes("approve_writeup") ? () => setAction("approve_writeup") : undefined} />}
                    {d && tab === "photos" && <PhotosTab jobId={d.id} isFront={mode === "front"} />}
                    {d && tab === "history" && <History d={d} canNote={isStaff} onNoted={refresh} />}
                    {d && tab === "client" && <ClientHistory jobId={d.id} />}
                </div>

                {(!!actions?.length || benchBlocked) && (
                    <footer>
                        <ActionButtons actions={actions ?? []} active={action} onPick={setAction} benchTrigger={benchTrigger} benchPending={benchPending} />
                        {benchBlocked && (error
                            ? <button type="button" className="btn s o" onClick={() => { closeRef.current?.focus(); reload(); }}>Оновити заявку</button>
                            : <span role="status" className="mute">Оновлюємо заявку…</span>)}
                        {actionContext && action === "start_bench" && actions?.includes(action) && (
                            <div ref={benchPanel} style={{ flexBasis: "100%" }} onKeyDown={(e) => {
                                if (e.key === "Escape") { e.stopPropagation(); closeBench(); }
                            }}>
                                <ActionForm name="start_bench" onClose={closeBench} onPendingChange={setBenchPending} ctx={{ ...actionContext, onDone: () => refresh(true) }} />
                            </div>
                        )}
                    </footer>
                )}
            </aside>
        </>
    );
}

function Overview({ d, mode, onReview }: { d: Detail; mode: BoardMode; onReview?: () => void }) {
    const cancelled = d.cancellation ?? d.cancelled;
    const device = [d.device.brand, d.device.model].filter(Boolean).join(" ") || "—";
    const assignment = d.timeline.findLastIndex((event) => event.kind === "assign");
    const startedAt = d.repairStartedAt ?? d.timeline.find((event, index) => index > assignment && (event.kind === "claim" || event.kind === "start_work" || event.kind === "start_repair"))?.at;
    const active = !cancelled && (d.status === "diagnosing" || d.status === "in_repair");
    return (
        <>
            {mode === "client" ? (
                <div className="sub" style={{ padding: 18 }}>
                    <Stepper status={d.status} cancelled={!!cancelled} />
                </div>
            ) : d.next && (
                <div className="job-next row">
                    <span className="av" aria-hidden="true">{BALL_LABELS[d.next.ball].slice(0, 1)}</span>
                    <div>
                        <small className="mute">Наступний крок · {BALL_LABELS[d.next.ball]}</small>
                        <div style={{ fontWeight: 800 }}>{d.next.label}</div>
                    </div>
                </div>
            )}
            {cancelled && (
                <div className="sub row" style={{ padding: 14, gap: 10, borderColor: "rgb(255 123 123 / .35)" }}>
                    <TriangleAlert size={18} style={{ color: "var(--bad)" }} aria-hidden="true" />
                    <span>{cancelled.kind === "declined" ? "Клієнт відхилив кошторис." : "Заявку скасовано менеджером."}{"reason" in cancelled && cancelled.reason ? ` Причина: ${cancelled.reason}` : ""}</span>
                </div>
            )}
            <div className="job-detail-grid">
            <section className="job-detail-section" aria-label="Апарат і стан">
                <h3>Апарат і стан</h3>
                <dl>
                <dt>Пристрій</dt><dd>{device}{d.device.serial ? <span className="mute"> · S/N {d.device.serial}</span> : null}</dd>
                {d.faultCategory && <><dt>Несправність</dt><dd>{FAULT_LABELS[d.faultCategory as FaultCategory] ?? d.faultCategory}</dd></>}
                <dt>Опис</dt><dd>{d.description}</dd>
                {d.accessories && d.accessories.length > 0 && <><dt>Залишено з апаратом</dt><dd>{d.accessories.map((a) => ACCESSORY_LABELS[a as Accessory] ?? a).join(", ")}</dd></>}
                {!!d.missingAccessories?.length && <><dt>Відсутнє в комплекті</dt><dd>{d.missingAccessories.map((a) => MISSING_ACCESSORY_LABELS[a]).join(", ")}</dd></>}
                {d.intakeNote && <><dt>Пошкодження та дефекти</dt><dd>{d.intakeNote}</dd></>}
                {d.diagnosis && <><dt>Діагноз</dt><dd>{d.diagnosis}</dd></>}
                {d.partNote && <><dt>Запчастина</dt><dd>{d.partNote}</dd></>}
                {d.workNote && <><dt>Виконано</dt><dd>{d.workNote}{d.labourMinutes ? <span className="mute"> · {d.labourMinutes} хв</span> : null}</dd></>}
                {d.qaRejectReason && <><dt>Доопрацювання</dt><dd>{d.qaRejectReason}</dd></>}
                </dl>
            </section>
            <section className="job-detail-section" aria-label="Перебіг ремонту">
                <h3>Перебіг ремонту</h3>
                <dl>
                {d.clientName && mode !== "client" && <><dt>Клієнт</dt><dd>{d.clientName}{d.clientPhone && <a className="job-detail-phone num" href={`tel:${d.clientPhone}`}><Phone size={15} aria-hidden="true" />{d.clientPhone}</a>}</dd></>}
                {d.assignedMasterName && mode !== "client" && <><dt>Майстер</dt><dd>{d.assignedMasterName}</dd></>}
                {mode !== "client" && d.intakeAge && <><dt>Від приймання</dt><dd><IntakeAgeChip age={d.intakeAge} /></dd></>}
                {mode !== "client" && d.receivedAt && <><dt>Прийнято в сервісі</dt><dd><time dateTime={d.receivedAt}>{formatDateTime(d.receivedAt)}</time></dd></>}
                {mode !== "client" && (d.benchStartedAt || (d.status !== "pool" && d.status !== "received")) && (
                    <><dt>Початок діагностики</dt><dd>{d.benchStartedAt ? <time dateTime={d.benchStartedAt}>{formatDateTime(d.benchStartedAt)}</time> : "Не зафіксовано"}</dd></>
                )}
                {mode !== "client" && d.assignedMaster && <><dt>Початок роботи</dt><dd>{startedAt ? <>{formatDateTime(startedAt)}{active && <span className="mute"> · {timeAgo(startedAt)}</span>}</> : "Майстра призначено, роботу ще не почато"}</dd></>}
                <dt>Терміновість</dt><dd>{URGENCY_LABELS[d.urgency]}{d.slaDueAt ? <span className="mute"> · до {formatDateTime(d.slaDueAt)}</span> : null}</dd>
                <dt>Створено</dt><dd>{formatDateTime(d.createdAt)}</dd>
                </dl>
            </section>
            </div>
            {d.repairWriteup && (
                <section className="sub col" style={{ padding: 18, gap: 10 }} aria-label="Звіт про ремонт">
                    <div className="row wrapf" style={{ justifyContent: "space-between", gap: 8 }}>
                        <h3>Звіт про ремонт</h3>
                        {onReview && <button type="button" className="btn g s" onClick={onReview}>Відкрити звіт</button>}
                    </div>
                    <ul className="col" style={{ gap: 6, listStyle: "none", padding: 0, margin: 0 }}>
                        {d.repairWriteup.lines.map((line, index) => (
                            <li key={index} className="row wrapf" style={{ justifyContent: "space-between", gap: 8 }}>
                                <span><span className="mute">{line.kind === "work" ? "Робота" : "Запчастина"} · </span>{line.title}</span>
                                <span className="num">{line.qty} × {formatKop(line.unitPriceKop)}</span>
                            </li>
                        ))}
                    </ul>
                    {d.repairWriteup.discountKop > 0 && <span className="mute">Знижка: {formatKop(d.repairWriteup.discountKop)}</span>}
                    <strong className="num">Разом: {formatKop(d.repairWriteup.totalKop)}</strong>
                    {d.repairWriteup.consentChannel && <span className="mute">Нову суму погоджено {d.repairWriteup.consentChannel === "phone" ? "по телефону" : "особисто"}</span>}
                </section>
            )}
            {d.payableKop !== undefined && <p className="num"><strong>До сплати: {formatKop(d.payableKop)}</strong></p>}
            {d.quote && (
                <div className="sub" style={{ padding: 18 }}>
                    <div className="row"><h3>Кошторис v{d.quote.version}</h3>{(d.quote.approved || d.quote.approvedVersion === d.quote.version) && <span className="chip ok">погоджено</span>}<span className="sp mute" style={{ fontSize: 13 }}>діє до {formatDateTime(d.quote.validUntil)}</span></div>
                    <ul className="col" style={{ gap: 6, marginTop: 12, fontSize: 14 }}>
                        {d.quote.lines.map((l, i) => <li key={i} className="row"><span>{l.label} <span className="mute" style={{ fontSize: 12 }}>{QUOTE_LINE_LABELS[l.kind]}</span></span><span className="sp num">{l.quantity} × {formatKop(l.unitKop)}</span></li>)}
                    </ul>
                    {d.quote.discountKop > 0 && <p className="mute num" style={{ textAlign: "right", fontSize: 13, marginTop: 8 }}>Знижка {d.quote.discountPercent}%: −{formatKop(d.quote.discountKop)}</p>}
                    <p className="num" style={{ textAlign: "right", fontFamily: "var(--fh)", fontSize: 22, marginTop: 6 }}>{formatKop(d.quote.totalKop)}</p>
                    {d.quote.clientNote && <p className="mute" style={{ fontSize: 13, marginTop: 8 }}>Для клієнта: {d.quote.clientNote}</p>}
                </div>
            )}
        </>
    );
}

function History({ d, canNote, onNoted }: { d: Detail; canNote: boolean; onNoted: () => void }) {
    const toast = useToast();
    const [text, setText] = useState("");
    const [pending, setPending] = useState(false);

    async function add(e: React.FormEvent) {
        e.preventDefault();
        if (text.trim().length < 3) return;
        setPending(true);
        const res = await api(`/api/jobs/${d.id}/notes`, { method: "POST", body: { text: text.trim() } });
        setPending(false);
        if (!res.ok) return toast.bad(res.data.message ?? "Не вдалося додати нотатку.");
        setText("");
        toast.ok("Нотатку додано");
        onNoted();
    }

    return (
        <>
            {canNote && (
                <form onSubmit={add} className="col" style={{ gap: 8 }}>
                    <label htmlFor="note" className="sr">Внутрішня нотатка</label>
                    <textarea id="note" className="in" rows={2} placeholder="Внутрішня нотатка (клієнт її не бачить)…" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} />
                    <div><button type="submit" className="btn s g" disabled={pending || text.trim().length < 3}><MessageSquare size={15} aria-hidden="true" /> Додати нотатку</button></div>
                </form>
            )}
            <div className="tl">
                {[...d.timeline].reverse().map((t, i) => (
                    <div key={i}>
                        <span className={`n${t.kind === "note" ? " note" : ""}`} aria-hidden="true" />
                        <div>
                            <p>{t.text ?? t.label}</p>
                            <small>{formatDateTime(t.at)}{t.byName ? ` · ${t.byName}` : ""}{t.kind === "note" ? " · нотатка" : ""}</small>
                        </div>
                    </div>
                ))}
            </div>
        </>
    );
}

function ClientHistory({ jobId }: { jobId: string }) {
    const { result } = useApi<{ sameClient: Related[]; sameDevice: Related[] }>(`/api/jobs/${jobId}/related`);
    if (!result) return <Skeleton h={70} count={3} />;
    if (!result.ok) return <p role="alert" style={{ color: "var(--bad)" }}>{result.data.message ?? "Не вдалося завантажити історію."}</p>;
    const block = (title: string, items: Related[], empty: string) => (
        <section className="col" style={{ gap: 10 }}>
            <h3>{title}</h3>
            {items.length === 0 ? <p className="mute" style={{ fontSize: 14 }}>{empty}</p> : items.map((j) => (
                <a key={j.id} href={`?job=${j.id}`} className="sub row" style={{ padding: "10px 14px", gap: 12 }}>
                    <b style={{ fontFamily: "var(--fh)", fontSize: 13 }}>{j.number}</b>
                    <span style={{ fontSize: 14 }}>{[j.device.brand, j.device.model].filter(Boolean).join(" ") || "—"}</span>
                    <span className="sp mute" style={{ fontSize: 12.5 }}>{j.cancelled ? "Скасовано" : j.statusLabel} · {timeAgo(j.createdAt)}{j.totalKop ? ` · ${formatKop(j.totalKop)}` : ""}</span>
                </a>
            ))}
        </section>
    );
    return (
        <>
            {block("Інші заявки цього клієнта", result.data.sameClient, "Це перше звернення клієнта.")}
            {block("Історія цього апарата (за серійним номером)", result.data.sameDevice, "Серійний номер не вказано або апарат у сервісі вперше.")}
        </>
    );
}

