"use client";

import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { useApi } from "@/lib/use-api";
import { api } from "@/lib/client-api";
import { SYSTEM_ROLE_SEEDS } from "@/config/access";
import { timeAgo } from "@/lib/format";
import { Avatar, Empty, PageHeader, Skeleton } from "@/components/cabinet/ui";
import { useToast } from "@/components/cabinet/Toasts";

interface UserRow { phoneNumber: string; name: string; role: string; active: boolean; pendingActivation: boolean; createdAt: string }

export default function UsersAdmin({ self }: { self: string }) {
    const toast = useToast();
    const [role, setRole] = useState("");
    const [q, setQ] = useState("");
    const [creating, setCreating] = useState(false);
    const params = new URLSearchParams({ limit: "100" });
    if (role) params.set("role", role);
    if (q.trim()) params.set("q", q.trim());
    const { result, reload } = useApi<{ items: UserRow[]; total: number }>(`/api/admin/users?${params}`);
    const items = result?.ok ? result.data.items : [];

    async function create(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const res = await api<{ activation: { sent: boolean; link: string | null } }>("/api/admin/users", { method: "POST", body: { name: f.get("name"), phoneNumber: f.get("phoneNumber"), role: f.get("role") } });
        if (!res.ok) return toast.bad(res.data.message ?? "Не вдалося створити користувача.");
        if (res.data.activation.sent) toast.ok("Користувача створено. SMS з посиланням для входу надіслано.");
        else toast.bad(`SMS не надіслано. Передайте посилання вручну: ${res.data.activation.link}`);
        setCreating(false);
        reload();
    }

    async function patch(phone: string, body: { role?: string; active?: boolean }, ok: string) {
        const res = await api(`/api/admin/users/${encodeURIComponent(phone)}`, { method: "PATCH", body });
        if (res.ok) toast.ok(ok); else toast.bad(res.data.message ?? "Не вдалося зберегти зміни.");
        reload();
    }

    return (
        <>
            <PageHeader title="Користувачі" lead="Співробітники та клієнти. Нових людей запрошуємо SMS-посиланням — пароль вони задають самі." meta={result?.ok ? [`Усього: ${result.data.total}`] : undefined} photo="/image/tea.jpg" position="50% 60%" actions={<button type="button" className="btn" onClick={() => setCreating((v) => !v)} aria-expanded={creating}><Plus size={17} aria-hidden="true" /> Додати</button>} />
            {creating && (
                <form onSubmit={create} className="card p frm" aria-label="Новий користувач">
                    <div className="fld"><label htmlFor="u-name">Ім&apos;я</label><input id="u-name" name="name" required className="in" /></div>
                    <div className="fld"><label htmlFor="u-phone">Телефон</label><input id="u-phone" name="phoneNumber" type="tel" required className="in" placeholder="068 907 00 70" /></div>
                    <div className="fld"><label htmlFor="u-role">Роль</label><select id="u-role" name="role" className="in" defaultValue="master">{Object.entries(SYSTEM_ROLE_SEEDS).map(([slug, r]) => <option key={slug} value={slug}>{r.name}</option>)}</select></div>
                    <div className="row" style={{ alignSelf: "end" }}><button type="submit" className="btn">Створити й надіслати SMS</button><button type="button" className="btn g" onClick={() => setCreating(false)}>Скасувати</button></div>
                </form>
            )}
            <div className="row wrapf" style={{ gap: 10 }}>
                <div className="tabs" role="tablist" aria-label="Фільтр за роллю">
                    <button type="button" role="tab" aria-selected={role === ""} className={`tab${role === "" ? " on" : ""}`} onClick={() => setRole("")}>Усі</button>
                    {Object.entries(SYSTEM_ROLE_SEEDS).map(([slug, r]) => <button key={slug} type="button" role="tab" aria-selected={role === slug} className={`tab${role === slug ? " on" : ""}`} onClick={() => setRole(slug)}>{r.name}</button>)}
                </div>
                <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 320 }} className="sp">
                    <Search size={16} aria-hidden="true" style={{ position: "absolute", left: 14, top: 14, color: "var(--mute)" }} />
                    <input aria-label="Пошук користувачів" className="in s" style={{ paddingLeft: 38 }} placeholder="Ім'я або телефон" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
            </div>
            <div className="card p0">
                {!result && <div style={{ padding: 18 }}><Skeleton h={52} count={5} /></div>}
                {result && !result.ok && <p role="alert" style={{ padding: 22, color: "var(--bad)" }}>{result.data.message ?? "Не вдалося завантажити користувачів."}</p>}
                {result?.ok && items.length === 0 && <Empty icon={<Search size={24} aria-hidden="true" />} title="Нікого не знайдено">Змініть фільтр або пошуковий запит.</Empty>}
                {items.length > 0 && (
                    <div className="tscroll">
                        <table className="tbl">
                            <thead><tr><th>Користувач</th><th>Роль</th><th>Статус</th><th>Створено</th><th><span className="sr">Дії</span></th></tr></thead>
                            <tbody>
                                {items.map((u) => (
                                    <tr key={u.phoneNumber}>
                                        <td><div className="row"><Avatar name={u.name} /><div><b>{u.name}</b><div className="mute" style={{ fontSize: 13 }}>{u.phoneNumber}</div></div></div></td>
                                        <td>
                                            <select aria-label={`Роль: ${u.name}`} className="in s" style={{ minWidth: 150 }} value={u.role} disabled={u.phoneNumber === self} onChange={(e) => patch(u.phoneNumber, { role: e.target.value }, "Роль змінено")}>
                                                {Object.entries(SYSTEM_ROLE_SEEDS).map(([slug, r]) => <option key={slug} value={slug}>{r.name}</option>)}
                                                {!(u.role in SYSTEM_ROLE_SEEDS) && <option value={u.role}>{u.role}</option>}
                                            </select>
                                        </td>
                                        <td>{!u.active ? <span className="chip bad">Вимкнено</span> : u.pendingActivation ? <span className="chip warn">Очікує активації</span> : <span className="chip ok">Активний</span>}</td>
                                        <td className="mute nw">{timeAgo(u.createdAt)}</td>
                                        <td style={{ textAlign: "right" }}><button type="button" className={`btn s ${u.active ? "d" : "g"}`} disabled={u.phoneNumber === self} onClick={() => patch(u.phoneNumber, { active: !u.active }, u.active ? "Доступ вимкнено" : "Доступ увімкнено")}>{u.active ? "Вимкнути" : "Увімкнути"}</button></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </>
    );
}
