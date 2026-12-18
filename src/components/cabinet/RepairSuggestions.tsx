"use client";

import { useState } from "react";
import { useApi } from "@/lib/use-api";
import { CATALOG_KIND_LABELS, type RepairSuggestion } from "@/lib/resources/types";
import { ResourceResponse } from "./resources/resource-ui";
import styles from "./resources/Resources.module.css";

const matchLabels: Record<RepairSuggestion["matchedBy"], string> = {
    category: "Збіг моделі та категорії несправності",
    symptoms: "Збіг моделі та слів в описі симптомів",
    both: "Збіг моделі, категорії та симптомів",
};

export function RepairSuggestions({ jobId }: { jobId: string }) {
    const [open, setOpen] = useState(false);
    const { result, reload } = useApi<{ items: RepairSuggestion[] }>(open ? `/api/resources/suggestions/${jobId}` : null);
    return <section className={styles.stack} aria-label="Схожі ремонти">
        <div className="row wrapf"><h3 className={styles.sectionTitle}>Схожі ремонти</h3>
            <button className="btn s g" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Приховати збіги" : "Показати збіги"}</button></div>
        {open && <>
            <p className="mute">Роботи й деталі з перевірених завершених ремонтів. Це не діагноз: нічого не додається до відомості автоматично.</p>
            <ResourceResponse result={result} reload={reload}>
                {result?.ok && result.data.items.length ? <ol className={styles.rows}>{result.data.items.map((item, index) => <li key={index} className={styles.detail}>
                    <b>Випадок {index + 1}</b> <small className="mute">· {matchLabels[item.matchedBy]}</small>
                    <ul>{item.lines.map((line, i) => <li key={i}>{CATALOG_KIND_LABELS[line.kind]}: {line.name} · {line.quantity} шт.</li>)}</ul>
                </li>)}</ol> : <p className="mute">Схожих завершених ремонтів не знайдено. Продовжуйте діагностику за результатами власних перевірок.</p>}
            </ResourceResponse>
        </>}
    </section>;
}
