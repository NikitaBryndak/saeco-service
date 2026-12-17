"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { timeAgo } from "@/lib/format";
import { api } from "@/lib/client-api";
import { useApi } from "@/lib/use-api";

interface Item { id: string; message: string; linkPath: string | null; read: boolean; createdAt: string }

export default function NotificationsBell() {
    const [open, setOpen] = useState(false);
    const { result, reload } = useApi<{ unread: number; items: Item[] }>("/api/notifications");
    const unread = result?.ok ? result.data.unread : 0;
    const items = result?.ok ? result.data.items : [];

    useEffect(() => {
        const t = setInterval(reload, 60_000);
        return () => clearInterval(t);
    }, [reload]);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open]);

    async function markAll() {
        await api("/api/notifications/read", { method: "POST", body: {} });
        reload();
    }

    return (
        <div style={{ position: "relative" }}>
            <button type="button" className="ib" onClick={() => { setOpen((v) => !v); if (!open) reload(); }} aria-label={`Сповіщення${unread ? `, непрочитаних: ${unread}` : ""}`} aria-expanded={open}>
                <Bell size={17} aria-hidden="true" />
                {unread > 0 && <span className="dot">{unread > 99 ? "99+" : unread}</span>}
            </button>
            {open && (
                <>
                    <button type="button" aria-label="Закрити" tabIndex={-1} onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 60, cursor: "default" }} />
                    <div className="card" style={{ position: "absolute", right: 0, top: 48, width: 340, maxWidth: "88vw", zIndex: 70, padding: 12, boxShadow: "0 20px 50px rgb(0 0 0 / .5)" }}>
                        <div className="row" style={{ padding: "2px 4px 8px" }}>
                            <h3>Сповіщення</h3>
                            {unread > 0 && <button type="button" className="sp mute" style={{ fontSize: 12.5, textDecoration: "underline" }} onClick={markAll}>Прочитати всі</button>}
                        </div>
                        <ul style={{ maxHeight: 340, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                            {items.map((n) => (
                                <li key={n.id} className="sub" style={{ padding: "10px 12px", opacity: n.read ? .6 : 1 }}>
                                    {n.linkPath ? <Link href={n.linkPath} onClick={() => setOpen(false)} style={{ fontSize: 14 }}>{n.message}</Link> : <span style={{ fontSize: 14 }}>{n.message}</span>}
                                    <div className="mute" style={{ fontSize: 12 }}>{timeAgo(n.createdAt)}</div>
                                </li>
                            ))}
                            {items.length === 0 && <li className="mute" style={{ padding: 18, textAlign: "center", fontSize: 14 }}>Немає сповіщень</li>}
                        </ul>
                    </div>
                </>
            )}
        </div>
    );
}
