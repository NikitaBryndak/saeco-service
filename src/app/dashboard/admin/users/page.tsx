import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import UsersAdmin from "@/components/cabinet/UsersAdmin";

export default async function UsersPage() {
    const session = await getServerSession(authOptions);
    return <UsersAdmin self={session?.user?.phoneNumber ?? ""} />;
}
