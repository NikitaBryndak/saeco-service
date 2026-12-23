"use client";

import { useState, type FormEvent } from "react";
import { Coffee, Plus } from "lucide-react";
import { formatDateTime } from "@/lib/client-api";
import { useApi } from "@/lib/use-api";
import { Empty } from "@/components/cabinet/ui";
import ClientPicker from "@/components/cabinet/ClientPicker";
import type { Client } from "@/lib/clients/service";
import { formatKop, uahToKop } from "@/shared/money";
import { RENTAL_STATUS_LABELS, type RentalItemView, type RentalAgreementView, type RentalState } from "@/lib/resources/types";
import { Field, focusHeading, formText, HistoryNav, ResourceFormEnd, ResourceResponse, useResourceMutation } from "./resource-ui";
import styles from "./Resources.module.css";

const ROOT = "/api/resources/rentals";
const tone: Record<RentalState, string> = { available: "ok", rented: "info", inspection: "warn" };
const dateOnly = (value: string) => value.split("-").reverse().join(".");

export function RentalPanel() {
    const [query, setQuery] = useState("");
    const [status, setStatus] = useState("");
    const [selected, setSelected] = useState<string>();
    const [adding, setAdding] = useState(false);
    const { result, reload } = useApi<{ items: RentalItemView[] }>(ROOT);
    const items = result?.ok ? result.data.items : [];
    const machine = items.find((item) => item.id === selected);
    const q = query.trim().toLocaleLowerCase("uk-UA");
    const found = items.filter((item) => (!status || item.state === status) && (!q || `${item.code} ${item.brand} ${item.model} ${item.serial}`.toLocaleLowerCase("uk-UA").includes(q)));

    return <section className={styles.stack} aria-label="Підмінні апарати">
        <div className={styles.panelHeading}>
            <div><h2 className={styles.sectionTitle}>Підмінні апарати й договори</h2><p className="mute">Наявність, поточна видача та історія кожної машини.</p></div>
            <button type="button" className="btn s sp" aria-expanded={adding} onClick={() => setAdding(!adding)}><Plus size={16} aria-hidden="true" /> Додати кавомашину</button>
        </div>
        {adding && <MachineEditor close={() => setAdding(false)} changed={reload} />}
        <div className={styles.filterBar}>
            <input type="search" className="in s" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Код, модель або серійний номер" aria-label="Знайти підмінний апарат" />
            <select className="in s" aria-label="Стан підмінних апаратів" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Усі стани</option>{Object.entries(RENTAL_STATUS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            {result?.ok && <span className="mute">{found.length} апаратів</span>}
        </div>
        <div className={machine ? styles.split : undefined}>
        <ResourceResponse result={result} reload={reload}>
            <div>
                {!found.length ? <Empty icon={<Coffee size={24} />} title={q || status ? "Апаратів не знайдено" : "Підмінних апаратів ще немає"}>{q || status ? "Спробуйте змінити фільтри." : "Додайте кавомашину, щоб відстежувати її видачу й повернення."}</Empty> :
                    <ul className={styles.machineGrid}>{found.map((item) => <li key={item.id} className={styles.machineCard} data-selected={selected === item.id}>
                        <div className={styles.machineTop}><Coffee size={21} aria-hidden="true" /><span className={`chip ${tone[item.state]}`}>{RENTAL_STATUS_LABELS[item.state]}</span></div>
                        <div className={styles.identity}><b>{item.brand} {item.model}</b><small className="mute">{item.code} · S/N {item.serial}</small></div>
                        {item.current && <span className={styles.numeral}>Повернення до {dateOnly(item.current.dueOn)}</span>}
                        <button type="button" className={`btn s${selected === item.id ? "" : " g"}`} aria-expanded={selected === item.id} aria-label={`Картка підмінного апарата ${item.code}`} onClick={() => setSelected(selected === item.id ? undefined : item.id)}>Відкрити картку</button>
                    </li>)}</ul>}
            </div>
        </ResourceResponse>
        {machine && <aside className={styles.inspector}><MachineDetail key={machine.id} machine={machine} changed={reload} /></aside>}
        </div>
    </section>;
}

function MachineEditor({ machine, close, changed }: { machine?: RentalItemView; close: () => void; changed: () => void }) {
    const { write, busy } = useResourceMutation();
    const [snapshot] = useState(machine);
    async function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const fields = { code: formText(f, "code"), brand: formText(f, "brand"), model: formText(f, "model"), serial: formText(f, "serial"),
            condition: formText(f, "condition"), equipment: formText(f, "equipment"), needsInspection: f.has("needsInspection") };
        const ok = await write(snapshot ? `${ROOT}/${snapshot.id}` : ROOT, snapshot ? "PATCH" : "POST", snapshot ? { ...fields, version: snapshot.version } : fields, "Картку апарата збережено.");
        changed();
        if (ok) close();
    }
    const title = snapshot ? "Редагувати картку апарата" : "Новий підмінний апарат";
    return <form className="card p frm" aria-label={title} onSubmit={submit}>
        <h3 className="f2" tabIndex={-1} ref={focusHeading}>{title}</h3>
        <Field label="Інвентарний код" name="code" value={snapshot?.code} max={40} />
        <Field label="Серійний номер" name="serial" value={snapshot?.serial} max={60} />
        <Field label="Бренд" name="brand" value={snapshot?.brand} max={60} />
        <Field label="Модель" name="model" value={snapshot?.model} max={60} />
        <Field label="Стан" name="condition" value={snapshot?.condition} max={500} long />
        <Field label="Комплектність" name="equipment" value={snapshot?.equipment} max={500} long />
        <label className={`${styles.inlineField} f2`}><input name="needsInspection" type="checkbox" defaultChecked={snapshot?.state === "inspection"} /> Потребує технічного огляду (видача недоступна)</label>
        <ResourceFormEnd label="Зберегти апарат" busy={busy} onCancel={close} />
    </form>;
}

function MachineDetail({ machine, changed }: { machine: RentalItemView; changed: () => void }) {
    const [action, setAction] = useState<"edit" | "checkout" | "return" | null>(null);
    const [pages, setPages] = useState<string[]>([]);
    const before = pages.at(-1);
    const url = `${ROOT}/${machine.id}/agreements`;
    const { result, reload } = useApi<{ items: RentalAgreementView[]; nextBefore?: string }>(`${url}${before ? `?before=${before}` : ""}`);
    const close = () => setAction(null);
    function saved() {
        close();
        setPages([]);
        changed();
        reload();
    }
    return <section className={styles.stack} aria-label={`Підмінний апарат ${machine.code}`}>
        <div className="row wrapf">
            <h3 className={styles.sectionTitle} tabIndex={-1} ref={focusHeading}>{machine.code} · {machine.brand} {machine.model}</h3>
            {machine.state === "available" && <button className="btn s" type="button" aria-expanded={action === "checkout"} onClick={() => setAction(action === "checkout" ? null : "checkout")}>Оформити видачу</button>}
            {machine.current && <button className="btn s" type="button" aria-expanded={action === "return"} onClick={() => setAction(action === "return" ? null : "return")}>Прийняти повернення</button>}
            {!machine.current && <button className="btn s g" type="button" aria-expanded={action === "edit"} onClick={() => setAction(action === "edit" ? null : "edit")}>Редагувати картку</button>}
        </div>
        <div className="card p"><dl className={styles.facts}>
            <div><dt>Стан апарата</dt><dd>{machine.condition}</dd></div>
            <div><dt>Комплектність</dt><dd>{machine.equipment}</dd></div>
            <div><dt>Поточний договір</dt><dd>{machine.current ? `${machine.current.reference} · до ${dateOnly(machine.current.dueOn)}` : RENTAL_STATUS_LABELS[machine.state]}</dd></div>
        </dl></div>
        {action === "edit" && !machine.current && <MachineEditor machine={machine} close={close} changed={changed} />}
        {action === "checkout" && machine.state === "available" && <CheckoutForm url={url} machine={machine} saved={saved} reload={changed} close={close} />}
        {action === "return" && machine.current && <ReturnForm url={url} machine={machine} current={machine.current} saved={saved} reload={changed} close={close} />}
        <h3 className={styles.sectionTitle}>Договори й повернення</h3>
        <ResourceResponse result={result} reload={reload}>
            <div className="card p0">
                {result?.ok && result.data.items.length ? result.data.items.map((row) => <Agreement key={row.id} agreement={row} />) :
                    <Empty icon={<Coffee size={24} />} title="Видач ще не було">Оформлені договори та відмітки про повернення з’являться тут.</Empty>}
            </div>
            <HistoryNav before={before} next={result?.ok ? result.data.nextBefore : undefined} setPages={setPages} />
        </ResourceResponse>
    </section>;
}

type RentalFormProps = { url: string; machine: RentalItemView; saved: () => void; reload: () => void; close: () => void };

function CheckoutForm({ url, machine, saved, reload, close }: RentalFormProps) {
    const { write, busy } = useResourceMutation();
    const [snapshot] = useState(machine);
    const [client, setClient] = useState<Client | null>(null);
    async function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        if (!client) return;
        const f = new FormData(e.currentTarget);
        const repair = formText(f, "repairNumber").trim();
        const ok = await write(url, "POST", { version: snapshot.version, clientPhone: client.phoneNumber,
            ...(repair ? { repairNumber: repair } : {}), dueOn: formText(f, "dueOn"), depositKop: uahToKop(formText(f, "deposit")),
            condition: formText(f, "condition"), equipment: formText(f, "equipment"), signedRef: formText(f, "signedRef") }, "Договір зареєстровано. Апарат видано.");
        if (ok) saved(); else reload();
    }
    if (!client) {
        return <div className="card p col" style={{ gap: 10 }}>
            <h3 tabIndex={-1} ref={focusHeading}>Договір видачі · {snapshot.code}</h3>
            <p className="mute">Спочатку знайдіть клієнта, якому видаєте апарат.</p>
            <ClientPicker onPick={setClient} />
            <div><button type="button" className="btn g" onClick={close}>Скасувати</button></div>
        </div>;
    }
    return <form className="card p frm" aria-label="Договір видачі" onSubmit={submit}>
        <h3 className="f2" tabIndex={-1} ref={focusHeading}>Договір видачі · {snapshot.code}</h3>
        <p className="mute f2">Узгодьте строк і заставу. Звірте стан і комплектність та зафіксуйте підписаний договір перед видачею. Заповнення форми не бронює апарат.</p>
        <div className="row wrapf f2" style={{ gap: 10 }}>
            <div><b>{client.name}</b> <span className="mute">· {client.phoneNumber}</span></div>
            <button type="button" className="btn g s sp" onClick={() => setClient(null)} disabled={busy}>Змінити клієнта</button>
        </div>
        <Field label="Повернути до" name="dueOn" type="date" />
        <Field label="Застава, ₴ (0 — без застави)" name="deposit" type="number" min={0} step="0.01" max={1_000_000} />
        <Field label="Номер ремонту (за наявності)" name="repairNumber" max={40} required={false} />
        <Field label="Номер або посилання на підписаний договір" name="signedRef" max={120} />
        <Field label="Стан при видачі" name="condition" value={snapshot.condition} max={500} long />
        <Field label="Комплект при видачі" name="equipment" value={snapshot.equipment} max={500} long />
        <ResourceFormEnd label="Зареєструвати видачу" busy={busy} onCancel={close} />
    </form>;
}

