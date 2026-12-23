import { CatalogPanel } from "@/components/cabinet/resources/CatalogPanel";
import { requirePage } from "@/lib/page-access";

export default async function Page() {
    await requirePage("warehouse");
    return <CatalogPanel kinds={["goods", "part"]} groupBy="category" heading={{ title: "Складські товари", lead: "Усі товари та запчастини з категоріями." }} />;
}
