import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { DIRECTOR_SCOPE } from "@/config/access";
import { authOptions } from "@/lib/auth";
import { getRoleBySlug } from "@/lib/role-cache";
import { canAccessPage } from "@/lib/role-eval";

export default async function DirectorPage() {
    const session = await getServerSession(authOptions);
    if (!session?.user?.phoneNumber || session.user.disabled) redirect("/login");
    if (!canAccessPage(await getRoleBySlug(session.user.role), DIRECTOR_SCOPE)) redirect("/");
    return <p className="mute">Інтерфейс черги пристроїв ще не підключено.</p>;
}
