"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Phone, Plus } from "lucide-react";
import { useApi } from "@/lib/use-api";
import { formatDateTime } from "@/lib/client-api";
import ClientPicker from "@/components/cabinet/ClientPicker";
import WalkInForm from "@/components/cabinet/WalkInForm";
import { Avatar, PageHeader, Skeleton, StatusChip } from "@/components/cabinet/ui";
import type { ListItem } from "@/components/cabinet/types";
import type { Client } from "@/lib/clients/service";

/** Find or register a client, then start their repair. */
export default function ClientsView() {
    const router = useRouter();
    const pathname = usePathname();
    const phone = useSearchParams().get("client");
    const [picked, setPicked] = useState<Client | null>(null);
    const [intake, setIntake] = useState(false);
    // A reload or shared link only carries the phone; the search resolves it back to the record.
    const lookup = useApi<{ items: Client[] }>(phone && picked?.phoneNumber !== phone ? `/api/clients?${new URLSearchParams({ q: phone })}` : null);
    const client = !phone ? null : picked?.phoneNumber === phone ? picked : lookup.result?.ok ? lookup.result.data.items.find((c) => c.phoneNumber === phone) ?? null : null;

    const open = (next: Client | null) => {
        setPicked(next);
        router.replace(next ? `${pathname}?${new URLSearchParams({ client: next.phoneNumber })}` : pathname, { scroll: false });
    };

    return (
        <>
            <PageHeader title="Клієнти" lead="Спочатку знайдіть клієнта або додайте нового — лише потім оформлюйте ремонт." photo="/image/geminis.jpg" />
            {!phone && <ClientPicker onPick={open} />}
            {phone && (
                <div className="col" style={{ gap: 14 }}>
                    <div><button type="button" className="btn g s" onClick={() => open(null)}><ArrowLeft size={15} aria-hidden="true" /> Інший клієнт</button></div>
                    {client ? (
                        <>
                            <div className="card p row wrapf" style={{ gap: 14 }}>
                                <Avatar name={client.name} />
                                <div className="col"><h2 style={{ fontSize: 20 }}>{client.name}</h2><a href={`tel:${client.phoneNumber}`} className="row mute" style={{ gap: 6 }}><Phone size={14} aria-hidden="true" /> {client.phoneNumber}</a></div>
                                <button type="button" className="btn sp" onClick={() => setIntake(true)}><Plus size={17} aria-hidden="true" /> Новий ремонт</button>
                            </div>
                            <ClientJobs key={client.phoneNumber} phone={client.phoneNumber} />
                        </>
                    ) : lookup.result ? <p role="alert">Клієнта з номером {phone} не знайдено.</p> : <Skeleton h={72} />}
                </div>
            )}
            {intake && client && <WalkInForm client={client} onClose={() => setIntake(false)} onCreated={(id) => router.push(`/dashboard/front?job=${id}`)} />}
        </>
    );
}

function ClientJobs({ phone }: { phone: string }) {
    const { result } = useApi<{ items: ListItem[]; total: number }>(`/api/jobs?${new URLSearchParams({ client: phone, limit: "100" })}`);
    if (!result) return <Skeleton h={52} count={3} />;
    if (!result.ok) return <p role="alert" style={{ color: "var(--bad)" }}>{result.data.message ?? "Не вдалося завантажити ремонти."}</p>;
    const { items, total } = result.data;
    return (
        <section className="col" style={{ gap: 10 }} aria-label="Ремонти клієнта">
            <h3>Ремонти · {total}</h3>
            {items.length === 0 && <p className="mute">Ще не звертався.</p>}
            {items.map((j) => (
                <Link key={j.id} href={`/dashboard/front?job=${j.id}`} className="card row wrapf" style={{ gap: 12, padding: 12 }}>
                    <b className="num">{j.number}</b>
                    <span>{[j.device.brand, j.device.model].filter(Boolean).join(" ") || "Апарат не вказано"}</span>
                    <span className="mute">{formatDateTime(j.createdAt)}</span>
                    <span className="sp"><StatusChip status={j.status} label={j.statusLabel} cancelled={j.cancelled} /></span>
                </Link>
            ))}
        </section>
    );
}
