import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import JobsBoard from "@/components/cabinet/JobsBoard";

export default async function WorkshopPage() {
    const session = await getServerSession(authOptions);
    return <JobsBoard mode="workshop" isAdmin={session?.user?.role === "admin"} />;
}
