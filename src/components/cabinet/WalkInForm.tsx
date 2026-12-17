"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { createWalkIn, prepareWalkIn, uploadIntakePhoto, WalkInPayloadChangedError, type SavedWalkIn, type WalkInAttempt } from "@/components/cabinet/walk-in-client";
import { ACCESSORIES, ACCESSORY_LABELS, FAULT_CATEGORIES, FAULT_LABELS, KNOWN_BRANDS, URGENCIES, URGENCY_LABELS } from "@/config/repair";
import { useToast } from "@/components/cabinet/Toasts";

type PhotoState = { status: "missing" } | { status: "uploading" } | { status: "failed"; file: File; message: string; uncertain: boolean } | { status: "uploaded" };

/** Manager registers a customer who came in or phoned. The job starts as "received" with the intake data filled in. */
export default function WalkInForm({ onCreated, onClose }: { onCreated: (id: string) => void; onClose: () => void }) {
    const toast = useToast();
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [unconfirmed, setUnconfirmed] = useState(false);
    const [acc, setAcc] = useState<string[]>([]);
    const [saved, setSaved] = useState<Pick<SavedWalkIn, "id" | "number"> | null>(null);
    const [photo, setPhoto] = useState<PhotoState>({ status: "missing" });
    const attempt = useRef<WalkInAttempt>(undefined);
    const submitting = useRef(false);
    const uploading = useRef(false);
    const exiting = useRef(false);
    const intakeForm = useRef<HTMLFormElement>(null);
    const clientName = useRef<HTMLInputElement>(null);
    const camera = useRef<HTMLInputElement>(null);
    const picker = useRef<HTMLInputElement>(null);
    const title = useRef<HTMLHeadingElement>(null);
    const photoStatus = useRef<HTMLParagraphElement>(null);
    const photoError = useRef<HTMLParagraphElement>(null);
    const finishButton = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!saved) return;
        if (photo.status === "missing") title.current?.focus();
        if (photo.status === "uploading") photoStatus.current?.focus();
        if (photo.status === "failed") photoError.current?.focus();
        if (photo.status === "uploaded") finishButton.current?.focus();
    }, [saved, photo]);

    function submit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        if (submitting.current) return;
        try {
            void sendIntake(prepareWalkIn(new FormData(e.currentTarget), acc, attempt.current));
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
            // Only a known pre-write validation error on the first request allows corrections with a fresh key.
            // A rejection on a later try cannot rule out a prior successful write.
            if (!retrying && res.status === 400 && (res.data?.field || res.data?.code === "invalid_phone")) {
                attempt.current = undefined;
                return setError(res.data?.message ?? "Перевірте дані заявки.");
            }
            setUnconfirmed(true);
            return setError(res.data?.message ?? "Не вдалося підтвердити створення заявки.");
        }
        toast.ok(`Заявку ${res.data.number} прийнято`);
        if (res.data.activation?.requested && !res.data.activation.sent) toast.bad(res.data.activation.error ?? "SMS для кабінету не надіслано.");
        attempt.current = undefined;
        if (next.body.source === "phone") onCreated(res.data.id);
        else setSaved({ id: res.data.id, number: res.data.number });
    }

    function retryOriginal() {
        if (attempt.current) void sendIntake(attempt.current);
    }

    function startAnother() {
        if (submitting.current || !attempt.current) return;
        if (!window.confirm("Попередню заявку вже могло бути створено. Не реєструйте той самий апарат повторно. Почати іншу заявку?")) return;
        attempt.current = undefined;
        intakeForm.current?.reset();
        setAcc([]);
        setUnconfirmed(false);
        setError(null);
        clientName.current?.focus();
    }

    async function sendPhoto(file: File) {
        if (!saved || uploading.current || exiting.current || photo.status === "uploaded") return;
        uploading.current = true;
        setPhoto({ status: "uploading" });
        const result = await uploadIntakePhoto(saved.id, file);
        setPhoto(result.ok ? { status: "uploaded" } : {
            status: "failed", file, message: result.message,
            uncertain: result.uncertain === true || (photo.status === "failed" && photo.uncertain),
        });
        uploading.current = false;
    }

    function pickPhoto(event: React.ChangeEvent<HTMLInputElement>) {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void sendPhoto(file);
    }

    function closeUnsaved() {
        if (!submitting.current && !attempt.current) onClose();
    }

    function finish() {
        if (!saved || uploading.current || exiting.current) return;
        exiting.current = true;
        onCreated(saved.id);
    }

    function keepPhotoFocus(event: React.KeyboardEvent<HTMLElement>) {
        if (!saved || event.key !== "Tab") return;
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
        if (!buttons.length) {
            event.preventDefault();
            return;
        }
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (event.shiftKey && (event.target === first || event.target === title.current || event.target === photoError.current)) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && event.target === last) {
            event.preventDefault();
            first.focus();
        }
    }

    const photoBusy = photo.status === "uploading";
    return (
        <>
            <div className="overlay" onClick={saved ? undefined : closeUnsaved} aria-hidden="true" />
            <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="walk-in-title" onKeyDown={keepPhotoFocus}>
                <header>
                    <h2 id="walk-in-title" ref={title} tabIndex={-1} style={{ fontSize: 22 }}>{saved ? `Заявку ${saved.number} збережено` : "Нова заявка"}</h2>
                    {!saved && <button type="button" className="ib sp" aria-label="Закрити" disabled={pending || unconfirmed} onClick={closeUnsaved}><X size={18} aria-hidden="true" /></button>}
                </header>
                {saved ? (
                    <div className="body col" style={{ gap: 16 }}>
                        <h3>Фото апарата при прийманні</h3>
                        <p>Фото доступне лише працівникам сервісу.</p>
                        <p role="status" ref={photoStatus} tabIndex={-1}>
                            {photo.status === "missing" && "Фото ще не додано."}
                            {photo.status === "uploading" && "Завантажуємо фото…"}
                            {photo.status === "uploaded" && "Фото додано до заявки."}
                        </p>
                        {photo.status === "failed" && (
                            <p role="alert" tabIndex={-1} ref={photoError} style={{ color: "var(--bad)" }}>
                                {photo.message} Заявку вже збережено.{" "}
                                {photo.uncertain
                                    ? "Фото вже могло бути додано. Перевірте вкладення в заявці перед повторним завантаженням, щоб уникнути дубліката."
                                    : "Можна повторити завантаження, вибрати інше фото або перейти до заявки."}
                            </p>
                        )}
                        {photo.status !== "uploaded" && (
                            <div className="row wrapf" style={{ gap: 12 }}>
                                {photo.status === "failed" && <button type="button" className="btn" onClick={() => void sendPhoto(photo.file)}>Повторити завантаження фото</button>}
                                <button type="button" className="btn" disabled={photoBusy} onClick={() => camera.current?.click()}><Camera size={18} aria-hidden="true" /> Зробити фото</button>
                                <button type="button" className="btn g" disabled={photoBusy} onClick={() => picker.current?.click()}>Вибрати файл</button>
                                <input ref={camera} type="file" accept="image/*" capture="environment" hidden disabled={photoBusy} onChange={pickPhoto} />
                                <input ref={picker} type="file" accept="image/*" hidden disabled={photoBusy} onChange={pickPhoto} />
                            </div>
                        )}
                        <div className="row wrapf">
                            <button type="button" className={photo.status === "uploaded" ? "btn" : "btn g"} ref={finishButton} disabled={photoBusy} onClick={finish}>
                                {photo.status === "missing" ? "Продовжити без фото" : "Відкрити заявку"}
                            </button>
                        </div>
                    </div>
                ) : <form ref={intakeForm} onSubmit={submit} className="body" style={{ gap: 16 }}>
                    <div className="frm" inert={pending}>
                        <div className="fld"><label htmlFor="w-name">Ім&apos;я клієнта</label><input ref={clientName} id="w-name" name="name" required className="in" autoComplete="off" /></div>
                        <div className="fld"><label htmlFor="w-phone">Телефон</label><input id="w-phone" name="phoneNumber" type="tel" required className="in" placeholder="068 907 00 70" /></div>
                        <div className="fld"><label htmlFor="w-brand">Марка</label><input id="w-brand" name="brand" required className="in" list="w-brands" /><datalist id="w-brands">{KNOWN_BRANDS.map((b) => <option key={b} value={b} />)}</datalist></div>
                        <div className="fld"><label htmlFor="w-model">Модель</label><input id="w-model" name="model" className="in" /></div>
                        <div className="fld"><label htmlFor="w-serial">Серійний номер</label><input id="w-serial" name="serial" className="in" /><span className="hint">За ним ми знайдемо історію апарата</span></div>
                        <div className="fld"><label htmlFor="w-fault">Несправність</label><select id="w-fault" name="faultCategory" className="in" defaultValue=""><option value="">Не вказано</option>{FAULT_CATEGORIES.map((c) => <option key={c} value={c}>{FAULT_LABELS[c]}</option>)}</select></div>
                        <div className="fld f2"><label htmlFor="w-desc">Що сталося</label><textarea id="w-desc" name="description" required rows={3} className="in" /></div>
                        <div className="fld f2">
                            <label>Залишено з апаратом</label>
                            <div className="row wrapf" style={{ gap: "8px 18px" }}>{ACCESSORIES.map((a) => <label key={a} className="chk"><input type="checkbox" checked={acc.includes(a)} onChange={(e) => setAcc((p) => (e.target.checked ? [...p, a] : p.filter((x) => x !== a)))} /> {ACCESSORY_LABELS[a]}</label>)}</div>
                        </div>
                        <div className="fld"><label htmlFor="w-urgency">Терміновість</label><select id="w-urgency" name="urgency" className="in" defaultValue="normal">{URGENCIES.map((u) => <option key={u} value={u}>{URGENCY_LABELS[u]}</option>)}</select></div>
                        <div className="fld"><label htmlFor="w-source">Звернення</label><select id="w-source" name="source" className="in" defaultValue="walk_in"><option value="walk_in">Прийшов особисто</option><option value="phone">Дзвінок</option></select></div>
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
                    <div className="row"><button type="submit" className={unconfirmed ? "btn g" : "btn"} disabled={pending}>{pending ? "Створюємо…" : unconfirmed ? "Повторити з поточними даними" : "Прийняти апарат"}</button>{!unconfirmed && <button type="button" className="btn g" disabled={pending} onClick={closeUnsaved}>Скасувати</button>}</div>
                </form>}
            </aside>
        </>
    );
}
