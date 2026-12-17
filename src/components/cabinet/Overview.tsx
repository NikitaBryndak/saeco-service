"use client";

import Link from "next/link";
import { ArrowRight, CircleCheck, Hand, Inbox, Plus } from "lucide-react";
import { useApi } from "@/lib/use-api";
import { api } from "@/lib/client-api";
import { formatKop } from "@/shared/money";
import { formatHours, plural, timeAgo } from "@/lib/format";
import { Empty, Kpi, PageHeader, Skeleton, Stepper, StatusChip } from "@/components/cabinet/ui";
import { useToast } from "@/components/cabinet/Toasts";
import type { ListItem } from "@/components/cabinet/types";
import type { JobStats, MasterLoad } from "@/lib/repair/stats";
import { useRouter } from "next/navigation";
import { useState } from "react";

const today = () => new Date().toLocaleDateString("uk-UA", { timeZone: "Europe/Kyiv", weekday: "long", day: "numeric", month: "long" });

function JobRow({ job, base }: { job: ListItem; base: string }) {
    const device = [job.device.brand, job.device.model].filter(Boolean).join(" ") || "Пристрій не вказано";
    return (
        <Link href={`${base}?job=${job.id}`} className="sub row" style={{ padding: "12px 14px", gap: 12 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
                <div className="row wrapf" style={{ gap: 8 }}>
                    <b style={{ fontFamily: "var(--fh)", fontSize: 13 }}>{job.number}</b>
                    {job.overdue && <span className="chip bad">Прострочено</span>}
                    {job.urgency === "urgent" && !job.overdue && <span className="chip ac">Терміново</span>}
                </div>
                <div className="nw" style={{ overflow: "hidden", textOverflow: "ellipsis", fontWeight: 700, marginTop: 4 }}>{device}</div>
                <div className="mute" style={{ fontSize: 13 }}>{job.next.label} · {timeAgo(job.updatedAt)}</div>
            </div>
            <ArrowRight size={16} className="mute" aria-hidden="true" />
        </Link>
    );
}

function JobList({ url, base, empty, h = 70 }: { url: string; base: string; empty: string; h?: number }) {
    const { result } = useApi<{ items: ListItem[]; total: number }>(url);
    if (!result) return <Skeleton h={h} count={3} />;
    if (!result.ok) return <p role="alert" style={{ color: "var(--bad)" }}>{result.data.message ?? "Не вдалося завантажити."}</p>;
    if (result.data.items.length === 0) return <Empty icon={<CircleCheck size={24} aria-hidden="true" />} title="Усе чисто">{empty}</Empty>;
    return <div className="col" style={{ gap: 8 }}>{result.data.items.map((j) => <JobRow key={j.id} job={j} base={base} />)}</div>;
}

function Section({ title, href, linkLabel, children }: { title: string; href?: string; linkLabel?: string; children: React.ReactNode }) {
    return (
        <section className="card p col" style={{ gap: 14 }}>
            <div className="row"><h2>{title}</h2>{href && <Link href={href} className="sp mute" style={{ fontSize: 13, textDecoration: "underline" }}>{linkLabel ?? "Усі"}</Link>}</div>
            {children}
        </section>
    );
}

function Workload({ items }: { items: MasterLoad[] }) {
    if (items.length === 0) return <Empty icon={<Inbox size={24} aria-hidden="true" />} title="Майстрів немає">Додайте майстрів у розділі «Користувачі».</Empty>;
    return (
        <ul className="col" style={{ gap: 14 }} aria-label="Завантаження майстрів">
            {items.map((m) => {
                const pct = Math.min(100, Math.round((m.active / m.limit) * 100));
                return (
                    <li key={m.phoneNumber} className="col" style={{ gap: 6 }}>
                        <div className="row"><b style={{ fontSize: 14 }}>{m.name}</b><span className="sp mute num" style={{ fontSize: 13 }}>{m.active} / {m.limit}{m.urgent ? ` · термінових ${m.urgent}` : ""}</span></div>
                        <div className={`pg${pct >= 100 ? " b" : pct >= 75 ? " w" : ""}`} role="progressbar" aria-valuenow={m.active} aria-valuemin={0} aria-valuemax={m.limit} aria-label={`${m.name}: ${m.active} з ${m.limit}`}><i style={{ width: `${pct}%` }} /></div>
                        {m.oldestHours !== null && m.active > 0 && <span className="mute" style={{ fontSize: 12.5 }}>найдовше без руху: {formatHours(m.oldestHours)}</span>}
                    </li>
                );
            })}
        </ul>
    );
}

export function ManagerOverview({ isAdmin }: { isAdmin: boolean }) {
    const stats = useApi<JobStats>("/api/jobs/stats");
    const load = useApi<{ items: MasterLoad[] }>("/api/jobs/workload");
    const s = stats.result?.ok ? stats.result.data : null;
    const base = "/dashboard/front";
    return (
        <>
            <PageHeader title="Огляд" lead="Що потребує уваги просто зараз." meta={[today(), isAdmin ? "Адміністратор" : "Менеджер"]} photo="/image/machine.jpg" actions={<Link className="btn" href={`${base}?tab=action`}>До заявок <ArrowRight size={16} aria-hidden="true" /></Link>} />
            {!s ? <Skeleton h={96} /> : (
                <div className="kpis" style={{ ["--n" as string]: 6 }}>
                    <Kpi label="Нові заявки" value={s.byStatus.pool} tone={s.byStatus.pool > 0 ? "hot" : undefined} hint="чекають прийому" href={`${base}?status=pool`} />
                    <Kpi label="Потрібна ваша дія" value={s.ball.manager} hint={s.oldestHours.manager !== null ? `найстаріша ${formatHours(s.oldestHours.manager)}` : "усе виконано"} href={`${base}?tab=action`} />
                    <Kpi label="Без майстра" value={s.unassigned} tone={s.unassigned > 0 ? "warn" : undefined} hint="у черзі майстерні" href={`${base}?tab=unassigned`} />
                    <Kpi label="Рішення клієнта" value={s.ball.client} hint={s.followUp ? `нагадати: ${s.followUp}` : "вчасно"} href={`${base}?tab=followup`} />
                    <Kpi label="Прострочено" value={s.overdue} tone={s.overdue > 0 ? "hot" : undefined} hint="за терміном" href={`${base}?tab=overdue`} />
                    <Kpi label="Термінові" value={s.urgent} hint="у роботі" href={`${base}?tab=urgent`} />
                </div>
            )}
            <div className="split">
                <div className="col" style={{ gap: 20 }}>
                    <Section title="Потрібна ваша дія" href={`${base}?tab=action`}><JobList url="/api/jobs?focus=action&scope=open&sort=urgent&limit=6" base={base} empty="Нові заявки та рішення з'являтимуться тут." /></Section>
                    <Section title="Чекають відповіді клієнта" href={`${base}?tab=followup`} linkLabel="Усі"><JobList url="/api/jobs?focus=followup&scope=open&sort=oldest&limit=4" base={base} h={60} empty="Усі кошториси погоджені вчасно." /></Section>
                </div>
                <div className="col" style={{ gap: 20 }}>
                    <Section title="Завантаження майстрів">{load.result?.ok ? <Workload items={load.result.data.items} /> : <Skeleton h={44} count={3} />}</Section>
                    {s && (
                        <Section title="Останні 7 днів">
                            <dl className="dl" style={{ gridTemplateColumns: "1fr auto" }}>
                                <dt>Нових заявок</dt><dd className="num">{s.createdLast7d}</dd>
                                <dt>Готово до видачі</dt><dd className="num">{s.readyLast7d}</dd>
                                <dt>Середній час до готовності</dt><dd className="num">{formatHours(s.avgHoursToReady)}</dd>
                                <dt>У роботі на суму</dt><dd className="num">{formatKop(s.pipelineKop)}</dd>
                                <dt>Скасовано (всього)</dt><dd className="num">{s.cancelled}</dd>
                            </dl>
                        </Section>
                    )}
                </div>
            </div>
        </>
    );
}

export function MasterOverview() {
    const router = useRouter();
    const toast = useToast();
    const stats = useApi<JobStats>("/api/jobs/stats");
    const [busy, setBusy] = useState(false);
    const s = stats.result?.ok ? stats.result.data : null;
    const base = "/dashboard/workshop";
    const pct = s?.mine ? Math.min(100, Math.round((s.mine.active / s.mine.limit) * 100)) : 0;

    async function claim() {
        setBusy(true);
        const res = await api<{ id: string; number: string }>("/api/jobs/claim-next", { method: "POST", body: {} });
        setBusy(false);
        if (res.ok) { toast.ok(`Взято ${res.data.number}`); router.push(`${base}?job=${res.data.id}`); } else toast.bad(res.data.message ?? "Не вдалося взяти заявку.");
    }

    return (
        <>
            <PageHeader title="Огляд" lead="Ваші заявки на сьогодні та вільні апарати в черзі." meta={[today(), "Майстер"]} photo="/image/home-background.jpg" actions={<button type="button" className="btn" disabled={busy} onClick={claim}><Hand size={17} aria-hidden="true" /> {busy ? "Шукаємо…" : "Взяти наступну"}</button>} />
            {!s ? <Skeleton h={96} /> : (
                <div className="kpis" style={{ ["--n" as string]: 5 }}>
                    <Kpi label="У роботі" value={s.mine ? `${s.mine.active} / ${s.mine.limit}` : "—"} hint={<span className={`pg${pct >= 100 ? " b" : pct >= 75 ? " w" : ""}`} style={{ display: "block", width: 120, marginTop: 6 }}><i style={{ width: `${pct}%` }} /></span>} />
                    <Kpi label="Мій хід" value={s.ball.workshop} href={`${base}?tab=action`} hint="чекають на вас" />
                    <Kpi label="У черзі" value={s.unassigned} tone={s.unassigned > 0 ? "warn" : undefined} href={`${base}?tab=unassigned`} hint="вільні апарати" />
                    <Kpi label="Термінові" value={s.urgent} href={`${base}?tab=urgent`} hint="спочатку їх" />
                    <Kpi label="Прострочено" value={s.overdue} tone={s.overdue > 0 ? "hot" : undefined} href={`${base}?tab=action`} hint="за терміном" />
                </div>
            )}
            <div className="split" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)" }}>
                <Section title="Мій хід" href={`${base}?tab=action`}><JobList url="/api/jobs?focus=action&scope=open&sort=urgent&limit=6" base={base} empty="Усе зроблено. Візьміть наступну заявку з черги." /></Section>
                <Section title="Вільні в черзі" href={`${base}?tab=unassigned`}><JobList url="/api/jobs?focus=unassigned&scope=open&sort=urgent&limit=6" base={base} empty="Черга порожня." /></Section>
            </div>
        </>
    );
}

export function ClientOverview() {
    const { result } = useApi<{ items: ListItem[]; total: number }>("/api/jobs?scope=open&sort=urgent&limit=20");
    const base = "/dashboard/orders";
    return (
        <>
            <PageHeader title="Мій кабінет" lead="Стежте за ремонтом і погоджуйте кошториси онлайн." meta={[today()]} photo="/image/geminis.jpg" actions={<a className="btn" href="/request"><Plus size={17} aria-hidden="true" /> Нова заявка</a>} />
            {!result && <Skeleton h={150} count={2} />}
            {result && !result.ok && <p role="alert" style={{ color: "var(--bad)" }}>{result.data.message ?? "Не вдалося завантажити замовлення."}</p>}
            {result?.ok && result.data.items.length === 0 && (
                <div className="card"><Empty icon={<Inbox size={26} aria-hidden="true" />} title="Активних замовлень немає">Якщо з кавомашиною щось не так — залиште заявку, і ми зв&apos;яжемося з вами.</Empty></div>
            )}
            {result?.ok && result.data.items.map((j) => (
                <Link key={j.id} href={`${base}?job=${j.id}`} className="card p col" style={{ gap: 16 }}>
                    <div className="row wrapf" style={{ gap: 10 }}>
                        <h2>{[j.device.brand, j.device.model].filter(Boolean).join(" ") || "Кавомашина"}</h2>
                        <span className="mute">{j.number}</span>
                        <span className="sp"><StatusChip status={j.status} label={j.statusLabel} cancelled={j.cancelled} /></span>
                    </div>
                    <Stepper status={j.status} cancelled={j.cancelled} />
                    <div className="row wrapf" style={{ gap: 12 }}>
                        <span className="soft">{j.next.ball === "client" ? <b style={{ color: "var(--acx)" }}>{j.next.label}</b> : j.next.label}</span>
                        {j.totalKop !== null && <span className="mute num">{formatKop(j.totalKop)}</span>}
                        <span className="sp mute" style={{ fontSize: 13 }}>оновлено {timeAgo(j.updatedAt)}</span>
                    </div>
                </Link>
            ))}
            {result?.ok && result.data.total > 0 && <p className="mute" style={{ fontSize: 13 }}>Усього відкритих: {result.data.total} {plural(result.data.total, ["замовлення", "замовлення", "замовлень"])}.</p>}
        </>
    );
}

export function SystemOverview() {
    const users = useApi<{ total: number; items: Array<{ active: boolean; pendingActivation: boolean }> }>("/api/admin/users?limit=100");
    const audit = useApi<{ items: Array<{ eventId: string; action: string; userName: string; userPhone: string; createdAt: string }> }>("/api/admin/audit-log?limit=6");
    const u = users.result?.ok ? users.result.data : null;
    return (
        <div className="split" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)" }}>
            <Section title="Користувачі" href="/dashboard/admin/users" linkLabel="Керувати">
                {!u ? <Skeleton h={40} count={2} /> : (
                    <dl className="dl" style={{ gridTemplateColumns: "1fr auto" }}>
                        <dt>Усього</dt><dd className="num">{u.total}</dd>
                        <dt>Очікують активації</dt><dd className="num">{u.items.filter((x) => x.pendingActivation).length}</dd>
                        <dt>Вимкнені</dt><dd className="num">{u.items.filter((x) => !x.active).length}</dd>
                    </dl>
                )}
            </Section>
            <Section title="Останні дії" href="/dashboard/admin/audit-log" linkLabel="Журнал">
                {!audit.result ? <Skeleton h={30} count={4} /> : audit.result.ok ? (
                    <ul className="col" style={{ gap: 8 }}>
                        {audit.result.data.items.map((a) => <li key={a.eventId} className="row" style={{ fontSize: 14 }}><span>{a.action}</span><span className="mute">{a.userName || a.userPhone}</span><span className="sp mute" style={{ fontSize: 12.5 }}>{timeAgo(a.createdAt)}</span></li>)}
                    </ul>
                ) : <p role="alert" style={{ color: "var(--bad)" }}>Не вдалося завантажити журнал.</p>}
            </Section>
        </div>
    );
}
