"use client";

import { useState } from "react";
import { api } from "@/lib/client-api";
import { useApi } from "@/lib/use-api";

const labels = {
    unsent: "SMS ще не передано.",
    sending: "Результат надсилання ще не підтверджено. Якщо стан не змінюється, зателефонуйте клієнту.",
    submitted: "SMS передано оператору. Доставку не підтверджено.",
    mock: "Локальна перевірка: SMS клієнту не надсилали.",
    failed: "Не вдалося передати SMS. Можна повторити спробу або зателефонувати клієнту.",
};
type State = { status: keyof typeof labels; at: string | null; attempts: number; canSend: boolean };

export default function ReadySms({ jobId }: { jobId: string }) {
    const url = `/api/books/jobs/${jobId}/ready-sms`;
    const { result, reload } = useApi<State>(url);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const state = result?.ok ? result.data : null;

    async function send() {
        setBusy(true);
        setError("");
        const res = await api<State>(url, { method: "POST" });
        if (!res.ok) setError(res.data.message ?? "Не вдалося надіслати повідомлення.");
        reload();
        setBusy(false);
    }

    return <section className="col" aria-label="Повідомлення про готовність" style={{ gap: 8 }}>
        <p role="status">{state ? labels[state.status] : result ? "Стан SMS недоступний. Зателефонуйте клієнту." : "Перевіряємо стан SMS…"}</p>
        {state?.at && <time dateTime={state.at} className="mute">Остання спроба: {new Date(state.at).toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" })} · Київ</time>}
        {error && <p role="alert" className="bad">{error}</p>}
        {state?.canSend && (state.status === "unsent" || state.status === "failed") && <div><button className="btn g s" type="button" disabled={busy} onClick={send}>{busy ? "Передаємо SMS…" : state.status === "failed" ? "Повторити SMS" : "Надіслати SMS"}</button></div>}
        {state?.status === "sending" && <div><button className="btn g s" type="button" onClick={reload}>Оновити стан SMS</button></div>}
    </section>;
}
