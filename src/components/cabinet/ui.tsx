import Image from "next/image";
import type { ReactNode } from "react";
import { STATUS_CHIP } from "@/lib/repair/presentation";
import { CLIENT_STEPS, STATUS_LABELS, type RepairStatus } from "@/config/repair";
import { clientStepIndex } from "@/lib/repair/flow";
import { initials } from "@/lib/format";

/** Cabinet page header: a topic photo band with the title, a plain meta line (no chips above titles) and the page's main actions. */
export function PageHeader({ title, lead, meta, actions, photo = "/image/home-background.jpg", position = "50% 40%" }: { title: string; lead?: ReactNode; meta?: ReactNode[]; actions?: ReactNode; photo?: string; position?: string }) {
    return (
        <div className="ph">
            <div className="bg">
                <Image src={photo} alt="" fill sizes="(max-width: 860px) 100vw, 1200px" style={{ objectPosition: position }} />
            </div>
            <div className="pin">
                <div>
                    <h1>{title}</h1>
                    {lead && <p>{lead}</p>}
                    {meta && meta.length > 0 && <div className="hmeta">{meta.map((m, i) => <span key={i}>{m}</span>)}</div>}
                </div>
                {actions && <div className="acts">{actions}</div>}
            </div>
        </div>
    );
}

export function StatusChip({ status, label, cancelled }: { status: RepairStatus; label?: string; cancelled?: boolean }) {
    const kind = cancelled ? "bad" : STATUS_CHIP[status];
    return (
        <span className={`chip ${kind}`.trim()}>
            <span className="dot8" aria-hidden="true" />
            {label ?? (cancelled ? "Скасовано" : STATUS_LABELS[status])}
        </span>
    );
}

export function Avatar({ name, small }: { name: string; small?: boolean }) {
    return <span className={`av${small ? " s" : ""}`} aria-hidden="true">{initials(name)}</span>;
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
    return (
        <div className="empty">
            <span className="ico" aria-hidden="true">{icon}</span>
            <h3>{title}</h3>
            {children && <p>{children}</p>}
        </div>
    );
}

export function Skeleton({ h = 64, count = 1 }: { h?: number; count?: number }) {
    return <div className="col" style={{ gap: 10 }} aria-hidden="true">{Array.from({ length: count }, (_, i) => <div key={i} className="skel" style={{ height: h }} />)}</div>;
}

/** The five-step progress bar a client sees. */
export function Stepper({ status, cancelled }: { status: RepairStatus; cancelled?: boolean }) {
    const now = clientStepIndex(status);
    const finished = status === "ready" || status === "paid" || status === "closed";
    return (
        <div className="stp" style={{ ["--n" as string]: CLIENT_STEPS.length }} role="list" aria-label="Етапи ремонту">
            {CLIENT_STEPS.map((label, i) => {
                const state = cancelled ? "" : i < now || (finished && i === now) ? "done" : i === now ? "now" : "";
                return <div key={label} className={state} role="listitem" aria-current={state === "now" ? "step" : undefined}>{label}</div>;
            })}
        </div>
    );
}

export function Kpi({ label, value, hint, tone, onClick, href }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "hot" | "warn"; onClick?: () => void; href?: string }) {
    const inner = (
        <>
            <small>{label}</small>
            <b>{value}</b>
            {hint && <em>{hint}</em>}
        </>
    );
    const cls = `kpi${tone ? ` ${tone}` : ""}`;
    if (href) return <a className={cls} href={href}>{inner}</a>;
    if (onClick) return <button type="button" className={cls} onClick={onClick}>{inner}</button>;
    return <div className={cls}>{inner}</div>;
}