function ReturnForm({ url, machine, current, saved, reload, close }: RentalFormProps & { current: NonNullable<RentalItemView["current"]> }) {
    const { write, busy } = useResourceMutation();
    const [snapshot] = useState({ ...machine, current });
    async function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const ok = await write(url, "PATCH", { version: snapshot.version, agreementId: snapshot.current.id, returnCondition: formText(f, "returnCondition"),
            returnEquipment: formText(f, "returnEquipment"), needsInspection: f.has("needsInspection") }, "Повернення зареєстровано.");
        if (ok) saved(); else reload();
    }
    return <form className="card p frm" aria-label="Повернення апарата" onSubmit={submit}>
        <h3 className="f2" tabIndex={-1} ref={focusHeading}>Повернення · {snapshot.current.reference}</h3>
        <p className="mute f2">Звірте фактичний стан і комплект. Позначте технічний огляд, якщо апарат ще не можна видавати повторно.</p>
        <Field label="Стан при поверненні" name="returnCondition" max={500} long />
        <Field label="Комплект при поверненні" name="returnEquipment" max={500} long />
        <label className={`${styles.inlineField} f2`}><input name="needsInspection" type="checkbox" /> Потребує технічного огляду</label>
        <ResourceFormEnd label="Зареєструвати повернення" busy={busy} onCancel={close} />
    </form>;
}

