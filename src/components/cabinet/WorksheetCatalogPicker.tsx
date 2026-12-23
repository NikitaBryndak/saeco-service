"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Plus, Search, X } from "lucide-react";
import { LIMITS } from "@/config/repair";
import { CATALOG_KIND_LABELS, type CatalogItemView, type RepairLineKind } from "@/lib/resources/types";
import { useApi } from "@/lib/use-api";
import { formatKop } from "@/shared/money";
import styles from "./WorksheetCatalogPicker.module.css";

const PAGE_SIZE = 24;
const filters = [["all", "Усі"], ["work", "Роботи"], ["part", "Запчастини"]] as const;

export type RepairItem = CatalogItemView & { kind: RepairLineKind };

type Props = {
    jobNumber: string;
    clientName?: string;
    clientPhone?: string;
    quantities: ReadonlyMap<string, number>;
    selectedLines: readonly { key: number; title: string; kind: RepairLineKind; qty: number; unitPriceKop: number | null; catalogId?: string }[];
    totalKop: number | null;
    unitCount: number;
    onAdd: (item: RepairItem) => void;
    onManual: () => void;
    onClose: () => void;
    onSubmit: () => void;
    approval?: { onApprove: () => void; needsConsent: boolean; consent: string; onConsent: (value: string) => void };
    onRemove: (key: number) => void;
    pending: boolean;
    error: string;
};

