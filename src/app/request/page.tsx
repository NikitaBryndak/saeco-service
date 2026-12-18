import type { Metadata } from "next";
import RequestForm from "@/components/public/RequestForm";

export const metadata: Metadata = {
    title: "Заявка на ремонт кавомашини | Saeco сервіс",
    description: "Залиште заявку на ремонт кавомашини в Хмельницькому — менеджер зв'яжеться з вами.",
    alternates: { canonical: "/request" },
};

export default function RequestPage() {
    return <RequestForm />;
}
