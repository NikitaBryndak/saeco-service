import type { IRole } from "@/models/role";
import { ALL_PAGE_SLUGS, PAGE_BY_SLUG, PAGE_GROUP_OF } from "@/config/access";

export type RolePermissions = Pick<IRole, "groups" | "pageOverrides"> & { slug?: string };

export const ADMIN_ROLE = "admin";
export const isAdmin = (roleSlug: string | null | undefined): boolean => roleSlug === ADMIN_ROLE;

/** Does the role grant a page? adminOnly pages are never delegable; an explicit override wins over the group. */
export function canAccessPage(role: RolePermissions | null, pageSlug: string): boolean {
    if (!role) return false;
    const page = PAGE_BY_SLUG[pageSlug];
    if (!page) return false;
    if (page.adminOnly && role.slug !== ADMIN_ROLE) return false;
    const override = (role.pageOverrides ?? {})[pageSlug];
    if (typeof override === "boolean") return override;
    const group = PAGE_GROUP_OF[pageSlug];
    return !!group && role.groups.includes(group);
}

export function hasAnyScope(role: RolePermissions | null, scopes: readonly string[]): boolean {
    return scopes.some((s) => canAccessPage(role, s));
}

export function allowedPagesForRole(role: RolePermissions | null): string[] {
    if (!role) return [];
    return ALL_PAGE_SLUGS.filter((slug) => canAccessPage(role, slug));
}
