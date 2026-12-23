// Access scope catalog — single source of truth for protected pages, their grouping and URL ownership.
// Roles (models/role.ts) grant whole groups and/or single pages via overrides; evaluation lives in lib/role-eval.ts.
// The session token carries the flattened `allowedPages` list so the proxy and client nav need no DB hit.

export interface AccessPage {
    slug: string;
    label: string;      // Ukrainian display name (nav)
    paths: string[];    // URL prefixes this page owns (longest match wins)
    adminOnly?: boolean; // cannot be delegated through groups or page overrides
}

export interface AccessGroup {
    slug: string;
    label: string;
    pages: AccessPage[];
    /** A menu block whose pages follow another group's role grant (no stored role needs to change). */
    grantedBy?: string;
}

export const DIRECTOR_SCOPE = "director-ops";

export const ACCESS_GROUPS: AccessGroup[] = [
    {
        slug: "client",
        label: "Кабінет клієнта",
        pages: [{ slug: "my-orders", label: "Мої замовлення", paths: ["/dashboard/orders"] }],
    },
    {
        slug: "clients",
        label: "Клієнти",
        grantedBy: "front",
        pages: [{ slug: "clients", label: "Клієнти", paths: ["/dashboard/clients"] }],
    },
    {
        slug: "front",
        label: "Магазин",
        pages: [
            { slug: "front-jobs", label: "Ремонти", paths: ["/dashboard/front"] },
            { slug: "front-products", label: "Продукція", paths: ["/dashboard/products"] },
        ],
    },
    {
        slug: "workshop",
        label: "Майстерня",
        pages: [{ slug: "workshop-queue", label: "Черга майстра", paths: ["/dashboard/workshop"] }],
    },
    {
        slug: "director",
        label: "Операції",
        pages: [{ slug: DIRECTOR_SCOPE, label: "Черга пристроїв", paths: ["/dashboard/director"] }],
    },
    {
        slug: "service-management",
        label: "Керування сервісом",
        pages: [
            { slug: "director-review", label: "Перевірка ремонтів", paths: ["/dashboard/director-review"] },
            { slug: "resources", label: "Деталі й підмінні апарати", paths: ["/dashboard/resources"] },
            { slug: "recommended-orders", label: "Рекомендовано до замовлення", paths: ["/dashboard/recommended"] },
            { slug: "finance-analytics", label: "Фінансова аналітика", paths: ["/dashboard/analytics"] },
        ],
    },
    {
        slug: "finance",
        label: "Фінанси",
        pages: [
            { slug: "books", label: "Розрахунки та облік", paths: ["/dashboard/books"] },
            { slug: "cash-operations", label: "Касові операції", paths: ["/dashboard/cash"] },
            { slug: "services", label: "Послуги", paths: ["/dashboard/services"] },
            { slug: "spare-parts", label: "Запчастини", paths: ["/dashboard/spare-parts"] },
            { slug: "warehouse", label: "Складські товари", paths: ["/dashboard/warehouse"] },
            { slug: "debtors", label: "Дебітори", paths: ["/dashboard/debtors"] },
            { slug: "tenants", label: "Орендарі", paths: ["/dashboard/tenants"] },
            { slug: "movements", label: "Рухи", paths: ["/dashboard/movements"] },
        ],
    },
    {
        slug: "admin",
        label: "Адміністрування",
        pages: [
            { slug: "users", label: "Користувачі", paths: ["/dashboard/admin/users"], adminOnly: true },
            { slug: "audit-log", label: "Журнал дій", paths: ["/dashboard/admin/audit-log"], adminOnly: true },
            { slug: "bank-transfers", label: "Непідтверджені оплати", paths: ["/dashboard/admin/transfers"], adminOnly: true },
            { slug: "account-ledger", label: "Бухгалтерський журнал", paths: ["/dashboard/admin/ledger"], adminOnly: true },
        ],
    },
];

export const PAGE_BY_SLUG: Record<string, AccessPage> = {};
export const PAGE_GROUP_OF: Record<string, string> = {};
for (const group of ACCESS_GROUPS) {
    for (const page of group.pages) {
        PAGE_BY_SLUG[page.slug] = page;
        PAGE_GROUP_OF[page.slug] = group.grantedBy ?? group.slug;
    }
}
export const ALL_PAGE_SLUGS: string[] = Object.keys(PAGE_BY_SLUG);
export const ALL_GROUP_SLUGS: string[] = ACCESS_GROUPS.map((g) => g.slug);

/** Landing page for a user, by first allowed page in catalog order. */
export function homePathFor(allowedPages: readonly string[]): string {
    for (const slug of ALL_PAGE_SLUGS) {
        if (allowedPages.includes(slug)) return PAGE_BY_SLUG[slug].paths[0];
    }
    return "/";
}

/** Map a request path to the catalog page that owns it (longest prefix match). Null outside the catalog. */
export function findPageForPath(pathname: string): AccessPage | null {
    let best: AccessPage | null = null;
    let bestLen = 0;
    for (const page of Object.values(PAGE_BY_SLUG)) {
        for (const p of page.paths) {
            if ((pathname === p || pathname.startsWith(p + "/")) && p.length > bestLen) {
                best = page;
                bestLen = p.length;
            }
        }
    }
    return best;
}

/** Seed permissions for the system roles. */
export const SYSTEM_ROLE_SEEDS: Record<string, { name: string; description: string; groups: string[] }> = {
    client: { name: "Клієнт", description: "Власні замовлення", groups: ["client"] },
    manager: { name: "Менеджер", description: "Приймання, кошториси, видача", groups: ["front"] },
    master: { name: "Майстер", description: "Діагностика та ремонт", groups: ["workshop"] },
    director: { name: "Директор", description: "Огляд сервісу та затвердження ремонтів", groups: ["front", "director", "service-management"] },
    accountant: { name: "Бухгалтер", description: "Зв’язок із клієнтами, розрахунки та видача", groups: ["finance"] },
    admin: { name: "Адміністратор", description: "Адміністрування, ремонти та фінанси", groups: ["client", "front", "workshop", "service-management", "finance", "admin"] },
};
export const SYSTEM_ROLE_SLUGS = Object.keys(SYSTEM_ROLE_SEEDS);
