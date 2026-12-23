"use client";

import { useState, type FormEvent } from "react";
import { Archive, ArchiveRestore, ArrowLeftRight, Package, Pencil, Plus, Wrench } from "lucide-react";
import { KNOWN_BRANDS } from "@/config/repair";
import { formatDateTime } from "@/lib/client-api";
import { useApi } from "@/lib/use-api";
import { Empty } from "@/components/cabinet/ui";
import { formatKop, uahToKop } from "@/shared/money";
import { CATALOG_KIND_LABELS, MAX_STOCK, MOVEMENT_LABELS, SERVICE_TYPES, type CatalogItemView, type CatalogKind, type StockMovementView } from "@/lib/resources/types";
import { Field, focusHeading, formText, HistoryNav, movementPlaces, ResourceFormEnd, ResourceResponse, useResourceMutation } from "./resource-ui";
import styles from "./Resources.module.css";

const ROOT = "/api/resources/catalog";

type GroupBy = "brand" | "category";

const HEADINGS: Record<string, { title: string; lead: string; add: string }> = {
    part: { title: "Запчастини й залишки", lead: "Фактичні залишки, мінімальні рівні й історія руху.", add: "Додати запчастину" },
    work: { title: "Каталог робіт", lead: "Роботи, які майстри додають до відомості ремонту.", add: "Додати послугу" },
    goods: { title: "Товари та запчастини", lead: "Усе, що лежить на складі, у магазині та майстерні.", add: "Додати позицію" },
};

function groupOf(item: CatalogItemView, groupBy: GroupBy) {
    if (groupBy === "brand") return item.brand ?? "Без ТМ";
    if (item.kind !== "work") return item.category ?? "Без категорії";
    return SERVICE_TYPES.find((type) => type === item.category) ?? "Інші";
}

/** Services keep the fixed order of their types; brands and categories run alphabetically, the unsorted rest last. */
function grouped(items: CatalogItemView[], groupBy: GroupBy) {
    const groups = new Map<string, CatalogItemView[]>();
    for (const item of items) {
        const key = groupOf(item, groupBy);
        const group = groups.get(key);
        if (group) group.push(item);
        else groups.set(key, [item]);
    }
    const rank = (name: string) => name.startsWith("Без ") ? SERVICE_TYPES.length : (SERVICE_TYPES as readonly string[]).indexOf(name);
    return [...groups].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, "uk"));
}

