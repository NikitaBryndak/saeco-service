"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Columns3, Hand, Inbox, List, Plus, Search } from "lucide-react";
import { useApi } from "@/lib/use-api";
import { api } from "@/lib/client-api";
import { REPAIR_STATUSES, STATUS_LABELS } from "@/config/repair";
import { STAGES } from "@/lib/repair/presentation";
import JobCard from "@/components/cabinet/JobCard";
import JobDrawer from "@/components/cabinet/JobDrawer";
import WalkInForm from "@/components/cabinet/WalkInForm";
import { Empty, PageHeader, Skeleton } from "@/components/cabinet/ui";
import { useToast } from "@/components/cabinet/Toasts";
import type { BoardMode, ListItem } from "@/components/cabinet/types";
import type { JobStats, MasterLoad } from "@/lib/repair/stats";

type TabKey = "action" | "open" | "unassigned" | "working" | "review" | "pickup" | "urgent" | "overdue" | "followup" | "archive";
interface TabDef { key: TabKey; label: string; count?: (s: JobStats, mode: BoardMode) => number | undefined; empty: string }

const TABS: Record<BoardMode, TabDef[]> = {
    front: [
        { key: "action", label: "Потрібна дія", count: (s) => s.ball.manager, empty: "Нічого не чекає на вас. Нові заявки з'являться тут." },
        { key: "open", label: "Усі відкриті", empty: "Відкритих заявок немає." },
        { key: "unassigned", label: "Без майстра", count: (s) => s.unassigned, empty: "Усі прийняті апарати вже мають майстра." },
        { key: "working", label: "У роботі", count: ({ byStatus: x }) => x.diagnosing + x.quoted + x.approved + x.in_repair + x.waiting_parts, empty: "Немає активних ремонтів." },
        { key: "review", label: "На перевірці", empty: "Немає ремонтів для перевірки." },
        { key: "pickup", label: "До видачі", count: ({ byStatus: x }) => x.ready + x.paid, empty: "Немає готових апаратів, що чекають видачі." },
        { key: "urgent", label: "Термінові", count: (s) => s.urgent, empty: "Термінових заявок немає." },
        { key: "overdue", label: "Прострочені", count: (s) => s.overdue, empty: "Прострочених заявок немає — чудово." },
        { key: "followup", label: "Чекають клієнта", count: (s) => s.followUp, empty: "Усі клієнти відповіли на кошториси вчасно." },
        { key: "archive", label: "Архів", empty: "Закритих або скасованих заявок ще немає." },
    ],
    workshop: [
        { key: "action", label: "Мій хід", count: (s) => s.ball.workshop, empty: "Усе зроблено. Візьміть наступну заявку з черги." },
        { key: "open", label: "Усі відкриті", empty: "Відкритих заявок немає." },
        { key: "unassigned", label: "Вільні в черзі", count: (s) => s.unassigned, empty: "Черга порожня." },
        { key: "urgent", label: "Термінові", count: (s) => s.urgent, empty: "Термінових заявок немає." },
        { key: "archive", label: "Архів", empty: "Завершених заявок ще немає." },
    ],
    client: [
        { key: "action", label: "Потрібне ваше рішення", empty: "Зараз від вас нічого не потрібно." },
        { key: "open", label: "Відкриті", empty: "Відкритих замовлень немає." },
        { key: "archive", label: "Архів", empty: "Завершених замовлень ще немає." },
    ],
};

const TITLES: Record<BoardMode, { title: string; lead: string; photo: string; position: string }> = {
    front: { title: "Апарати в сервісі", lead: "Приймання, завантаження майстрів, перевірка й видача.", photo: "/image/machine.jpg", position: "50% 35%" },
    workshop: { title: "Черга майстра", lead: "Ваші заявки та вільні апарати в черзі.", photo: "/image/home-background.jpg", position: "50% 45%" },
    client: { title: "Мої замовлення", lead: "Статус ремонту, кошториси та історія.", photo: "/image/geminis.jpg", position: "50% 40%" },
};

const query = (tab: TabKey): string => {
    if (tab === "action") return "focus=action&scope=open";
    if (tab === "open") return "scope=open";
    if (tab === "archive") return "scope=archive";
    return `focus=${tab}&scope=open`;
};

