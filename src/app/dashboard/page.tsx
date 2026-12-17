import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { DIRECTOR_SCOPE, homePathFor } from "@/config/access";
import { authOptions } from "@/lib/auth";
import { ClientOverview, ManagerOverview, MasterOverview, SystemOverview } from "@/components/cabinet/Overview";

/** Role-aware landing: the overview that matches the pages the session may open. */
export default async function DashboardHome() {
    const session = await getServerSession(authOptions);
    const pages = session?.user?.allowedPages ?? [];
    const isAdmin = session?.user?.role === "admin";
    if (pages.includes("front-jobs")) return (<><ManagerOverview isAdmin={isAdmin} />{isAdmin && <SystemOverview />}</>);
    if (pages.includes("workshop-queue")) return <MasterOverview />;
    if (pages.includes("my-orders")) return <ClientOverview />;
    if (pages.includes(DIRECTOR_SCOPE)) redirect(homePathFor(pages));
    return <p className="mute">Для вашого акаунта поки немає доступних розділів. Зверніться до адміністратора.</p>;
}
