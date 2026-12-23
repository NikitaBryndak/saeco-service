import { Hammer } from "lucide-react";
import { Empty, PageHeader } from "@/components/cabinet/ui";

export default function ProductsPage() {
    return (
        <>
            <PageHeader title="Продукція" />
            <div className="card">
                <Empty icon={<Hammer size={26} aria-hidden="true" />} title="Розділ у розробці">Тут з&apos;явиться робота магазину з продукцією.</Empty>
            </div>
        </>
    );
}