/** One view of the shared catalog. A `heading` makes it a page of its own. */
export function CatalogPanel({ kinds, groupBy, heading }: { kinds: readonly CatalogKind[]; groupBy?: GroupBy; heading?: { title: string; lead: string } }) {
    const [query, setQuery] = useState("");
    const [archived, setArchived] = useState(false);
    const [editor, setEditor] = useState<"new" | CatalogItemView | null>(null);
    const [selected, setSelected] = useState<string>();
    const { result, reload } = useApi<{ items: CatalogItemView[] }>(`${ROOT}?archived=1`);
    const { busy, write } = useResourceMutation();
    const q = query.trim().toLocaleLowerCase("uk-UA");
    const all = result?.ok ? result.data.items.filter((item) => kinds.includes(item.kind)) : [];
    const items = all.filter((item) => item.active || archived);
    const found = q ? items.filter((item) => `${item.name} ${item.code} ${item.brand ?? ""} ${item.category ?? ""}`.toLocaleLowerCase("uk-UA").includes(q)) : items;
    const part = items.find((item) => item.id === selected);
    const main = HEADINGS[kinds.includes("goods") ? "goods" : kinds[0]];
    const work = kinds[0] === "work";
    const { title, lead } = heading ?? main;

    const row = (item: CatalogItemView) => <li key={item.id} className={styles.catalogRow} data-kind={item.kind} data-selected={selected === item.id}>
        <div className={styles.identity}><b>{item.name}</b><small className="mute">{[item.code, groupBy !== "brand" && item.brand, groupBy !== "category" && item.category, kinds.length > 1 && CATALOG_KIND_LABELS[item.kind], !item.active && "Архів"].filter(Boolean).join(" · ")}</small></div>
        {item.kind !== "work" && <span className={styles.stock} data-low={(item.quantity ?? 0) < (item.minimumStock ?? 0)}><strong className={styles.numeral}>{item.quantity} шт.</strong><small>{item.kind === "part" ? `Мінімум ${item.minimumStock ?? 0}${item.reserved ? ` · Резерв ${item.reserved}` : ""}` : "Залишок"}</small></span>}
        <span className={styles.stock}><strong className={styles.numeral}>{formatKop(item.price)}</strong><small>Ціна</small></span>
        <div className={styles.actions}>
            {item.kind !== "work" && <button type="button" title="Рух" aria-expanded={selected === item.id} aria-label={`Рух: ${item.name}`} onClick={() => setSelected(selected === item.id ? undefined : item.id)}><ArrowLeftRight size={17} aria-hidden="true" /></button>}
            <button type="button" title="Редагувати" aria-label={`Редагувати: ${item.name}`} onClick={() => setEditor(item)}><Pencil size={17} aria-hidden="true" /></button>
            <button type="button" title={item.active ? "Архівувати" : "Відновити"} disabled={busy} aria-label={`${item.active ? "Архівувати" : "Відновити"}: ${item.name}`} onClick={async () => {
                await write(`${ROOT}/${item.id}`, "PATCH", { version: item.version, active: !item.active }, item.active ? "Позицію архівовано." : "Позицію відновлено.");
                reload();
            }}>{item.active ? <Archive size={17} aria-hidden="true" /> : <ArchiveRestore size={17} aria-hidden="true" />}</button>
        </div>
    </li>;

    return <section className={heading ? styles.workspace : styles.stack} aria-label={title}>
        <div className={heading ? `${styles.panelHeading} ${styles.masthead}` : styles.panelHeading}>
            <div>{heading ? <h1>{title}</h1> : <h2 className={styles.sectionTitle}>{title}</h2>}<p className="mute">{lead}</p></div>
            <button type="button" className="btn s sp" aria-expanded={editor === "new"} onClick={() => setEditor(editor === "new" ? null : "new")}><Plus size={16} aria-hidden="true" /> {main.add}</button>
        </div>
        {editor && <CatalogEditor key={editor === "new" ? "new" : editor.id} kinds={kinds} known={all} item={editor === "new" ? undefined : editor} close={() => setEditor(null)} changed={reload} />}
        <div className={styles.filterBar}>
            <input type="search" className="in s" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Назва, код, ТМ або категорія" aria-label="Знайти позицію в каталозі" />
            <label className={styles.inlineField}><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Показати архівні</label>
            {result?.ok && <span className="mute">{found.length} позицій</span>}
        </div>
        <div className={part ? styles.split : undefined}>
        <ResourceResponse result={result} reload={reload}>
            {!found.length ? <div className={styles.catalog}><Empty icon={work ? <Wrench size={24} /> : <Package size={24} />} title={q ? "Позицій не знайдено" : "Тут ще немає позицій"}>{q ? "Спробуйте іншу назву або код." : "Додайте першу позицію."}</Empty></div>
                : groupBy ? <div className={styles.stack}>{grouped(found, groupBy).map(([name, group]) => <section key={name} className={styles.catalog} aria-label={name}>
                    <h3 className={styles.groupTitle}>{name}<small className="mute">{group.length}</small></h3>
                    <ul className={styles.rows}>{group.map(row)}</ul>
                </section>)}</div>
                : <div className={styles.catalog}><ul className={styles.rows}>{found.map(row)}</ul></div>}
        </ResourceResponse>
        {part && <aside className={styles.inspector}><MovementPanel key={part.id} item={part} changed={reload} /></aside>}
        </div>
    </section>;
}

function CatalogEditor({ kinds, known, item, close, changed }: { kinds: readonly CatalogKind[]; known: readonly CatalogItemView[]; item?: CatalogItemView; close: () => void; changed: () => void }) {
    const { write, busy } = useResourceMutation();
    const [picked, setKind] = useState<CatalogKind>(kinds[0]);
    const kind = item?.kind ?? picked;
    const categories = [...new Set(known.flatMap((row) => row.category ? [row.category] : []))].sort((a, b) => a.localeCompare(b, "uk"));
    async function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const fields = {
            name: formText(f, "name"), price: uahToKop(formText(f, "price")), category: formText(f, "category"),
            ...(kind !== "work" && { brand: formText(f, "brand") }),
            ...(kind === "part" && { minimumStock: Number(f.get("minimumStock")) }),
        };
        const ok = await write(item ? `${ROOT}/${item.id}` : ROOT, item ? "PATCH" : "POST", item ? { ...fields, version: item.version } : { ...fields, kind }, "Позицію збережено.");
        changed();
        if (ok) close();
    }
    const title = item ? `Редагувати: ${item.name}` : kind === "part" ? "Нова запчастина" : kind === "goods" ? "Новий товар" : "Нова послуга";
    return <form className="card p frm" aria-label={title} onSubmit={submit}>
        <h3 className="f2" tabIndex={-1} ref={focusHeading}>{title}</h3>
        {!item && kinds.length > 1 && <label className="fld">Вид позиції<select className="in" value={kind} onChange={(e) => setKind(e.target.value as CatalogKind)}>{kinds.map((value) => <option key={value} value={value}>{CATALOG_KIND_LABELS[value]}</option>)}</select></label>}
        <Field label="Назва" name="name" value={item?.name} max={120} />
        {item && <p className="mute f2">Код позиції: <strong>{item.code}</strong></p>}
        <Field label="Ціна, ₴" name="price" type="number" value={item ? item.price / 100 : undefined} min={0} step="0.01" max={1_000_000} />
        {kind === "work"
            ? <label className="fld">Тип послуги<select className="in" name="category" defaultValue={SERVICE_TYPES.find((type) => type === item?.category) ?? "Інші"}>{SERVICE_TYPES.map((type) => <option key={type}>{type}</option>)}</select></label>
            : <>
                <Field label="ТМ кавомашини" name="brand" value={item?.brand} max={60} required={false} suggestions={KNOWN_BRANDS} />
                <Field label="Категорія" name="category" value={item?.category} max={60} required={false} suggestions={categories} />
            </>}
        {kind === "part" && <Field label="Мінімальний залишок, шт." name="minimumStock" type="number" value={item?.minimumStock ?? 0} min={0} max={MAX_STOCK} step="1" />}
        {kind !== "work" && !item && <p className="mute f2">Початковий залишок — 0. Щоб оприбуткувати наявне, зареєструйте надходження.</p>}
        <ResourceFormEnd label="Зберегти позицію" busy={busy} onCancel={close} />
    </form>;
}

