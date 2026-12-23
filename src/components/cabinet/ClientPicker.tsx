"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Search, UserPlus } from "lucide-react";
import { useApi } from "@/lib/use-api";
import { api } from "@/lib/client-api";
import { Avatar, Skeleton } from "@/components/cabinet/ui";
import { useToast } from "@/components/cabinet/Toasts";
import type { Client } from "@/lib/clients/service";

/** A typed query pre-fills the new-client form: digits are a phone, words are first and last name. */
function prefill(query: string) {
    if (/^[\d\s()+-]+$/.test(query)) return { firstName: "", lastName: "", phoneNumber: query };
    const [firstName = "", ...rest] = query.split(/\s+/);
    return { firstName, lastName: rest.join(" "), phoneNumber: "" };
}

/** The first step of every sale or service: find the client, and register one only after the search. */
export default function ClientPicker({ onPick }: { onPick: (client: Client) => void }) {
    const toast = useToast();
    const [q, setQ] = useState("");
    const [query, setQuery] = useState("");
    const [adding, setAdding] = useState(false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        const timer = setTimeout(() => setQuery(q.trim()), 250);
        return () => clearTimeout(timer);
    }, [q]);
    const { result, reload } = useApi<{ items: Client[]; total: number }>(`/api/clients?${new URLSearchParams({ q: query })}`);
    const items = result?.ok ? result.data.items : [];
    const initial = prefill(query);

    async function create(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setPending(true);
        setError(null);
        const res = await api<Client & { existing: boolean }>("/api/clients", {
            method: "POST",
            body: { firstName: f.get("firstName"), lastName: f.get("lastName"), phoneNumber: f.get("phoneNumber") },
        });
        setPending(false);
        if (!res.ok) return setError(res.data.message ?? "Не вдалося зберегти клієнта.");
        toast.ok(res.data.existing ? `Цей номер уже записаний: ${res.data.name}` : "Клієнта додано");
        setAdding(false);
        reload();
        onPick({ name: res.data.name, phoneNumber: res.data.phoneNumber });
    }

    if (adding) {
        return (
            <form onSubmit={create} className="card p frm" aria-label="Новий клієнт">
                <div className="fld"><label htmlFor="c-first">Ім&apos;я</label><input id="c-first" name="firstName" required className="in" defaultValue={initial.firstName} autoComplete="off" autoFocus /></div>
                <div className="fld"><label htmlFor="c-last">Прізвище</label><input id="c-last" name="lastName" required className="in" defaultValue={initial.lastName} autoComplete="off" /></div>
                <div className="fld f2"><label htmlFor="c-phone">Телефон</label><input id="c-phone" name="phoneNumber" type="tel" required className="in" defaultValue={initial.phoneNumber} placeholder="068 907 00 70" autoComplete="off" /></div>
                {error && <p role="alert" className="f2" style={{ color: "var(--bad)", fontSize: 14 }}>{error}</p>}
                <div className="row wrapf f2"><button type="submit" className="btn" disabled={pending}>{pending ? "Зберігаємо…" : "Зберегти клієнта"}</button><button type="button" className="btn g" onClick={() => setAdding(false)} disabled={pending}>Назад до пошуку</button></div>
            </form>
        );
    }

    return (
        <div className="col" style={{ gap: 10 }}>
            <div style={{ position: "relative" }}>
                <Search size={16} aria-hidden="true" style={{ position: "absolute", left: 14, top: 14, color: "var(--mute)" }} />
                <input type="search" aria-label="Пошук клієнта" className="in s" style={{ paddingLeft: 38 }} placeholder="Телефон, прізвище або ім'я" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" autoFocus />
            </div>
            {!result && <Skeleton h={52} count={3} />}
            {result && !result.ok && <p role="alert" style={{ color: "var(--bad)", fontSize: 14 }}>{result.data.message ?? "Не вдалося знайти клієнта."}</p>}
            {items.map((c) => (
                <button key={c.phoneNumber} type="button" className="card row" style={{ gap: 12, padding: 12, textAlign: "left", cursor: "pointer" }} onClick={() => onPick(c)}>
                    <Avatar name={c.name} />
                    <span className="col" style={{ minWidth: 0 }}><b>{c.name}</b><span className="mute">{c.phoneNumber}</span></span>
                    <ChevronRight size={16} aria-hidden="true" className="sp" />
                </button>
            ))}
            {result?.ok && result.data.total > items.length && <p className="mute" style={{ fontSize: 13 }}>Показано {items.length} з {result.data.total}. Уточніть пошук.</p>}
            {result?.ok && query && items.length === 0 && <p role="status">Клієнта не знайдено. Спочатку додайте його.</p>}
            {result?.ok && query && <div><button type="button" className={items.length ? "btn g" : "btn"} onClick={() => { setError(null); setAdding(true); }}><UserPlus size={17} aria-hidden="true" /> Додати клієнта</button></div>}
        </div>
    );
}
