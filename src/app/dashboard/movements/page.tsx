import MovementsView from "@/components/cabinet/finance/MovementsView";
import { requirePage } from "@/lib/page-access";

export default async function Page() {
    await requirePage("movements");
    return <MovementsView />;
}
