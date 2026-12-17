import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import Shell from "@/components/cabinet/Shell";
import { navGroups } from "@/components/cabinet/nav";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.phoneNumber || session.user.disabled) redirect("/login");
    const groups = navGroups(session.user.allowedPages);
    const hasJobs = session.user.allowedPages.some((p) => ["my-orders", "front-jobs", "workshop-queue"].includes(p));
    return (
        <div className="cab">
            <Shell user={{ name: session.user.name ?? "", role: session.user.role }} groups={groups} showBell={hasJobs}>{children}</Shell>
        </div>
    );
}
