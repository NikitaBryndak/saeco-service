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
}

export const DIRECTOR_SCOPE = "director-ops";

export const ACCESS_GROUPS: AccessGroup[] = [
    {
        slug: "client",
        label: "Кабінет клієнта",
        pages: [{ slug: "my-orders", label: "Мої замовлення", paths: ["/dashboard/orders"] }],
    },
    {
        slug: "front",
        label: "Магазин",
        pages: [{ slug: "front-jobs", label: "Ремонти", paths: ["/dashboard/front"] }],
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
        slug: "admin",
        label: "Адміністрування",
        pages: [
            { slug: "users", label: "Користувачі", paths: ["/dashboard/admin/users"], adminOnly: true },
            { slug: "audit-log", label: "Журнал дій", paths: ["/dashboard/admin/audit-log"], adminOnly: true },
        ],
    },
];

export const PAGE_BY_SLUG: Record<string, AccessPage> = {};
export const PAGE_GROUP_OF: Record<string, string> = {};
for (const group of ACCESS_GROUPS) {
    for (const page of group.pages) {
        PAGE_BY_SLUG[page.slug] = page;
        PAGE_GROUP_OF[page.slug] = group.slug;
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

/** Seed permissions for the system roles. The accountant role arrives with the books pages in the money phase. */
export const SYSTEM_ROLE_SEEDS: Record<string, { name: string; description: string; groups: string[] }> = {
    client: { name: "Клієнт", description: "Власні замовлення", groups: ["client"] },
    manager: { name: "Менеджер", description: "Приймання, кошториси, видача", groups: ["front"] },
    master: { name: "Майстер", description: "Діагностика та ремонт", groups: ["workshop"] },
    admin: { name: "Адміністратор", description: "Повний доступ", groups: ["client", "front", "workshop", "admin"] },
};
export const SYSTEM_ROLE_SLUGS = Object.keys(SYSTEM_ROLE_SEEDS);
