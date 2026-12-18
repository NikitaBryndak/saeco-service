import type { ReactNode } from "react";
import { getServerSession } from "next-auth";
import { notFound } from "next/navigation";
import { authOptions } from "@/lib/auth";

export default async function CashLayout({ children }: { children: ReactNode }) {
    const session = await getServerSession(authOptions);
    if (!session?.user || session.user.disabled || !session.user.allowedPages?.includes("cash-operations")) notFound();
    return children;
}
