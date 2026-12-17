import type { Metadata } from "next";
import { Suspense } from "react";
import Shell from "@/components/public/Shell";
import { LoginForm } from "@/components/public/AuthForms";

export const metadata: Metadata = { title: "Вхід | Saeco сервіс", robots: { index: false, follow: false } };

export default function LoginPage() {
    return (
        <Shell title="Вхід" subtitle="Для клієнтів та співробітників сервісу." photo="/image/home-background.jpg" position="50% 45%">
            <Suspense><LoginForm /></Suspense>
        </Shell>
    );
}
