import { getServerSession } from "next-auth";
import { notFound } from "next/navigation";
import { authOptions } from "@/lib/auth";
import BooksView from "../../books/BooksView";
import "../../books/books.css";

export default async function AdminTransfersPage() {
    const session = await getServerSession(authOptions);
    if (session?.user?.role !== "admin" || session.user.disabled) notFound();
    return <BooksView section="transfers" />;
}
