import { CatalogPanel } from "@/components/cabinet/resources/CatalogPanel";
import { requirePage } from "@/lib/page-access";

export default async function Page() {
    await requirePage("services");
    return <CatalogPanel kinds={["work"]} groupBy="category" heading={{ title: "Послуги", lead: "Ремонт, заміна, оренда та інші послуги з цінами." }} />;
}
