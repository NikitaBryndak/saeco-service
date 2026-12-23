import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Shell from "@/components/public/Shell";
import TrackActions from "@/components/public/TrackActions";
import { Stepper, StatusChip } from "@/components/cabinet/ui";
import { getTrackView, RepairError } from "@/lib/repair/service";
import { formatKop } from "@/shared/money";
import { FAULT_LABELS, QUOTE_LINE_LABELS, URGENCY_LABELS, type FaultCategory } from "@/config/repair";
import { formatDateTime } from "@/lib/client-api";
import { timeAgo } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Стан ремонту | KFix Service", robots: { index: false, follow: false } };

export default async function TrackPage({ params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    let view: Awaited<ReturnType<typeof getTrackView>>;
    try {
        view = await getTrackView(token);
    } catch (error) {
        if (error instanceof RepairError && error.status === 404) notFound();
        throw error;
    }
    const device = [view.device.brand, view.device.model].filter(Boolean).join(" ") || "Кавомашина";
    const canDecide = view.actions.includes("approve_quote") && view.quote;
    const pickupAmount = view.status === "ready" && !view.cancelled ? view.payableKop ?? (view.quote?.approved ? view.quote.totalKop : undefined) : undefined;

    return (
        <Shell title={`Заявка ${view.number}`} subtitle={device} photo="/image/machine.jpg" position="50% 30%">
            <section className="card p col" style={{ gap: 18 }} aria-labelledby="state-title">
                <div className="row wrapf">
                    <h2 id="state-title">Поточний стан</h2>
                    <span className="sp"><StatusChip status={view.status} label={view.statusLabel} cancelled={!!view.cancelled} /></span>
                </div>
                <Stepper status={view.status} cancelled={!!view.cancelled} />
                <p className="mute" style={{ fontSize: 14 }}>
                    {URGENCY_LABELS[view.urgency]}{view.faultCategory ? ` · ${FAULT_LABELS[view.faultCategory as FaultCategory] ?? view.faultCategory}` : ""} · оновлено {timeAgo(view.updatedAt)}
                </p>
            </section>

            {pickupAmount !== undefined && (
                <section className="card p col" style={{ gap: 8 }} aria-labelledby="pickup-title">
                    <h2 id="pickup-title">Готово до видачі</h2>
                    <p>До сплати <strong className="num">{formatKop(pickupAmount)}</strong></p>
                    <p className="mute">Зв’яжіться із сервісом, щоб узгодити видачу апарата.</p>
                </section>
            )}

            {view.quote && (
                <section className="card p col" style={{ gap: 12 }} aria-labelledby="quote-title">
                    <h2 id="quote-title">Кошторис (версія {view.quote.version})</h2>
                    <div className="tscroll">
                        <table className="tbl">
                            <tbody>
                                {view.quote.lines.map((l, i) => (
                                    <tr key={i}>
                                        <td>{l.label} <span className="mute" style={{ fontSize: 12 }}>{QUOTE_LINE_LABELS[l.kind]}</span></td>
                                        <td className="mute num nw" style={{ textAlign: "right" }}>{l.quantity} × {formatKop(l.unitKop)}</td>
                                        <td className="num nw" style={{ textAlign: "right", fontWeight: 800 }}>{formatKop(l.quantity * l.unitKop)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {view.quote.discountKop > 0 && <p className="mute num" style={{ textAlign: "right", fontSize: 14 }}>Знижка {view.quote.discountPercent}%: −{formatKop(view.quote.discountKop)}</p>}
                    <p className="num" style={{ textAlign: "right", fontFamily: "var(--fh)", fontSize: 28 }}>{formatKop(view.quote.totalKop)}</p>
                    {view.quote.clientNote && <p className="sub" style={{ padding: "12px 14px", fontSize: 14 }}>{view.quote.clientNote}</p>}
                    <p className="mute" style={{ fontSize: 13 }}>Діє до {formatDateTime(view.quote.validUntil)}</p>
                    {view.quote.approved && <p style={{ color: "var(--ok)", fontWeight: 800 }}>Кошторис погоджено</p>}
                    {canDecide && <TrackActions token={token} version={view.quote.version} />}
                </section>
            )}

            <section className="card p col" style={{ gap: 14 }} aria-labelledby="timeline-title">
                <h2 id="timeline-title">Історія</h2>
                <div className="tl">
                    {[...view.timeline].reverse().map((t, i) => (
                        <div key={i}><span className="n" aria-hidden="true" /><div><p>{t.label}</p><small>{formatDateTime(t.at)}</small></div></div>
                    ))}
                </div>
            </section>
        </Shell>
    );
}
