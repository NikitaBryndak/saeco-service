import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getRoleBySlug } from "@/lib/role-cache";
import { canAccessPage, isAdmin } from "@/lib/role-eval";

/** Server-side gate for a catalog page, checked against the live role rather than the session token. */
export async function requirePage(slug: string) {
    const session = await getServerSession(authOptions);
    if (!session?.user || session.user.disabled) redirect("/login");
    if (!canAccessPage(await getRoleBySlug(session.user.role), slug)) redirect("/dashboard");
    return { admin: isAdmin(session.user.role) };
}
