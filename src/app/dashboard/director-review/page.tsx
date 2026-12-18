import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import JobsBoard from "@/components/cabinet/JobsBoard";
import { authOptions } from "@/lib/auth";
import { getRoleBySlug } from "@/lib/role-cache";
import { canAccessPage } from "@/lib/role-eval";

export default async function DirectorReviewPage() {
    const session = await getServerSession(authOptions);
    if (!session?.user?.phoneNumber || session.user.disabled) redirect("/login");
    if (!canAccessPage(await getRoleBySlug(session.user.role), "director-review")) redirect("/");
    return <JobsBoard mode="front" isAdmin={session.user.role === "admin"} director />;
}
