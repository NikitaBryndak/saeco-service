import { getServerSession } from "next-auth";
import { notFound } from "next/navigation";
import Link from "next/link";
import JobsBoard from "@/components/cabinet/JobsBoard";
import { PartOrdersPanel } from "@/components/cabinet/resources/PartOrdersPanel";
import { authOptions } from "@/lib/auth";
import { reportDays } from "@/lib/books/dates";
import FinanceAnalytics from "./FinanceAnalytics";
import UrgentPartsNotice from "./UrgentPartsNotice";
import "../books/books.css";
import "./analytics.css";

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
    const session = await getServerSession(authOptions);
    if (!session?.user || session.user.disabled || !session.user.allowedPages?.includes("finance-analytics")) notFound();
    const isAdmin = session.user.role === "admin";
    const sections = [
        { key: "finance", label: "Фінансова аналітика", href: "/dashboard/analytics", allowed: true },
        { key: "review", label: "Перевірка ремонтів", href: "/dashboard/analytics?section=review", allowed: isAdmin || session.user.allowedPages.includes("director-review") },
        { key: "parts", label: "Замовлення запчастин", href: "/dashboard/analytics?section=parts", allowed: session.user.allowedPages.includes("resources") },
    ];
    const { section } = await searchParams;
    const active = sections.find((item) => item.key === section && item.allowed)?.key ?? "finance";
    return <div className="director-dashboard">
        <nav className="director-nav" aria-label="Розділи керування сервісом">
            {sections.filter((item) => item.allowed).map(({ key, label, href }) => <Link key={key} href={href} className={`tab${active === key ? " on" : ""}`} aria-current={active === key ? "page" : undefined}>{label}</Link>)}
        </nav>
        {active === "finance" && session.user.allowedPages.includes("resources") && <UrgentPartsNotice />}
        {active === "review" ? <JobsBoard mode="front" isAdmin={isAdmin} director />
            : active === "parts" ? <PartOrdersPanel />
            : <FinanceAnalytics initialPeriod={reportDays(new Date())} />}
    </div>;
}
