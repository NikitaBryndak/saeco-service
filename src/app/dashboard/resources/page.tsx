import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getRoleBySlug } from "@/lib/role-cache";
import { canAccessPage } from "@/lib/role-eval";
import { ResourcesPage } from "@/components/cabinet/resources/ResourcesPage";

export default async function Page() {
    const session = await getServerSession(authOptions);
    if (!session?.user || session.user.disabled) redirect("/login");
    if (!canAccessPage(await getRoleBySlug(session.user.role), "resources")) redirect("/dashboard");
    return <ResourcesPage />;
}
