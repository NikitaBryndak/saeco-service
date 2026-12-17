import Role, { type IRole } from "@/models/role";
import User from "@/models/user";
import { connectToDatabase } from "@/lib/mongodb";

/** Short TTL cache: serverless instances are short-lived, so permission changes propagate within the TTL (or at once on the instance that made them). */
const ROLE_CACHE_TTL_MS = 30_000;
let roleCache: { at: number; bySlug: Record<string, IRole> } | null = null;

export function invalidateRoleCache(): void {
    roleCache = null;
}

async function loadRoles(): Promise<Record<string, IRole>> {
    const now = Date.now();
    if (roleCache && now - roleCache.at < ROLE_CACHE_TTL_MS) return roleCache.bySlug;
    await connectToDatabase();
    const docs = (await Role.find().lean()) as unknown as IRole[];
    const bySlug: Record<string, IRole> = {};
    for (const d of docs) bySlug[d.slug] = d;
    roleCache = { at: now, bySlug };
    return bySlug;
}

export async function getRoleBySlug(slug: string | null | undefined): Promise<IRole | null> {
    if (!slug) return null;
    return (await loadRoles())[slug.toLowerCase()] ?? null;
}

export async function listAllRoles(): Promise<IRole[]> {
    return Object.values(await loadRoles());
}

/** Roles with the number of users assigned to each (admin UI). Always reads fresh counts. */
export async function listRolesWithCounts(): Promise<Array<IRole & { userCount: number }>> {
    const roles = await listAllRoles();
    await connectToDatabase();
    const counts = await User.aggregate<{ _id: string; count: number }>([{ $group: { _id: "$role", count: { $sum: 1 } } }]);
    const bySlug = new Map(counts.map((c) => [String(c._id), c.count]));
    return roles.map((r) => ({ ...r, userCount: bySlug.get(r.slug) ?? 0 }));
}

/** Slugs of roles that grant a page ("who can do X" queries, e.g. notify every manager). */
export async function roleSlugsGrantingPage(pageSlug: string, canAccess: (role: IRole, page: string) => boolean): Promise<string[]> {
    return (await listAllRoles()).filter((r) => canAccess(r, pageSlug)).map((r) => r.slug);
}
