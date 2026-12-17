import type { Metadata } from "next";
import Shell from "@/components/public/Shell";
import RequestForm from "@/components/public/RequestForm";

export const metadata: Metadata = {
    title: "Заявка на ремонт кавомашини | Saeco сервіс",
    description: "Залиште заявку на ремонт кавомашини в Хмельницькому — менеджер зв'яжеться з вами.",
    alternates: { canonical: "/request" },
};

export default function RequestPage() {
    return (
        <Shell title="Заявка на ремонт" subtitle="Опишіть проблему — менеджер зв'яжеться з вами, а ви зможете стежити за ремонтом онлайн." photo="/image/machine.jpg" position="50% 35%">
            <RequestForm />
        </Shell>
    );
}
