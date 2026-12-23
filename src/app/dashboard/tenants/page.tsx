import TenantsView from "@/components/cabinet/finance/TenantsView";
import { requirePage } from "@/lib/page-access";

export default async function Page() {
    const { admin } = await requirePage("tenants");
    return <TenantsView bankAllowed={admin} />;
}
