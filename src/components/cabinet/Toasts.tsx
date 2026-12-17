"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";

interface Toast { id: number; kind: "ok" | "bad"; text: string }
interface ToastApi { ok: (text: string) => void; bad: (text: string) => void }

const Ctx = createContext<ToastApi>({ ok: () => {}, bad: () => {} });
export const useToast = (): ToastApi => useContext(Ctx);

/** Short confirmations and errors in the corner. Announced politely to screen readers; each fades after a few seconds. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
    const [toasts, setToasts] = useState<Toast[]>([]);
    const seq = useRef(0);
    const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

    useEffect(() => {
        const live = timers.current;
        return () => live.forEach(clearTimeout);
    }, []);

    const push = useCallback((kind: Toast["kind"], text: string) => {
        const id = ++seq.current;
        setToasts((t) => [...t.slice(-3), { id, kind, text }]);
        const timer = setTimeout(() => {
            timers.current.delete(timer);
            setToasts((t) => t.filter((x) => x.id !== id));
        }, kind === "bad" ? 7000 : 4000);
        timers.current.add(timer);
    }, []);

    const api = useMemo<ToastApi>(() => ({ ok: (t) => push("ok", t), bad: (t) => push("bad", t) }), [push]);

    return (
        <Ctx.Provider value={api}>
            {children}
            <div className="toasts" aria-live="polite" role="status">
                {toasts.map((t) => (
                    <div key={t.id} className={`toast ${t.kind}`}>
                        {t.kind === "ok" ? <CircleCheck size={18} aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
                        <span>{t.text}</span>
                    </div>
                ))}
            </div>
        </Ctx.Provider>
    );
}
