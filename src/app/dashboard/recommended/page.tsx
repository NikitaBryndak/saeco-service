import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getRoleBySlug } from "@/lib/role-cache";
import { canAccessPage } from "@/lib/role-eval";
import { PartOrdersPanel } from "@/components/cabinet/resources/PartOrdersPanel";

export default async function RecommendedOrdersPage() {
    const session = await getServerSession(authOptions);
    if (!session?.user || session.user.disabled) redirect("/login");
    // The list is read from the parts API, which is gated by "resources".
    if (!canAccessPage(await getRoleBySlug(session.user.role), "resources")) redirect("/dashboard");
    return <PartOrdersPanel recommended />;
}
