"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client-api";

/** Approve / decline the current quote through the secret tracking link. */
export default function TrackActions({ token, version }: { token: string; version: number }) {
    const router = useRouter();
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [declining, setDeclining] = useState(false);
    const [reason, setReason] = useState("");

    async function decide(decision: "approve" | "decline") {
        setPending(true);
        setError(null);
        const res = await api(`/api/public/track/${token}/decision`, { method: "POST", body: { decision, version, ...(decision === "decline" && reason.trim() ? { reason: reason.trim() } : {}) } });
        setPending(false);
        if (res.ok) router.refresh();
        else setError(res.data.message ?? "Не вдалося зберегти рішення.");
    }

    return (
        <div className="col" style={{ gap: 14, marginTop: 18 }}>
            {!declining ? (
                <div className="row wrapf">
                    <button type="button" disabled={pending} onClick={() => decide("approve")} className="btn">Погодити кошторис</button>
                    <button type="button" disabled={pending} onClick={() => setDeclining(true)} className="btn o">Відхилити</button>
                </div>
            ) : (
                <div className="col" style={{ gap: 10 }}>
                    <div className="fld"><label htmlFor="reason">Причина (необов&apos;язково)</label><input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} className="in" maxLength={500} /></div>
                    <div className="row"><button type="button" disabled={pending} onClick={() => decide("decline")} className="btn d">Підтвердити відмову</button><button type="button" disabled={pending} onClick={() => setDeclining(false)} className="btn g">Назад</button></div>
                </div>
            )}
            {error && <p role="alert" style={{ color: "var(--bad)", fontSize: 14 }}>{error}</p>}
        </div>
    );
}
