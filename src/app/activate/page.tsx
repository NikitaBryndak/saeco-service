import type { Metadata } from "next";
import { Suspense } from "react";
import Shell from "@/components/public/Shell";
import { ActivateForm } from "@/components/public/AuthForms";

export const metadata: Metadata = { title: "Активація акаунта | KFix Service", robots: { index: false, follow: false } };

export default function ActivatePage() {
    return (
        <Shell title="Активація акаунта" subtitle="Задайте пароль, щоб відкрити свій кабінет." photo="/image/geminis.jpg" position="50% 60%">
            <Suspense><ActivateForm /></Suspense>
        </Shell>
    );
}
