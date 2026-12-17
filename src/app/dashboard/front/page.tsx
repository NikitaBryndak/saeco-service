import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import JobsBoard from "@/components/cabinet/JobsBoard";

export default async function FrontPage() {
    const session = await getServerSession(authOptions);
    return <JobsBoard mode="front" isAdmin={session?.user?.role === "admin"} />;
}
