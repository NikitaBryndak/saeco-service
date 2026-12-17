"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { api } from "@/lib/client-api";
import { safeCallback } from "@/lib/safe-redirect";

const Err = ({ text }: { text: string | null }) => (text ? <p role="alert" style={{ color: "var(--bad)", fontSize: 14 }}>{text}</p> : null);

export function LoginForm() {
    const router = useRouter();
    const params = useSearchParams();
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setPending(true);
        setError(null);
        const res = await signIn("credentials", { phoneNumber: data.get("phoneNumber"), password: data.get("password"), redirect: false });
        setPending(false);
        if (res?.ok) {
            router.push(safeCallback(params.get("callbackUrl")));
            router.refresh();
        } else setError("Невірний телефон або пароль, або забагато спроб. Спробуйте пізніше.");
    }

    return (
        <form onSubmit={onSubmit} className="card p col" style={{ gap: 18 }}>
            <div className="fld"><label htmlFor="phoneNumber">Телефон</label><input id="phoneNumber" name="phoneNumber" type="tel" required autoComplete="username" inputMode="tel" className="in" placeholder="068 907 00 70" /></div>
            <div className="fld"><label htmlFor="password">Пароль</label><input id="password" name="password" type="password" required autoComplete="current-password" className="in" /></div>
            <Err text={error} />
            <button type="submit" disabled={pending} className="btn">{pending ? "Входимо…" : "Увійти"}</button>
            <p className="mute" style={{ fontSize: 14 }}>Немає акаунта? <Link href="/register" style={{ textDecoration: "underline", color: "var(--ink)" }}>Зареєструватися</Link></p>
        </form>
    );
}

export function RegisterForm() {
    const router = useRouter();
    const [step, setStep] = useState<"phone" | "code" | "password">("phone");
    const [phone, setPhone] = useState("");
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function run(fn: () => Promise<{ ok: boolean; message?: string }>, next: typeof step | "done") {
        setPending(true);
        setError(null);
        const r = await fn();
        setPending(false);
        if (!r.ok) return setError(r.message ?? "Щось пішло не так.");
        if (next === "done") router.push("/login");
        else setStep(next);
    }

    const sendCode = (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const value = String(new FormData(e.currentTarget).get("phoneNumber") ?? "");
        setPhone(value);
        run(async () => {
            const res = await api("/api/auth/send-otp", { method: "POST", body: { phoneNumber: value, purpose: "register" } });
            return { ok: res.ok, message: res.data.message };
        }, "code");
    };
    const verify = (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const otp = String(new FormData(e.currentTarget).get("otp") ?? "");
        run(async () => {
            const res = await api("/api/auth/verify-otp", { method: "POST", body: { phoneNumber: phone, otp, purpose: "register" } });
            return { ok: res.ok, message: res.data.message };
        }, "password");
    };
    const create = (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        run(async () => {
            const res = await api("/api/auth/register", { method: "POST", body: { phoneNumber: phone, name: data.get("name") || undefined, password: data.get("password") } });
            return { ok: res.ok, message: res.data.message };
        }, "done");
    };

    return (
        <div className="col" style={{ gap: 18 }}>
            {step === "phone" && (
                <form onSubmit={sendCode} className="card p col" style={{ gap: 18 }}>
                    <div className="fld"><label htmlFor="phoneNumber">Телефон</label><input id="phoneNumber" name="phoneNumber" type="tel" required autoComplete="tel" inputMode="tel" className="in" placeholder="068 907 00 70" /></div>
                    <Err text={error} />
                    <button type="submit" disabled={pending} className="btn">Отримати код</button>
                </form>
            )}
            {step === "code" && (
                <form onSubmit={verify} className="card p col" style={{ gap: 18 }}>
                    <p className="mute" style={{ fontSize: 14 }}>Якщо номер можна підтвердити, ми надіслали SMS з кодом на {phone}.</p>
                    <div className="fld"><label htmlFor="otp">Код із SMS</label><input id="otp" name="otp" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="in" /></div>
                    <Err text={error} />
                    <div className="row">
                        <button type="submit" disabled={pending} className="btn">Підтвердити</button>
                        <button type="button" onClick={() => { setStep("phone"); setError(null); }} className="btn g">Інший номер</button>
                    </div>
                </form>
            )}
            {step === "password" && (
                <form onSubmit={create} className="card p col" style={{ gap: 18 }}>
                    <div className="fld"><label htmlFor="name">Ім&apos;я</label><input id="name" name="name" autoComplete="name" className="in" /></div>
                    <div className="fld"><label htmlFor="password">Пароль (від 8 символів)</label><input id="password" name="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" className="in" /></div>
                    <Err text={error} />
                    <button type="submit" disabled={pending} className="btn">Створити акаунт</button>
                </form>
            )}
        </div>
    );
}

export function ActivateForm() {
    const router = useRouter();
    const token = useSearchParams().get("token") ?? "";
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        setPending(true);
        setError(null);
        const res = await api("/api/auth/activate", { method: "POST", body: { token, password: new FormData(e.currentTarget).get("password") } });
        setPending(false);
        if (res.ok) router.push("/login");
        else setError(res.data.message ?? "Не вдалося задати пароль.");
    }

    return (
        <form onSubmit={onSubmit} className="card p col" style={{ gap: 18 }}>
            <div className="fld"><label htmlFor="password">Новий пароль (від 8 символів)</label><input id="password" name="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" className="in" /></div>
            <Err text={error} />
            <button type="submit" disabled={pending || !token} className="btn">Задати пароль</button>
        </form>
    );
}
