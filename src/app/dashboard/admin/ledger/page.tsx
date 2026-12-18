import { getServerSession } from "next-auth";
import { notFound } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { reportDays } from "@/lib/books/dates";
import BooksLedgerView from "../../books/BooksLedgerView";
import "../../books/books.css";

export default async function AdminLedgerPage() {
    const session = await getServerSession(authOptions);
    if (session?.user?.role !== "admin" || session.user.disabled) notFound();
    return <div className="books col">
        <header className="books-board-heading"><h1>Бухгалтерський журнал</h1><p className="mute">GR · готівка / BO · банк / VK · виємка</p></header>
        <BooksLedgerView initialPeriod={reportDays(new Date())} />
    </div>;
}