function Agreement({ agreement: row }: { agreement: RentalAgreementView }) {
    return <details className={styles.detail}>
        <summary><b>{row.reference}</b> <span className="mute">· {row.returnedAt ? "Повернено" : "Діє"} · видано {formatDateTime(row.checkedOutAt)}</span></summary>
        <dl className={styles.facts}>
            <div><dt>Отримувач</dt><dd>{row.recipient} · {row.phone}</dd></div><div><dt>Ремонт</dt><dd>{row.repairNumber ?? "Не прив’язано"}</dd></div>
            <div><dt>Строк та застава</dt><dd>До {dateOnly(row.dueOn)} · {row.depositKop ? formatKop(row.depositKop) : "Без застави"}</dd></div>
            <div><dt>Підписаний договір</dt><dd>{row.signedRef}</dd></div><div><dt>Видачу оформив(-ла)</dt><dd>{row.checkedOutBy}</dd></div>
            <div><dt>Стан і комплект при видачі</dt><dd>{row.condition}<br />{row.equipment}</dd></div>
            {row.returnedAt && <>
                <div><dt>Повернення</dt><dd>{formatDateTime(row.returnedAt)} · {row.returnedBy}</dd></div>
                <div><dt>Стан і комплект при поверненні</dt><dd>{row.returnCondition}<br />{row.returnEquipment}</dd></div>
                <div><dt>Після повернення</dt><dd>{row.needsInspection ? "На технічному огляді" : "Доступний"}</dd></div>
            </>}
        </dl>
    </details>;
}
