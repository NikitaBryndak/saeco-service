import { CatalogPanel } from "@/components/cabinet/resources/CatalogPanel";
import { requirePage } from "@/lib/page-access";

export default async function Page() {
    await requirePage("spare-parts");
    return <CatalogPanel kinds={["part"]} groupBy="brand" heading={{ title: "Запчастини", lead: "Розподіл по групах за ТМ кавомашин." }} />;
}
