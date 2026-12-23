import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getRoleBySlug } from "@/lib/role-cache";
import { canAccessPage } from "@/lib/role-eval";
import ClientsView from "@/components/cabinet/ClientsView";

export default async function ClientsPage() {
    const session = await getServerSession(authOptions);
    if (!session?.user || session.user.disabled) redirect("/login");
    if (!canAccessPage(await getRoleBySlug(session.user.role), "clients")) redirect("/dashboard");
    return <ClientsView />;
}
