"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";
import { createWalkIn, prepareWalkIn, WalkInPayloadChangedError, type WalkInAttempt } from "@/components/cabinet/walk-in-client";
import { ACCESSORIES, ACCESSORY_LABELS, FAULT_CATEGORIES, FAULT_LABELS, KNOWN_BRANDS, URGENCIES, URGENCY_LABELS } from "@/config/repair";
import { useToast } from "@/components/cabinet/Toasts";
import CreationConditionFields from "@/components/CreationConditionFields";
import ClientPicker from "@/components/cabinet/ClientPicker";
import type { Client } from "@/lib/clients/service";

/** Choose the client, then record a phone enquiry or accept an appliance and capture its intake condition. */
export default function WalkInForm({ client: preset, onCreated, onClose }: { client?: Client; onCreated: (id: string) => void; onClose: () => void }) {
    const toast = useToast();
    const [client, setClient] = useState<Client | null>(preset ?? null);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [unconfirmed, setUnconfirmed] = useState(false);
    const [source, setSource] = useState<"walk_in" | "phone">("walk_in");
    const attempt = useRef<WalkInAttempt>(undefined);
    const submitting = useRef(false);

    function submit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        if (submitting.current) return;
        try {
            void sendIntake(prepareWalkIn(new FormData(e.currentTarget), attempt.current));
        } catch (error) {
            setError(error instanceof WalkInPayloadChangedError
                ? "Дані змінено. Повторіть початкове надсилання або почніть іншу заявку."
                : "Не вдалося підготувати надсилання. Цей браузер має підтримувати безпечне створення ключа заявки.");
        }
    }

    async function sendIntake(next: WalkInAttempt) {
        if (submitting.current) return;
        const retrying = !!attempt.current;
        attempt.current = next;
        submitting.current = true;
        setPending(true);
        setError(null);
        const res = await createWalkIn(next);
        setPending(false);
        if (!res.ok || typeof res.data?.id !== "string" || !res.data.id || typeof res.data.number !== "string" || !res.data.number) {
            submitting.current = false;
            const code = res.data?.code;
            const rejected = res.status === 413 || code === "client_not_found" || (res.status === 400 && (res.data?.field ||
                code === "invalid_phone" || code === "photo_required" || code === "empty_file" || code === "too_large" || code === "bad_type"));
            // A pre-write failure only clears the key if no earlier try might have committed.
            if (!retrying && (rejected || (res.status === 0 && code === "photo_not_prepared"))) {
                attempt.current = undefined;
                return setError(res.data?.message ?? (res.status === 413 ? "Фото завелике. Оберіть менший файл." : "Перевірте дані заявки."));
            }
            setUnconfirmed(true);
            return setError(res.data?.message ?? "Не вдалося підтвердити створення заявки.");
        }
        toast.ok(`Заявку ${res.data.number} збережено`);
        if (res.data.activation?.requested && !res.data.activation.sent) toast.bad(res.data.activation.error ?? "SMS для кабінету не надіслано.");
        attempt.current = undefined;
        onCreated(res.data.id);
    }

    function retryOriginal() {
        if (attempt.current) void sendIntake(attempt.current);
    }

    function startAnother() {
        if (submitting.current || !attempt.current) return;
        if (!window.confirm("Попередню заявку вже могло бути створено. Не реєструйте її повторно. Почати іншу заявку?")) return;
        attempt.current = undefined;
        setClient(preset ?? null);
        setSource("walk_in");
        setUnconfirmed(false);
        setError(null);
    }

    function closeUnsaved() {
        if (!submitting.current && !attempt.current) onClose();
    }

    return (
        <>
            <div className="overlay" onClick={closeUnsaved} aria-hidden="true" />
            <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="walk-in-title">
                <header>
                    <h2 id="walk-in-title" style={{ fontSize: 22 }}>Нова заявка</h2>
                    <button type="button" className="ib sp" aria-label="Закрити" disabled={pending || unconfirmed} onClick={closeUnsaved}><X size={18} aria-hidden="true" /></button>
                </header>
                {!client ? <div className="body" style={{ gap: 16 }}><p className="mute">Крок 1 з 2: знайдіть клієнта.</p><ClientPicker onPick={setClient} /></div> : <form key={client.phoneNumber} onSubmit={submit} className="body" style={{ gap: 16 }}>
                    <div className="card row wrapf" style={{ gap: 10, padding: 12 }}>
                        <div className="col" style={{ minWidth: 0 }}><b>{client.name}</b><span className="mute">{client.phoneNumber}</span></div>
                        <button type="button" className="btn g s sp" onClick={() => setClient(null)} disabled={pending || unconfirmed}>Змінити клієнта</button>
                    </div>
                    <div className="seg" role="group" aria-label="Джерело звернення" inert={pending}>
                        <button type="button" className={source === "walk_in" ? "on" : ""} aria-pressed={source === "walk_in"} onClick={() => setSource("walk_in")} disabled={pending}>Апарат у сервісі</button>
                        <button type="button" className={source === "phone" ? "on" : ""} aria-pressed={source === "phone"} onClick={() => setSource("phone")} disabled={pending}>Дзвінок без апарата</button>
                    </div>
                    <p className="mute">{source === "walk_in" ? "Час приймання фіксується сервером і відображається за Києвом. Фото доступне лише працівникам сервісу." : "Дзвінок не фіксує фізичного приймання апарата."}</p>
                    <div className="frm" inert={pending}>
                        <input type="hidden" name="source" value={source} />
                        <input type="hidden" name="clientPhone" value={client.phoneNumber} />
                        <div className="fld"><label htmlFor="w-brand">Марка</label><input id="w-brand" name="brand" required={source === "walk_in"} className="in" list="w-brands" /><datalist id="w-brands">{KNOWN_BRANDS.map((b) => <option key={b} value={b} />)}</datalist></div>
                        <div className="fld"><label htmlFor="w-model">Модель</label><input id="w-model" name="model" className="in" /></div>
                        <div className="fld"><label htmlFor="w-serial">Серійний номер</label><input id="w-serial" name="serial" className="in" /><span className="hint">За ним ми знайдемо історію апарата</span></div>
                        <div className="fld"><label htmlFor="w-fault">Несправність</label><select id="w-fault" name="faultCategory" className="in" defaultValue=""><option value="">Не вказано</option>{FAULT_CATEGORIES.map((c) => <option key={c} value={c}>{FAULT_LABELS[c]}</option>)}</select></div>
                        <div className="fld f2"><label htmlFor="w-desc">Що сталося</label><textarea id="w-desc" name="description" required rows={3} className="in" /></div>
                        {source === "walk_in" && <fieldset className="fld f2 intake-parts">
                            <legend>Залишено з апаратом</legend>
                            <div className="row wrapf">{ACCESSORIES.map((a) => <label key={a} className="chk"><input type="checkbox" name="accessories" value={a} /> {ACCESSORY_LABELS[a]}</label>)}</div>
                        </fieldset>}
                        <CreationConditionFields photo={source === "walk_in" ? "required" : undefined} />
                        <div className="fld"><label htmlFor="w-urgency">Терміновість</label><select id="w-urgency" name="urgency" className="in" defaultValue="normal">{URGENCIES.map((u) => <option key={u} value={u}>{URGENCY_LABELS[u]}</option>)}</select></div>
                        <label className="chk f2"><input type="checkbox" name="sendActivationLink" /> Надіслати клієнту SMS для входу в кабінет</label>
                    </div>
                    {error && <p role="alert" style={{ color: "var(--bad)", fontSize: 14 }}>{error}</p>}
                    {unconfirmed && (
                        <>
                            <p role="status">Попередню заявку вже могло бути створено. Щоб перевірити результат без дублювання, повторіть надсилання початкових даних.</p>
                            <div className="row wrapf">
                                <button type="button" className="btn" disabled={pending} onClick={retryOriginal}>Повторити початкове надсилання</button>
                                <button type="button" className="btn g" disabled={pending} onClick={startAnother}>Почати іншу заявку</button>
                            </div>
                        </>
                    )}
                    <div className="row"><button type="submit" className={unconfirmed ? "btn g" : "btn"} disabled={pending}>{pending ? "Створюємо…" : unconfirmed ? "Повторити з поточними даними" : source === "phone" ? "Записати звернення" : "Прийняти апарат"}</button>{!unconfirmed && <button type="button" className="btn g" disabled={pending} onClick={closeUnsaved}>Скасувати</button>}</div>
                </form>}
            </aside>
        </>
    );
}
