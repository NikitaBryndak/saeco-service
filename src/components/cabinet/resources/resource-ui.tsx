"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { api, type ApiResult } from "@/lib/client-api";
import { useToast } from "@/components/cabinet/Toasts";
import { Skeleton } from "@/components/cabinet/ui";
import styles from "./Resources.module.css";

export const formText = (f: FormData, key: string) => String(f.get(key) ?? "");
export const focusHeading = (heading: HTMLHeadingElement | null) => heading?.focus();

export function useResourceMutation() {
    const toast = useToast();
    const live = useRef(false);
    const [busy, setBusy] = useState(false);
    async function write(url: string, method: "POST" | "PATCH", body: unknown, success: string) {
        if (live.current) return false;
        live.current = true;
        setBusy(true);
        try {
            const result = await api(url, { method, body });
            if (result.ok) toast.ok(success);
            else toast.bad(result.data.message ?? "Не вдалося зберегти зміни.");
            return result.ok;
        } finally {
            live.current = false;
            setBusy(false);
        }
    }
    return { write, busy };
}

export function Field({ label, name, value, max, type = "text", min, step, required = true, long = false }: {
    label: string; name: string; value?: string | number; max?: number; type?: string;
    min?: string | number; step?: string; required?: boolean; long?: boolean;
}) {
    const id = useId();
    return <div className={`fld${long ? " f2" : ""}`}>
        <label htmlFor={id}>{label}</label>
        {long ? <textarea id={id} name={name} defaultValue={value} className="in" rows={2} maxLength={max} required={required} /> :
            <input id={id} name={name} type={type} defaultValue={value} className="in" min={min} max={type === "number" ? max : undefined} step={step} maxLength={type === "number" ? undefined : max} required={required} />}
    </div>;
}

export function ResourceFormEnd({ label, busy, onCancel }: { label: string; busy: boolean; onCancel: () => void }) {
    return <div className="row wrapf f2"><button className="btn" type="submit" disabled={busy}>{label}</button><button type="button" className="btn g" onClick={onCancel} disabled={busy}>Скасувати</button></div>;
}

export function ResourceResponse({ result, reload, children }: { result: ApiResult<unknown> | null; reload: () => void; children: ReactNode }) {
    if (!result) return <div role="status" aria-label="Завантаження"><Skeleton count={3} h={50} /></div>;
    if (!result.ok) return <div className="row wrapf" role="alert"><p className={styles.alert}>{result.data.message ?? "Не вдалося завантажити дані."}</p><button className="btn s g" type="button" onClick={reload}>Повторити</button></div>;
    return children;
}

export function HistoryNav({ before, next, setPages }: { before: string | undefined; next: string | undefined; setPages: React.Dispatch<React.SetStateAction<string[]>> }) {
    if (!before && !next) return null;
    return <div className="row wrapf">
        <button type="button" className="btn s g" disabled={!before} onClick={() => setPages((p) => p.slice(0, -1))}>Новіші записи</button>
        <button type="button" className="btn s g" disabled={!next} onClick={() => { if (next) setPages((p) => [...p, next]); }}>Старіші записи</button>
    </div>;
}
