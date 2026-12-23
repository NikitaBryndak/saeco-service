"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeftRight, Package } from "lucide-react";
import { Empty } from "@/components/cabinet/ui";
import { Field, formText, movementPlaces, ResourceResponse, useResourceMutation } from "@/components/cabinet/resources/resource-ui";
import styles from "@/components/cabinet/resources/Resources.module.css";
import { BooksPager } from "@/app/dashboard/books/BooksUi";
import { formatDateTime } from "@/lib/client-api";
import { placesOf } from "@/lib/resources/stock";
import { MAX_STOCK, MOVEMENT_LABELS, PLACE_LABELS, STOCK_PLACES, type CatalogItemView, type JournalMovementView, type StockPlace } from "@/lib/resources/types";
import { useApi } from "@/lib/use-api";
import { formatKop, uahToKop } from "@/shared/money";

const ROOT = "/api/resources/catalog";
const tabs = [
    ["balances", "Залишки"],
    ["receive", MOVEMENT_LABELS.receive],
    ["transfer", MOVEMENT_LABELS.transfer],
    ["writeoff", MOVEMENT_LABELS.writeoff],
    ["inventory", MOVEMENT_LABELS.inventory],
] as const;
type Operation = Exclude<(typeof tabs)[number][0], "balances">;

export default function MovementsView() {
    const [tab, setTab] = useState<(typeof tabs)[number][0]>("balances");
    const { result, reload } = useApi<{ items: CatalogItemView[] }>(`${ROOT}?archived=1`);
    const stocked = result?.ok ? result.data.items.filter((item) => item.kind !== "work" && (item.active || item.quantity)) : [];
    return <div className={styles.workspace}>
        <header className={styles.masthead}><h1>Рухи</h1><p className="mute">Надходження, переміщення, списання, інвентаризація та залишки</p></header>
        <div className="tabs" role="group" aria-label="Розділи рухів">
            {tabs.map(([key, label]) => <button key={key} type="button" className={`tab${tab === key ? " on" : ""}`} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}
        </div>
        <ResourceResponse result={result} reload={reload}>
            {tab === "balances" ? <Balances items={stocked} /> : <OperationView key={tab} kind={tab} items={stocked.filter((item) => item.active)} changed={reload} />}
        </ResourceResponse>
    </div>;
}

function Balances({ items }: { items: CatalogItemView[] }) {
    const [query, setQuery] = useState("");
    const q = query.trim().toLocaleLowerCase("uk-UA");
    const found = q ? items.filter((item) => `${item.name} ${item.code} ${item.brand ?? ""} ${item.category ?? ""}`.toLocaleLowerCase("uk-UA").includes(q)) : items;
    return <section className={styles.stack} aria-label="Залишки">
        <div className={styles.filterBar}>
            <input type="search" className="in s" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Назва, код, ТМ або категорія" aria-label="Знайти залишок" />
            <span className="mute">{found.length} позицій</span>
        </div>
        <div className="card p0">
            {found.length ? <div className="tscroll" tabIndex={0} role="region" aria-label="Таблиця залишків">
                <table className="tbl"><thead><tr><th>Позиція</th>{STOCK_PLACES.map((place) => <th key={place}>{PLACE_LABELS[place]}</th>)}<th>Резерв</th><th>Разом</th></tr></thead>
                    <tbody>{found.map((item) => {
                        const places = placesOf(item);
                        return <tr key={item.id}>
                            <td><b>{item.name}</b><br /><small className="mute">{[item.code, item.brand, item.category].filter(Boolean).join(" · ")}</small></td>
                            {STOCK_PLACES.map((place) => <td key={place} className={styles.numeral}>{places[place]}</td>)}
                            <td className={styles.numeral}>{item.reserved ?? 0}</td><td className={styles.numeral}><b>{item.quantity ?? 0}</b></td>
                        </tr>;
                    })}</tbody>
                </table>
            </div> : <Empty icon={<Package size={24} />} title="Залишків не знайдено">Позиції додають у «Складські товари».</Empty>}
        </div>
    </section>;
}

function PlaceSelect({ label, name, value, onChange }: { label: string; name: string; value: StockPlace; onChange: (place: StockPlace) => void }) {
    return <label className="fld">{label}<select className="in" name={name} value={value} onChange={(event) => onChange(event.target.value as StockPlace)}>{STOCK_PLACES.map((place) => <option key={place} value={place}>{PLACE_LABELS[place]}</option>)}</select></label>;
}

function OperationView({ kind, items, changed }: { kind: Operation; items: CatalogItemView[]; changed: () => void }) {
    const [itemId, setItemId] = useState("");
    const [from, setFrom] = useState<StockPlace>("stock");
    const [to, setTo] = useState<StockPlace>("workshop");
    const [page, setPage] = useState(1);
    const { result, reload } = useApi<{ items: JournalMovementView[]; total: number; limit: number }>(`/api/resources/movements?kind=${kind}&page=${page}`);
    const { write, busy } = useResourceMutation();
    const item = items.find((row) => row.id === itemId);
    const places = item && placesOf(item);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!item) return;
        const form = event.currentTarget;
        const fields = new FormData(form);
        const cost = formText(fields, "cost");
        const ok = await write(`${ROOT}/${item.id}/movements`, "POST", {
            kind, version: item.version, quantity: Number(fields.get("quantity")), reference: formText(fields, "reference"),
            ...(kind === "receive" ? cost && { unitCostKop: uahToKop(cost) } : { from }),
            ...(kind === "transfer" && { to }),
        }, "Рух зареєстровано.");
        if (ok) {
            // Not form.reset(): it would rewind the place selects behind React's back.
            form.querySelectorAll("input").forEach((input) => { input.value = ""; });
            setPage(1);
        }
        changed();
        reload();
    }

    return <section className={styles.stack} aria-label={MOVEMENT_LABELS[kind]}>
        <form className="card p frm" aria-label={`Нова операція: ${MOVEMENT_LABELS[kind]}`} onSubmit={submit}>
            <label className="fld f2">Позиція<select className="in" required value={itemId} onChange={(event) => setItemId(event.target.value)}>
                <option value="" disabled>Виберіть товар або запчастину</option>
                {items.map((row) => <option key={row.id} value={row.id}>{row.name} · {row.code}</option>)}
            </select></label>
            {places && <p className="mute f2">{STOCK_PLACES.map((place) => `${PLACE_LABELS[place]}: ${places[place]}`).join(" · ")}{item.reserved ? ` · Резерв: ${item.reserved}` : ""}</p>}
            {kind !== "receive" && <PlaceSelect label={kind === "inventory" ? "Де порахували" : "Звідки"} name="from" value={from} onChange={setFrom} />}
            {kind === "transfer" && <PlaceSelect label="Куди" name="to" value={to} onChange={setTo} />}
            <Field label={kind === "inventory" ? "Фактична кількість, шт." : "Кількість, шт."} name="quantity" type="number" min={kind === "inventory" ? 0 : 1} max={MAX_STOCK} step="1" />
            <Field label={kind === "writeoff" ? "Причина списання" : "Підстава: номер документа"} name="reference" max={160} />
            {kind === "receive" && <Field label="Собівартість за шт., ₴ (за наявності)" name="cost" type="number" min={0} step="0.01" max={1_000_000} required={false} />}
            {kind === "receive" && <p className="mute f2">Надходження потрапляє на склад.</p>}
            <div className="row f2"><button type="submit" className="btn" disabled={busy || !item}>Записати</button></div>
        </form>
        <ResourceResponse result={result} reload={reload}>
            <div className="card p0">
                {result?.ok && result.data.items.length ? <>
                    <div className="tscroll" tabIndex={0} role="region" aria-label="Журнал операцій">
                        <table className="tbl"><thead><tr><th>Дата й час</th><th>Позиція / підстава</th>{kind !== "receive" && <th>Місце</th>}<th>Кількість, шт.</th><th>Залишок, шт.</th>{kind === "receive" && <th>Собівартість / шт.</th>}</tr></thead>
                            <tbody>{result.data.items.map((row) => <tr key={row.id}>
                                <td className={styles.numeral}>{formatDateTime(row.createdAt)}</td>
                                <td><b>{row.itemName}</b> · {row.reference}<br /><small className="mute">{row.recordedBy}</small></td>
                                {kind !== "receive" && <td>{movementPlaces(row)}</td>}
                                <td className={styles.numeral}>{kind === "transfer" ? row.quantity : kind === "inventory" ? `${row.quantity} (${row.delta > 0 ? "+" : ""}${row.delta})` : row.delta}</td>
                                <td className={styles.numeral}>{row.balance}</td>
                                {kind === "receive" && <td className={styles.numeral}>{row.unitCostKop === undefined ? "—" : formatKop(row.unitCostKop)}</td>}
                            </tr>)}</tbody>
                        </table>
                    </div>
                    <BooksPager page={page} limit={result.data.limit} total={result.data.total} onPage={setPage} />
                </> : <Empty icon={<ArrowLeftRight size={24} />} title="Операцій ще немає">Зареєстровані операції з’являться тут.</Empty>}
            </div>
        </ResourceResponse>
    </section>;
}