export default function JobsBoard({ mode, isAdmin = false, director = false }: { mode: BoardMode; isAdmin?: boolean; director?: boolean }) {
    const router = useRouter();
    const pathname = usePathname();
    const sp = useSearchParams();
    const toast = useToast();
    const tabs = mode === "front" && !director && !isAdmin ? TABS.front.filter((t) => t.key !== "review") : TABS[mode];
    const defaultTab = director ? "review" : "action";
    const tab = tabs.find((t) => t.key === sp.get("tab"))?.key ?? defaultTab;
    const view = sp.get("view") === "kanban" && tab !== "archive" ? "kanban" : "list";
    const sort = sp.get("sort") ?? (tab === "archive" || mode === "client" ? "updated" : mode === "front" ? "intake" : "urgent");
    const status = sp.get("status") ?? "";
    const master = mode === "front" ? sp.get("master") ?? "" : "";
    const jobId = sp.get("job");
    const [q, setQ] = useState(sp.get("q") ?? "");
    const [debounced, setDebounced] = useState(q);
    const [page, setPage] = useState(1);
    const [newOpen, setNewOpen] = useState(false);
    const [claiming, setClaiming] = useState(false);
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        if (mode === "client") return;
        const timer = window.setInterval(() => setNow(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, [mode]);
    const searchRef = useRef<HTMLInputElement>(null);
    const limit = view === "kanban" ? 100 : 20;

    const setParams = useCallback((patch: Record<string, string | null>) => {
        const next = new URLSearchParams(sp.toString());
        for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === "") next.delete(k);
            else next.set(k, v);
        }
        router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
    }, [sp, router, pathname]);

    useEffect(() => {
        const t = setTimeout(() => { setDebounced(q); setPage(1); }, 300);
        return () => clearTimeout(t);
    }, [q]);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const el = e.target as HTMLElement;
            if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(el.tagName) && searchRef.current) { e.preventDefault(); searchRef.current.focus(); }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const params = new URLSearchParams(query(tab));
    params.set("page", view === "kanban" ? "1" : String(page));
    params.set("limit", String(limit));
    params.set("sort", view === "kanban" ? "oldest" : sort);
    if (status) params.set("status", status);
    if (master) params.set("master", master);
    if (debounced && mode === "front") params.set("q", debounced);

    const list = useApi<{ items: ListItem[]; total: number }>(`/api/jobs?${params}`);
    const stats = useApi<JobStats>(mode === "client" ? null : "/api/jobs/stats");
    const load = useApi<{ items: MasterLoad[] }>(mode === "front" ? "/api/jobs/workload" : null);
    const items = list.result?.ok ? list.result.data.items : [];
    const total = list.result?.ok ? list.result.data.total : 0;
    const s = stats.result?.ok ? stats.result.data : null;
    const masters = load.result?.ok ? load.result.data.items : [];
    const pages = Math.max(1, Math.ceil(total / limit));
    const reloadList = list.reload, reloadStats = stats.reload, reloadLoad = load.reload;
    const changed = useCallback(() => { reloadList(); reloadStats(); reloadLoad(); }, [reloadList, reloadStats, reloadLoad]);
    const header = TITLES[mode];
    const def = tabs.find((t) => t.key === tab)!;

    async function claimNext() {
        setClaiming(true);
        const res = await api<{ id: string; number: string }>("/api/jobs/claim-next", { method: "POST", body: {} });
        setClaiming(false);
        if (res.ok) { toast.ok(`Взято ${res.data.number}`); changed(); setParams({ job: res.data.id }); }
        else toast.bad(res.data.message ?? "Не вдалося взяти заявку.");
    }

    const actions = (
        <>
            {mode === "front" && <button type="button" className="btn" onClick={() => setNewOpen(true)}><Plus size={17} aria-hidden="true" /> Нова заявка</button>}
            {mode === "workshop" && <button type="button" className="btn" disabled={claiming} onClick={claimNext}><Hand size={17} aria-hidden="true" /> {claiming ? "Шукаємо…" : "Взяти наступну"}</button>}
            {mode === "client" && <a className="btn" href="/request"><Plus size={17} aria-hidden="true" /> Нова заявка</a>}
        </>
    );
    const meta: React.ReactNode[] = [];
    if (mode === "workshop" && s?.mine) meta.push(`У роботі ${s.mine.active} з ${s.mine.limit}`);
    if (s && mode !== "client") meta.push(`Без майстра: ${s.unassigned}`);

    return (
        <>
            <PageHeader title={director ? "Перевірка ремонтів" : header.title} lead={header.lead} meta={meta} actions={actions} photo={header.photo} position={header.position} />

            <div className="col" style={{ gap: 14 }}>
                <div className="row wrapf" style={{ gap: 10 }}>
                    <div className="tabs" role="tablist" aria-label="Фільтри заявок">
                        {tabs.map((t) => {
                            const n = s && t.count ? t.count(s, mode) : undefined;
                            return <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`tab${tab === t.key ? " on" : ""}`} onClick={() => { setPage(1); setParams({ tab: t.key === defaultTab ? null : t.key, sort: null, status: null, master: null }); }}>{t.label}{n !== undefined && <small>{n}</small>}</button>;
                        })}
                    </div>
                </div>
                <div className="row wrapf" style={{ gap: 10 }}>
                    {mode === "front" && (
                        <div style={{ position: "relative", flex: "1 1 240px", maxWidth: 340 }}>
                            <Search size={16} aria-hidden="true" style={{ position: "absolute", left: 14, top: 14, color: "var(--mute)" }} />
                            <input ref={searchRef} aria-label="Пошук заявок" className="in s" style={{ paddingLeft: 38 }} placeholder="Пошук: ім'я, телефон, номер  ( / )" value={q} onChange={(e) => setQ(e.target.value)} />
                        </div>
                    )}
                    {mode === "front" && masters.length > 0 && (
                        <select aria-label="Майстер" className="in s" style={{ width: "auto", maxWidth: "100%" }} value={master} onChange={(e) => {
                            setPage(1);
                            setParams({ master: e.target.value, status: null, tab: e.target.value ? "working" : tab === defaultTab ? null : tab });
                        }}>
                            <option value="">Усі майстри</option>
                            {masters.map((m) => <option key={m.phoneNumber} value={m.phoneNumber}>{m.name} · у роботі {m.active}</option>)}
                        </select>
                    )}
                    <select aria-label="Статус" className="in s" style={{ width: "auto", minWidth: 170 }} value={status} onChange={(e) => { setPage(1); setParams({ status: e.target.value }); }}>
                        <option value="">Усі статуси</option>
                        {REPAIR_STATUSES.map((st) => <option key={st} value={st}>{STATUS_LABELS[st]}</option>)}
                    </select>
                    {view === "list" && (
                        <select aria-label="Сортування" className="in s" style={{ width: "auto", minWidth: 200 }} value={sort} onChange={(e) => setParams({ sort: e.target.value })}>
                            <option value="urgent">Спочатку термінові, довше чекають</option>
                            <option value="oldest">Найдовше без руху</option>
                            <option value="intake">За часом приймання</option>
                            <option value="updated">Нещодавно змінені</option>
                        </select>
                    )}
                    <div className="seg sp" role="group" aria-label="Вигляд">
                        <button type="button" className={view === "list" ? "on" : ""} aria-pressed={view === "list"} onClick={() => setParams({ view: null })}><List size={15} aria-hidden="true" /> Список</button>
                        {tab !== "archive" && <button type="button" className={view === "kanban" ? "on" : ""} aria-pressed={view === "kanban"} onClick={() => setParams({ view: "kanban" })}><Columns3 size={15} aria-hidden="true" /> Дошка</button>}
                    </div>
                </div>

                {list.result && !list.result.ok && <p role="alert" style={{ color: "var(--bad)" }}>{list.result.data.message ?? "Не вдалося завантажити список."}</p>}
                {!list.result && <Skeleton h={96} count={4} />}

                {list.result?.ok && items.length === 0 && (
                    <div className="card"><Empty icon={<Inbox size={26} aria-hidden="true" />} title="Тут порожньо">{def.empty}</Empty></div>
                )}

                {items.length > 0 && view === "list" && (
                    <>
                        <div className="jlist">
                            {items.map((j) => <JobCard key={j.id} job={j} mode={mode} now={now} selected={jobId === j.id} masters={masters} onOpen={() => setParams({ job: j.id })} onChanged={changed} />)}
                        </div>
                        {pages > 1 && (
                            <div className="row" style={{ justifyContent: "space-between" }}>
                                <button type="button" className="btn g s" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Назад</button>
                                <span className="mute">{page} / {pages} · {total}</span>
                                <button type="button" className="btn g s" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Далі →</button>
                            </div>
                        )}
                    </>
                )}

                {items.length > 0 && view === "kanban" && (
                    <>
                        <div className="kanban">
                            {STAGES.map((stage) => {
                                const col = items.filter((j) => stage.statuses.includes(j.status) && !j.cancelled);
                                return (
                                    <section key={stage.key} className="kcol" aria-label={stage.label}>
                                        <h3>{stage.label}<small>{col.length}</small></h3>
                                        {col.map((j) => <JobCard key={j.id} job={j} mode={mode} now={now} selected={jobId === j.id} masters={masters} onOpen={() => setParams({ job: j.id })} onChanged={changed} />)}
                                        {col.length === 0 && <p className="mute" style={{ fontSize: 13, textAlign: "center", padding: "12px 0" }}>—</p>}
                                    </section>
                                );
                            })}
                        </div>
                        {total > items.length && <p className="mute" style={{ fontSize: 13 }}>Показано {items.length} з {total}. Уточніть фільтри, щоб побачити решту.</p>}
                    </>
                )}
            </div>

            {jobId && <JobDrawer key={jobId} jobId={jobId} mode={mode} masters={masters} onClose={() => setParams({ job: null })} onChanged={changed} />}
            {newOpen && <WalkInForm onClose={() => setNewOpen(false)} onCreated={(id) => { setNewOpen(false); changed(); setParams({ job: id }); }} />}
        </>
    );
}
