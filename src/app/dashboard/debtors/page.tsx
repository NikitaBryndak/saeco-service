import DebtorsView from "@/components/cabinet/finance/DebtorsView";
import { requirePage } from "@/lib/page-access";

export default async function Page() {
    await requirePage("debtors");
    return <DebtorsView />;
}
