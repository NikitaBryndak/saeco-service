import type { Metadata } from "next";
import Shell from "@/components/public/Shell";
import { RegisterForm } from "@/components/public/AuthForms";

export const metadata: Metadata = { title: "Реєстрація | KFix Service", robots: { index: false, follow: false } };

export default function RegisterPage() {
    return (
        <Shell title="Реєстрація" subtitle="Підтвердіть номер телефону, щоб бачити свої ремонти в кабінеті." photo="/image/geminis.jpg" position="50% 40%">
            <RegisterForm />
        </Shell>
    );
}
