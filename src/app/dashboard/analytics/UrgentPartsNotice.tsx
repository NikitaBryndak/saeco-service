"use client";

import Link from "next/link";
import { ArrowRight, TriangleAlert } from "lucide-react";
import { useApi } from "@/lib/use-api";
import type { PartOrder, PartOrderLine } from "@/lib/resources/types";

export default function UrgentPartsNotice() {
    const { result } = useApi<{ lines: PartOrderLine[]; orders: PartOrder[] }>("/api/resources/part-orders");
    if (!result?.ok) return null;
    const needed = result.data.lines.reduce((sum, line) => sum + line.urgent, 0);
    const incoming = result.data.orders.reduce((sum, order) => order.closedAt ? sum : sum + order.lines.reduce((total, line) => total + line.urgent, 0), 0);
    if (!needed && !incoming) return null;
    return <Link href="/dashboard/analytics?section=parts" className="director-urgent" aria-label="Переглянути термінові запчастини">
        <TriangleAlert size={18} aria-hidden="true" />
        <span><strong>Термінові запчастини</strong><small>{[needed ? `Потрібно замовити: ${needed} шт.` : "", incoming ? `Очікується: ${incoming} шт.` : ""].filter(Boolean).join(" · ")}</small></span>
        <ArrowRight size={16} aria-hidden="true" />
    </Link>;
}
