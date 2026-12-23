import { ArrowLeftRight, Boxes, ClipboardList, ClipboardCheck, Cog, Coffee, Contact, HandCoins, KeyRound, LayoutDashboard, Package, ShoppingCart, Wallet, Wrench, Users, ScrollText, type LucideIcon } from "lucide-react";
import { ACCESS_GROUPS } from "@/config/access";
import { SYSTEM_ROLE_SEEDS } from "@/config/access";

export const PAGE_ICONS: Record<string, LucideIcon> = {
    "my-orders": ClipboardList,
    clients: Contact,
    "front-jobs": LayoutDashboard,
    "front-products": Coffee,
    "workshop-queue": Wrench,
    "director-review": ClipboardCheck,
    resources: Package,
    "recommended-orders": ShoppingCart,
    books: Wallet,
    "cash-operations": Wallet,
    services: Wrench,
    "spare-parts": Cog,
    warehouse: Boxes,
    debtors: HandCoins,
    tenants: KeyRound,
    movements: ArrowLeftRight,
    users: Users,
    "audit-log": ScrollText,
    "bank-transfers": Wallet,
    "account-ledger": ScrollText,
};

export interface NavPage { slug: string; label: string; href: string; group: string }
export interface NavGroup { slug: string; label: string; pages: NavPage[] }

/** Sidebar groups from the access catalog, limited to the pages the session may open. */
export function navGroups(allowed: readonly string[]): NavGroup[] {
    const set = new Set(allowed);
    return ACCESS_GROUPS.map((g) => ({
        slug: g.slug,
        label: g.label,
        pages: g.pages.filter((p) => set.has(p.slug) && p.paths.length > 0).map((p) => ({ slug: p.slug, label: p.label, href: p.paths[0], group: g.slug })),
    })).filter((g) => g.pages.length > 0);
}

export const roleLabel = (role: string): string => SYSTEM_ROLE_SEEDS[role]?.name ?? role;

/** The page that owns a pathname (longest prefix), for the active nav item and the breadcrumb. */
export function activePageOf(pathname: string, groups: readonly NavGroup[]): NavPage | null {
    let best: NavPage | null = null;
    for (const g of groups) for (const p of g.pages) if ((pathname === p.href || pathname.startsWith(p.href + "/")) && (!best || p.href.length > best.href.length)) best = p;
    return best;
}
