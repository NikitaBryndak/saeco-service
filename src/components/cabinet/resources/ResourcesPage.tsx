"use client";

import { useState } from "react";
import { Coffee, Package, ShoppingCart, Wrench } from "lucide-react";
import { CatalogPanel } from "./CatalogPanel";
import { RentalPanel } from "./RentalPanel";
import { PartOrdersPanel } from "./PartOrdersPanel";
import styles from "./Resources.module.css";

const views = [
    { key: "part", label: "Запчастини", detail: "Залишки та рух", icon: Package },
    { key: "orders", label: "Замовлення", detail: "Потреба й надходження", icon: ShoppingCart },
    { key: "work", label: "Роботи", detail: "Послуги та ціни", icon: Wrench },
    { key: "rentals", label: "Підмінні апарати", detail: "Видача та повернення", icon: Coffee },
] as const;

export function ResourcesPage() {
    const [view, setView] = useState<(typeof views)[number]["key"]>("part");
    return <div className={styles.workspace}>
        <header className={styles.masthead}><h1>Ресурси сервісу</h1><p className="mute">Склад, закупівлі, роботи та підмінні кавомашини</p></header>
        <nav className={styles.navigation} aria-label="Розділи ресурсів">
            {views.map(({ key, label, detail, icon: Icon }) => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>
                <Icon size={20} aria-hidden="true" /><span><strong>{label}</strong><small>{detail}</small></span>
            </button>)}
        </nav>
        {view === "rentals" ? <RentalPanel /> : view === "orders" ? <PartOrdersPanel /> : <CatalogPanel key={view} kinds={[view]} />}
    </div>;
}
