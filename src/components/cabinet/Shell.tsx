"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { ChevronRight, ExternalLink, Gauge, LayoutGrid, LogOut, Menu, X } from "lucide-react";
import { Avatar } from "@/components/cabinet/ui";
import NotificationsBell from "@/components/cabinet/NotificationsBell";
import { ToastProvider } from "@/components/cabinet/Toasts";
import { PAGE_ICONS, activePageOf, roleLabel, type NavGroup } from "@/components/cabinet/nav";

/** Cabinet frame: grouped rail (drawer below 860px), sticky top bar with breadcrumb and bell, and the toast layer. */
export default function Shell({ user, groups, showBell, children }: { user: { name: string; role: string }; groups: NavGroup[]; showBell: boolean; children: React.ReactNode }) {
    const pathname = usePathname();
    const [open, setOpen] = useState(false);
    const [openFor, setOpenFor] = useState(pathname);
    // Close the drawer after navigating (state derived from the path, no effect needed).
    const drawer = open && openFor === pathname;
    const active = activePageOf(pathname, groups);
    const toggle = () => { setOpenFor(pathname); setOpen(!drawer); };

    return (
        <ToastProvider>
            <div className="app">
                <aside className={`rail${drawer ? " open" : ""}`} aria-label="Навігація кабінету">
                    <button type="button" className="ib rail-close" aria-label="Закрити навігацію" onClick={() => setOpen(false)}><X size={18} aria-hidden="true" /></button>
                    <Link href="/" className="brand" aria-label="KFix Service — на сайт">
                        <Image src="/image/kfix-logo.png" alt="KFix Service" fill sizes="200px" style={{ objectFit: "contain", objectPosition: "left" }} />
                    </Link>
                    <nav className="col" style={{ gap: 4 }}>
                        <Link href="/dashboard" className={`it${pathname === "/dashboard" ? " on" : ""}`} aria-current={pathname === "/dashboard" ? "page" : undefined}>
                            <Gauge size={19} aria-hidden="true" /> Огляд
                        </Link>
                    </nav>
                    {groups.map((g) => (
                        <nav key={g.slug} className="col" style={{ gap: 4 }} aria-label={g.label}>
                            <small className="grp">{g.label}</small>
                            {g.pages.map((p) => {
                                const Icon = PAGE_ICONS[p.slug] ?? LayoutGrid;
                                const on = active?.slug === p.slug;
                                return (
                                    <Link key={p.slug} href={p.href} className={`it${on ? " on" : ""}`} aria-current={on ? "page" : undefined}>
                                        <Icon size={19} aria-hidden="true" /> {p.label}
                                    </Link>
                                );
                            })}
                        </nav>
                    ))}
                    <div className="me">
                        <Avatar name={user.name} />
                        <div style={{ minWidth: 0 }}>
                            <b className="nw" style={{ overflow: "hidden", textOverflow: "ellipsis", display: "block" }}>{user.name}</b>
                            <small>{roleLabel(user.role)}</small>
                        </div>
                        <button type="button" aria-label="Вийти" title="Вийти" onClick={() => signOut({ callbackUrl: "/" })}><LogOut size={17} aria-hidden="true" /></button>
                    </div>
                </aside>
                <button type="button" className={`scrim${drawer ? " open" : ""}`} aria-label="Закрити меню" tabIndex={drawer ? 0 : -1} onClick={() => setOpen(false)} />

                <div className="mn">
                    <div className="top">
                        <button type="button" className="ib burger" aria-label={drawer ? "Закрити меню" : "Відкрити меню"} aria-expanded={drawer} onClick={toggle}>
                            {drawer ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
                        </button>
                        <div className="crumbs">
                            <span>Кабінет</span>
                            {active && (<><ChevronRight size={14} aria-hidden="true" /><b>{active.label}</b></>)}
                        </div>
                        <div className="row sp">
                            <Link href="/" className="ib" aria-label="На сайт" title="На сайт"><ExternalLink size={17} aria-hidden="true" /></Link>
                            {showBell && <NotificationsBell />}
                        </div>
                    </div>
                    <main className="page">{children}</main>
                </div>
            </div>
        </ToastProvider>
    );
}