export default function WorksheetCatalogPicker({ jobNumber, clientName, clientPhone, quantities, selectedLines, totalKop, unitCount, onAdd, onManual, onClose, onSubmit, approval, onRemove, pending, error }: Props) {
    const titleId = useId();
    const dialogRef = useRef<HTMLDialogElement>(null);
    const titleRef = useRef<HTMLHeadingElement>(null);
    const [search, setSearch] = useState("");
    const [kind, setKind] = useState<RepairLineKind | "all">("all");
    const [page, setPage] = useState(0);
    const [category, setCategory] = useState("");
    const { result, reload } = useApi<{ items: CatalogItemView[] }>("/api/resources/catalog");
    const term = search.trim().toLocaleLowerCase("uk-UA");
    const stockById = useMemo(() => new Map(result?.ok ? result.data.items.filter((item) => item.kind === "part").map((item) => [item.id, (item.quantity ?? 0) - (item.reserved ?? 0)]) : []), [result]);
    const items = useMemo(() => result?.ok ? result.data.items.filter((item): item is RepairItem => item.kind !== "goods" && (kind === "all" || item.kind === kind)) : [], [kind, result]);
    const categories = [...new Set(items.flatMap((item) => item.category ? [item.category] : []))].sort((a, b) => a.localeCompare(b, "uk"));
    const matches = items.filter((item) => (!category || item.category === category) && (!term || `${item.name} ${item.code} ${item.category ?? ""}`.toLocaleLowerCase("uk-UA").includes(term)));
    const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
    const visiblePage = Math.min(page, pageCount - 1);
    const atLineLimit = selectedLines.length >= LIMITS.maxLines;

    useLayoutEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        dialog.showModal();
        titleRef.current?.focus();
        return () => dialog.close();
    }, []);

    function close(after: () => void) {
        dialogRef.current?.close();
        after();
    }

    function goToPage(next: number) {
        setPage(next);
        dialogRef.current?.scrollTo(0, 0);
    }

    return (
        <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); if (!pending) close(onClose); }}>
            <div className={styles.layout}>
                <header className={styles.header}>
                    <div className={styles.inner}>
                        <div className={styles.headingRow}>
                            <div>
                                <h2 id={titleId} ref={titleRef} tabIndex={-1}>Каталог робіт і запчастин</h2>
                                <p className="mute">Звіт про ремонт · {jobNumber}</p>
                            </div>
                            <button type="button" className={`ib ${styles.close}`} aria-label="Закрити каталог" disabled={pending} onClick={() => close(onClose)}><X size={20} aria-hidden="true" /></button>
                        </div>
                        <div className={styles.tools}>
                            <label className={styles.search}>
                                <span className="sr">Пошук у каталозі</span>
                                <Search size={18} aria-hidden="true" />
                                <input className="in" type="search" value={search} placeholder="Знайти за назвою або кодом" onChange={(event) => { setSearch(event.target.value); setPage(0); }} />
                            </label>
                            <div className={styles.filters} role="group" aria-label="Тип позицій">
                                {filters.map(([value, label]) => <button key={value} type="button" aria-pressed={kind === value} onClick={() => { setKind(value); setCategory(""); setPage(0); }}>{label}</button>)}
                            </div>
                            {categories.length > 0 && <select className={`in ${styles.category}`} aria-label="Категорія каталогу" value={category} onChange={(event) => { setCategory(event.target.value); setPage(0); }}>
                                <option value="">Усі категорії</option>
                                {categories.map((name) => <option key={name}>{name}</option>)}
                            </select>}
                        </div>
                    </div>
                </header>
                <div className={`${styles.inner} ${styles.workspace}`}>
                <section className={styles.body} aria-label="Позиції каталогу">
                    {!result ? <p role="status" className="mute">Завантажуємо каталог…</p> : !result.ok ? (
                        <div className={styles.empty}>
                            <p role="alert">Не вдалося завантажити каталог. Спробуйте ще раз або введіть позицію вручну.</p>
                            <button type="button" className="btn g" onClick={reload}>Спробувати ще раз</button>
                        </div>
                    ) : matches.length === 0 ? (
                        <p role="status" className="mute">{term ? "Не знайдено позицій. Спробуйте іншу назву чи код." : "У цій категорії ще немає позицій. Позицію можна ввести вручну."}</p>
                    ) : (
                        <>
                            <p className={styles.resultCount} role="status">{matches.length} поз. · Натисніть, щоб додати</p>
                            {atLineLimit && <p role="status" className="mute">У звіті вже {LIMITS.maxLines} позицій. Можна збільшити кількість доданих.</p>}
                            <ul className={styles.grid}>
                                {matches.slice(visiblePage * PAGE_SIZE, (visiblePage + 1) * PAGE_SIZE).map((item) => {
                                    const quantity = quantities.get(item.id);
                                    const atQuantityLimit = quantity === LIMITS.maxQuantity;
                                    const stock = (item.quantity ?? 0) - (item.reserved ?? 0);
                                    return (
                                        <li key={item.id}>
                                            <button type="button" className={styles.tile} data-added={quantity !== undefined} disabled={pending || (quantity === undefined ? atLineLimit : atQuantityLimit)} onClick={() => onAdd(item)}>
                                                <span className={styles.tileTop}>
                                                    <strong>{item.name}</strong>
                                                    <span className={styles.addMark}>{quantity ? <><span className="sr">У звіті: </span>×{quantity}</> : <Plus size={18} aria-hidden="true" />}</span>
                                                </span>
                                                <span className={styles.tileBottom}>
                                                    <span className={styles.code}>{item.category ?? CATALOG_KIND_LABELS[item.kind]}</span>
                                                    <b className="num">{formatKop(item.price)}</b>
                                                </span>
                                                {item.kind === "part" && <span className={styles.availability} data-available={stock > 0}>
                                                    {stock > 0 ? `На складі: ${stock} шт.` : "Немає на складі"}
                                                </span>}
                                                {atQuantityLimit && <span className="sr">Максимальна кількість</span>}
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        </>
                    )}
                </section>
                <aside className={styles.selection} aria-label="Вибрані позиції">
                    <header className={styles.receiptHeader}>
                        <div className={styles.receiptIdentity}>
                            <h3>Відомість ремонту</h3>
                            <span className="num">{jobNumber}</span>
                        </div>
                        {(clientName || clientPhone) && <address className={styles.receiptContact}>
                            {clientName && <b>{clientName}</b>}
                            {clientPhone && <a className="num" href={`tel:${clientPhone}`}>{clientPhone}</a>}
                        </address>}
                    </header>
                    {selectedLines.length === 0 ? <p className={styles.selectionEmpty}>Виберіть роботу або запчастину в каталозі.</p> : (
                        <>
                        <div className={styles.receiptColumns} aria-hidden="true"><span>Позиція</span><span>Сума</span></div>
                        <ul className={styles.selectionList} tabIndex={0} aria-label="Роботи й запчастини у звіті">
                            {selectedLines.map((line) => {
                                const stock = line.kind === "part" && line.catalogId ? stockById.get(line.catalogId) : undefined;
                                const shortage = stock !== undefined && line.qty > stock;
                                return <li key={line.key} data-shortage={shortage}>
                                    <div>
                                        <b>{line.title.trim() || CATALOG_KIND_LABELS[line.kind]}</b>
                                        <small>{line.qty || "—"} × {line.unitPriceKop === null ? "—" : formatKop(line.unitPriceKop)}</small>
                                        {shortage && <small className={styles.shortage}>{stock === 0 ? "Немає на складі" : `На складі лише ${stock} шт.`}</small>}
                                    </div>
                                    <div className={styles.receiptAmount}>
                                        <span className="num">{line.qty > 0 && line.unitPriceKop !== null ? formatKop(line.qty * line.unitPriceKop) : "—"}</span>
                                        <button type="button" className={styles.removeLine} disabled={pending} aria-label={`Видалити: ${line.title.trim() || CATALOG_KIND_LABELS[line.kind]}`} onClick={() => onRemove(line.key)}><X size={15} aria-hidden="true" /></button>
                                    </div>
                                </li>;
                            })}
                        </ul>
                        </>
                    )}
                    {selectedLines.length > 0 && totalKop === null && <p className={styles.selectionEmpty}>Уточніть кількість або ціну у звіті, щоб побачити підсумок.</p>}
                    <div className={styles.selectionTotal} role="status" aria-atomic="true">
                        <div>
                            <b>Разом</b>
                            <small>{selectedLines.length} поз. · {unitCount} од.</small>
                        </div>
                        <strong className="num">{selectedLines.length === 0 ? formatKop(0) : totalKop === null ? "—" : formatKop(totalKop)}</strong>
                    </div>
                </aside>
                </div>
                <footer className={styles.footer}>
                    <div className={`${styles.inner} ${styles.footerInner}`}>
                        {pageCount > 1 && <nav className={styles.pagination} aria-label="Сторінки каталогу">
                            <button type="button" className="ib" aria-label="Попередня сторінка" disabled={visiblePage === 0} onClick={() => goToPage(visiblePage - 1)}><ChevronLeft size={20} aria-hidden="true" /></button>
                            <span className="num" role="status" aria-label={`Сторінка ${visiblePage + 1} з ${pageCount}`}>{visiblePage + 1} / {pageCount}</span>
                            <button type="button" className="ib" aria-label="Наступна сторінка" disabled={visiblePage === pageCount - 1} onClick={() => goToPage(visiblePage + 1)}><ChevronRight size={20} aria-hidden="true" /></button>
                        </nav>}
                        {error && <p role="alert">{error}</p>}
                        <div className={styles.actions}>
                            <button type="button" className="btn g" disabled={pending || atLineLimit} onClick={() => close(onManual)}>Ввести вручну</button>
                            {approval?.needsConsent && <label className="fld">Як клієнт погодив нову суму?
                                <select className="in" disabled={pending} value={approval.consent} onChange={(event) => approval.onConsent(event.target.value)}>
                                    <option value="">Згоди ще немає</option><option value="phone">По телефону</option><option value="in_person">Особисто</option>
                                </select>
                            </label>}
                            <button type="button" className={`btn${approval ? " g" : ""}`} disabled={pending || totalKop === null} onClick={onSubmit}>{pending ? "Зберігаємо…" : approval ? "Зберегти зміни" : "Передати на перевірку"} {!approval && <ArrowRight size={16} aria-hidden="true" />}</button>
                            {approval && <button type="button" className="btn" disabled={pending || totalKop === null || (approval.needsConsent && !approval.consent)} onClick={approval.onApprove}>Погодити роботи й запчастини <ArrowRight size={16} aria-hidden="true" /></button>}
                        </div>
                    </div>
                </footer>
            </div>
        </dialog>
    );
}
