import Image from "next/image";
import Link from "next/link";
import { PageHeader } from "@/components/cabinet/ui";

/** Frame for the standalone public pages (request, tracking, sign-in…): same tokens and header band as the cabinet. */
export default function Shell({ title, subtitle, photo, position, children, wide = false }: { title?: string; subtitle?: string; photo?: string; position?: string; children: React.ReactNode; wide?: boolean }) {
    return (
        <div className="cab">
            <div className="top" style={{ justifyContent: "space-between" }}>
                <Link href="/" className="brand" aria-label="Saeco Service — на головну" style={{ position: "relative", width: 150, height: 36, display: "block" }}>
                    <Image src="/image/logo.png" alt="Saeco Service" fill sizes="150px" priority style={{ objectFit: "contain", objectPosition: "left" }} />
                </Link>
                <Link href="/" className="mute" style={{ fontSize: 14 }}>← На сайт</Link>
            </div>
            <main className="page" style={{ maxWidth: wide ? 1000 : 720 }}>
                {title && <PageHeader title={title} lead={subtitle} photo={photo} position={position} />}
                {children}
            </main>
        </div>
    );
}
