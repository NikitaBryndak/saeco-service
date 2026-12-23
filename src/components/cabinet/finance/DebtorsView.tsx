"use client";

import Link from "next/link";
import { Wallet } from "lucide-react";
import { Empty, Kpi } from "@/components/cabinet/ui";
import { ResourceResponse } from "@/components/cabinet/resources/resource-ui";
import styles from "@/components/cabinet/resources/Resources.module.css";
import { formatDateTime } from "@/lib/client-api";
import type { Debtors } from "@/lib/books/types";
import { monthLabel, sumKop } from "@/lib/tenants/months";
import { useApi } from "@/lib/use-api";
import { formatKop } from "@/shared/money";

export default function DebtorsView() {
    const { result, reload } = useApi<Debtors>("/api/books/debtors");
    const data = result?.ok ? result.data : null;
    const repairKop = sumKop(data?.repairs.map((job) => job.amountKop ?? 0) ?? []);
    const rentKop = sumKop(data?.rent.map((tenant) => tenant.amountKop) ?? []);

    return <div className={styles.workspace}>
        <header className={styles.masthead}><h1>Дебітори</h1><p className="mute">Хто ще не розрахувався за послуги</p></header>
        <ResourceResponse result={result} reload={reload}>
            {data && <>
                <div className="kpis" aria-label="Підсумки боргів">
                    <Kpi label="Усього боргів" value={formatKop(repairKop + rentKop)} />
                    <Kpi label="Ремонти" value={formatKop(repairKop)} hint={`${data.repairs.length} готових без оплати`} />
                    <Kpi label="Оренда" value={formatKop(rentKop)} hint={`${data.rent.length} орендарів`} />
                </div>
                <section className={styles.catalog} aria-label="Ремонти без оплати">
                    <h2 className={styles.groupTitle}>Ремонти без оплати</h2>
                    {data.repairs.length ? <ul className={styles.rows}>{data.repairs.map((job) => <li key={job.id} className={`${styles.detail} row wrapf`}>
                        <div className={styles.identity}><b>{job.clientName}</b><small className="mute"><a href={`tel:${job.clientPhone}`}>{job.clientPhone}</a> · {job.number} · {job.device.brand} {job.device.model}{job.readyAt && ` · готовий ${formatDateTime(job.readyAt)}`}</small></div>
                        {job.payment && <span className="chip info">Переказ на звірці</span>}
                        <strong className={styles.numeral}>{formatKop(job.amountKop ?? 0)}</strong>
                    </li>)}</ul> : <Empty icon={<Wallet size={24} />} title="Боргів за ремонти немає" />}
                </section>
                <section className={styles.catalog} aria-label="Борги за оренду">
                    <h2 className={styles.groupTitle}>Оренда за минулі місяці<Link href="/dashboard/tenants">Орендарі</Link></h2>
                    {data.rent.length ? <ul className={styles.rows}>{data.rent.map((tenant) => <li key={tenant.id} className={`${styles.detail} row wrapf`}>
                        <div className={styles.identity}><b>{tenant.name}</b><small className="mute">{tenant.months.map((entry) => `${monthLabel(entry.month)} — ${formatKop(entry.amountKop)}`).join(" · ")}</small></div>
                        <strong className={styles.numeral}>{formatKop(tenant.amountKop)}</strong>
                    </li>)}</ul> : <Empty icon={<Wallet size={24} />} title="Боргів за оренду немає" />}
                </section>
                <section className={styles.catalog} aria-label="Товарні замовлення з відстрочкою">
                    <h2 className={styles.groupTitle}>Товарні замовлення з відстрочкою</h2>
                    <p className={`${styles.detail} mute`}>У розробці: з’явиться разом із продажем товарів.</p>
                </section>
            </>}
        </ResourceResponse>
    </div>;
}