function MovementPanel({ item, changed }: { item: CatalogItemView; changed: () => void }) {
    const [pages, setPages] = useState<string[]>([]);
    const [editing, setEditing] = useState(false);
    const before = pages.at(-1);
    const url = `${ROOT}/${item.id}/movements`;
    const { result, reload } = useApi<{ items: StockMovementView[]; nextBefore?: string }>(`${url}${before ? `?before=${before}` : ""}`);
    const { write, busy } = useResourceMutation();
    async function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const cost = formText(f, "cost");
        const ok = await write(url, "POST", { kind: formText(f, "kind"), version: Number(f.get("version")), quantity: Number(f.get("quantity")), reference: formText(f, "reference"),
            ...(cost ? { unitCostKop: uahToKop(cost) } : {}) }, "Рух зареєстровано.");
        changed();
        if (ok) {
            setEditing(false);
            setPages([]);
        }
        reload();
    }

    return <section className={styles.stack} aria-label={`Журнал рухів: ${item.name}`}>
        <div className="row wrapf"><h3 className={styles.sectionTitle} tabIndex={-1} ref={focusHeading}>Рух · {item.name}</h3><span className="chip">{item.code} · {item.quantity} шт.</span>
            {item.active && <button type="button" className="btn s sp" aria-expanded={editing} onClick={() => setEditing(!editing)}>Зареєструвати рух</button>}</div>
        <p className="mute">Кошторис і відомість не змінюють залишок. Зареєструйте надходження, фактичну витрату або повернення окремо.</p>
        {editing && item.active && <form className="frm card p" aria-label="Новий рух деталей" onSubmit={submit}>
            <input type="hidden" name="version" defaultValue={item.version} />
            <div className="fld"><label htmlFor="movement-kind">Операція</label><select className="in" id="movement-kind" name="kind">{(["receive", "issue", "return"] as const).map((kind) => <option value={kind} key={kind}>{MOVEMENT_LABELS[kind]}</option>)}</select></div>
            <Field label="Кількість, шт." name="quantity" type="number" min={1} max={MAX_STOCK} step="1" />
            <Field label="Підстава: номер документа або ремонту" name="reference" max={160} />
            <Field label="Собівартість за шт., ₴ (за наявності)" name="cost" type="number" min={0} step="0.01" max={1_000_000} required={false} />
            <ResourceFormEnd label="Записати рух" busy={busy} onCancel={() => setEditing(false)} />
        </form>}
        <ResourceResponse result={result} reload={reload}>
            <div className="card p0">
                {result?.ok && result.data.items.length > 0 ? <div className="tscroll" tabIndex={0} role="region" aria-label="Таблиця складських рухів">
                    <table className="tbl"><thead><tr><th>Дата й час</th><th>Операція / підстава</th><th>Рух, шт.</th><th>Після, шт.</th><th>Собівартість / шт.</th></tr></thead>
                        <tbody>{result.data.items.map((row) => <tr key={row.id}>
                            <td className={styles.numeral}>{formatDateTime(row.createdAt)}</td>
                            <td><b>{MOVEMENT_LABELS[row.kind]}</b> · {[movementPlaces(row), row.reference].filter(Boolean).join(" · ")}<br /><small className="mute">{row.recordedBy}</small></td>
                            <td className={styles.numeral}>{row.delta > 0 ? "+" : ""}{row.delta}</td><td className={styles.numeral}>{row.balance}</td>
                            <td className={styles.numeral}>{row.unitCostKop === undefined ? "—" : formatKop(row.unitCostKop)}</td>
                        </tr>)}</tbody>
                    </table></div> : <Empty icon={<Package size={24} />} title="Рухів ще немає">Зареєстровані операції з’являться в журналі.</Empty>}
            </div>
            <HistoryNav before={before} next={result?.ok ? result.data.nextBefore : undefined} setPages={setPages} />
        </ResourceResponse>
    </section>;
}
