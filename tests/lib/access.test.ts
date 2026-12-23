import { describe, it, expect } from "vitest";
import { ACCESS_GROUPS, PAGE_BY_SLUG, ALL_PAGE_SLUGS, SYSTEM_ROLE_SEEDS, findPageForPath, homePathFor } from "@/config/access";
import { canAccessPage, hasAnyScope, allowedPagesForRole, isAdmin } from "@/lib/role-eval";

const roleOf = (slug: string, extra: { groups?: string[]; pageOverrides?: Record<string, boolean> } = {}) => ({
    slug,
    groups: extra.groups ?? SYSTEM_ROLE_SEEDS[slug]?.groups ?? [],
    pageOverrides: extra.pageOverrides ?? {},
});

describe("access catalog integrity", () => {
    it("has unique page slugs and unique, non-overlapping paths", () => {
        const slugs = ACCESS_GROUPS.flatMap((g) => g.pages.map((p) => p.slug));
        expect(new Set(slugs).size).toBe(slugs.length);
        const paths = ACCESS_GROUPS.flatMap((g) => g.pages.flatMap((p) => p.paths));
        expect(new Set(paths).size).toBe(paths.length);
        for (const a of paths) for (const b of paths) if (a !== b) expect(b.startsWith(a + "/")).toBe(false);
    });
    it("keeps every page under /dashboard", () => {
        for (const slug of ALL_PAGE_SLUGS) for (const p of PAGE_BY_SLUG[slug].paths) expect(p.startsWith("/dashboard/")).toBe(true);
    });
    it("seeds reference only existing groups", () => {
        const groups = new Set(ACCESS_GROUPS.map((g) => g.slug));
        for (const seed of Object.values(SYSTEM_ROLE_SEEDS)) for (const g of seed.groups) expect(groups.has(g)).toBe(true);
    });
});

describe("system role permissions (regression pin of the permission design)", () => {
    const expected: Record<string, string[]> = {
        client: ["my-orders"],
        manager: ["clients", "front-jobs", "front-products"],
        master: ["workshop-queue"],
        director: ["clients", "front-jobs", "front-products", "director-ops", "director-review", "resources", "recommended-orders", "finance-analytics"],
        accountant: ["books", "cash-operations", "services", "spare-parts", "warehouse", "debtors", "tenants", "movements"],
        admin: ["my-orders", "clients", "front-jobs", "front-products", "workshop-queue", "director-review", "resources", "recommended-orders", "finance-analytics", "books", "cash-operations", "services", "spare-parts", "warehouse", "debtors", "tenants", "movements", "users", "audit-log", "bank-transfers", "account-ledger"],
    };
    for (const [slug, pages] of Object.entries(expected)) {
        it(`${slug} gets exactly ${pages.join(", ")}`, () => {
            expect(allowedPagesForRole(roleOf(slug)).sort()).toEqual([...pages].sort());
        });
    }
});

describe("canAccessPage", () => {
    it("denies a null role and unknown pages", () => {
        expect(canAccessPage(null, "front-jobs")).toBe(false);
        expect(canAccessPage(roleOf("admin"), "no-such-page")).toBe(false);
    });
    it("lets an explicit override win over the group, both ways", () => {
        expect(canAccessPage(roleOf("manager", { pageOverrides: { "front-jobs": false } }), "front-jobs")).toBe(false);
        expect(canAccessPage(roleOf("custom", { groups: [], pageOverrides: { "workshop-queue": true } }), "workshop-queue")).toBe(true);
    });
    it("keeps the read-only device queue separate from repair review", () => {
        expect(allowedPagesForRole(roleOf("queue-only", { groups: ["director"] }))).toEqual(["director-ops"]);
        const review = roleOf("review-only", { pageOverrides: { "director-review": true } });
        expect(canAccessPage(review, "director-ops")).toBe(false);
        expect(homePathFor(allowedPagesForRole(review))).toBe("/dashboard/director-review");
    });
    it("never delegates adminOnly pages, not even through overrides or the admin group", () => {
        expect(canAccessPage(roleOf("custom", { groups: ["admin"] }), "users")).toBe(false);
        expect(canAccessPage(roleOf("manager", { pageOverrides: { users: true, "audit-log": true } }), "users")).toBe(false);
        expect(canAccessPage(roleOf("admin"), "users")).toBe(true);
    });
    it("hasAnyScope is OR over scopes", () => {
        expect(hasAnyScope(roleOf("master"), ["front-jobs", "workshop-queue"])).toBe(true);
        expect(hasAnyScope(roleOf("master"), ["front-jobs", "my-orders"])).toBe(false);
        expect(hasAnyScope(roleOf("master"), [])).toBe(false);
    });
    it("isAdmin only for the admin slug", () => {
        expect(isAdmin("admin")).toBe(true);
        expect(isAdmin("manager")).toBe(false);
        expect(isAdmin(undefined)).toBe(false);
    });
});

describe("path ownership", () => {
    it("matches the page owning a path by longest prefix", () => {
        expect(findPageForPath("/dashboard/front")?.slug).toBe("front-jobs");
        expect(findPageForPath("/dashboard/front/abc")?.slug).toBe("front-jobs");
        expect(findPageForPath("/dashboard/admin/users")?.slug).toBe("users");
    });
    it("does not match look-alike prefixes or paths outside the catalog", () => {
        expect(findPageForPath("/dashboard/frontier")).toBeNull();
        expect(findPageForPath("/dashboard")).toBeNull();
        expect(findPageForPath("/")).toBeNull();
    });
    it("picks a home page per role, '/' when none", () => {
        expect(homePathFor(["workshop-queue"])).toBe("/dashboard/workshop");
        expect(homePathFor(["front-jobs", "workshop-queue"])).toBe("/dashboard/front");
        expect(homePathFor([])).toBe("/");
    });
});
