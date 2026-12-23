"use client";

import { AlertTriangle, Package, ShoppingCart } from "lucide-react";
import { useState } from "react";
import { formatDateTime } from "@/lib/client-api";
import { useApi } from "@/lib/use-api";
import { MAX_STOCK, type PartOrder, type PartOrderLine } from "@/lib/resources/types";
import { ResourceResponse, useResourceMutation } from "./resource-ui";
import styles from "./Resources.module.css";

const path = "/api/resources/part-orders";

type Selection = Record<string, string>;
type Picker = { selected: Selection; setQuantity: (id: string, value?: string) => void; busy: boolean };

function OrderLines({ lines, urgent = false, picker }: { lines: PartOrderLine[]; urgent?: boolean; picker?: Picker }) {
    return <ul className={`${styles.rows} ${styles.orderLines}`} data-urgent={urgent}>
        {lines.map((line) => <li key={line.partId} className={styles.orderLine}>
            <div className={styles.identity}><b>{line.name}</b><small className="mute">{line.code}{line.repairs.length > 0 && ` · ${line.repairs.join(", ")}`}</small></div>
            <span className="mute">На складі {line.stock} · мін. {line.minimum}{line.incoming > 0 && ` · замовлено ${line.incoming}`}</span>
            <div className={styles.orderQty}>
                {!picker && <strong className="num">{line.urgent + line.replenishment} шт.</strong>}
                {line.urgent > 0 && <small>{line.urgent} терміново{line.replenishment > 0 && ` · ${line.replenishment} у запас`}</small>}
                {picker && <div className={styles.orderPick}>
                    <label className={styles.pickToggle}><input type="checkbox" aria-label={`Замовити: ${line.name}`} checked={picker.selected[line.partId] !== undefined} disabled={picker.busy} onChange={(event) => picker.setQuantity(line.partId, event.target.checked ? String(line.urgent + line.replenishment) : undefined)} /> Додати</label>
                    <input className="in s" type="number" min={1} max={MAX_STOCK} step={1} aria-label={`Кількість: ${line.name}`} value={picker.selected[line.partId] ?? String(line.urgent + line.replenishment)} disabled={picker.busy || picker.selected[line.partId] === undefined} onChange={(event) => picker.setQuantity(line.partId, event.target.value)} />
                    <span className="mute" aria-hidden="true">шт.</span>
                </div>}
            </div>
        </li>)}
    </ul>;
}

/** The ordering list. `recommended` shows it as its own menu page: page title, no order history. */
export function PartOrdersPanel({ recommended = false }: { recommended?: boolean }) {
    const { result, reload } = useApi<{ lines: PartOrderLine[]; orders: PartOrder[] }>(path);
    const { write, busy } = useResourceMutation();
    const data = result?.ok ? result.data : null;
    const urgent = data?.lines.filter((line) => line.urgent > 0) ?? [];
    const reserve = data?.lines.filter((line) => !line.urgent) ?? [];
    const [selected, setSelected] = useState<Selection>({});
    const lines = data?.lines ?? [];
    const chosen = lines.filter(({ partId }) => selected[partId] !== undefined).map(({ partId }) => ({ partId, quantity: Number(selected[partId]) }));
    const valid = chosen.length > 0 && chosen.every(({ quantity }) => Number.isInteger(quantity) && quantity > 0 && quantity <= MAX_STOCK);
    const quantity = valid ? chosen.reduce((sum, item) => sum + item.quantity, 0) : 0;
    const picker: Picker = { selected, busy, setQuantity: (id, value) => setSelected((current) => {
        const next = { ...current };
        if (value === undefined) delete next[id];
        else next[id] = value;
        return next;
    }) };
    return <section className={styles.stack} aria-label={recommended ? "Рекомендовано до замовлення" : "Замовлення запчастин"}>
        {recommended
            ? <header className={styles.masthead}><h1>Рекомендовано до замовлення</h1><p className="mute">Нестача для погоджених ремонтів і позиції нижче мінімального залишку. Створені замовлення — у «Деталі й підмінні апарати» → «Замовлення».</p></header>
            : <header className={styles.orderHeader}>
                <div><h2 className={styles.sectionTitle}>Замовлення запчастин</h2><p className="mute">Потреба ремонтів і поповнення складу в одному списку.</p></div>
            </header>}
        <ResourceResponse result={result} reload={reload}>
            {data && <div className={styles.stack}>
                {lines.length > 0 && <div className={styles.orderToolbar}>
                    <span role="status">Вибрано: <strong>{chosen.length}</strong></span>
                    <button className="btn g s" type="button" disabled={busy} onClick={() => setSelected(Object.fromEntries(lines.map((line) => [line.partId, String(line.urgent + line.replenishment)])))}>Вибрати всі</button>
                    <button className="btn g s" type="button" disabled={busy || !chosen.length} onClick={() => setSelected({})}>Скинути вибір</button>
                    <button type="button" className="btn s" disabled={busy || !valid} onClick={async () => { if (await write(path, "POST", { lines: chosen }, "Замовлення створено.")) setSelected({}); reload(); }}><ShoppingCart size={16} aria-hidden="true" /> Створити замовлення{quantity > 0 && ` · ${quantity} шт.`}</button>
                </div>}
                {urgent.length > 0 && <section className={styles.orderGroup} data-urgent="true"><h3><AlertTriangle size={17} aria-hidden="true" /> Терміново для ремонтів <small>{urgent.length}</small></h3><OrderLines lines={urgent} urgent picker={picker} /></section>}
                {reserve.length > 0 && <section className={styles.orderGroup}><h3><Package size={17} aria-hidden="true" /> Поповнення складу <small>{reserve.length}</small></h3><OrderLines lines={reserve} picker={picker} /></section>}
                {!lines.length && <p className="card p mute">Немає незакритої потреби. Мінімальні залишки задаються в каталозі запчастин.</p>}
                {!recommended && data.orders.length > 0 && <section className={styles.orderHistory} aria-label="Створені замовлення"><h3 className={styles.sectionTitle}>Створені замовлення</h3>
                    {data.orders.map((order) => <details className={styles.orderGroup} key={order.id}><summary><strong>{formatDateTime(order.createdAt)}</strong> <span className="mute">· {order.createdBy}</span> <span className={`chip ${order.closedAt ? "ok" : "warn"}`}>{order.closedAt ? "Закрито" : "Очікує надходження"}</span></summary>
                        <OrderLines lines={order.lines} />
                        {!order.closedAt && <div className={styles.orderFooter}><p className="mute">Після отримання деталі оприбутковуються. Ремонти, для яких є всі запчастини, автоматично переходять у роботу.</p><button className="btn o s" type="button" disabled={busy} onClick={async () => { await write(path, "PATCH", { id: order.id }, "Замовлення закрито, запчастини оприбутковано."); reload(); }}>Отримано · закрити замовлення</button></div>}
                    </details>)}
                </section>}
            </div>}
        </ResourceResponse>
    </section>;
}
