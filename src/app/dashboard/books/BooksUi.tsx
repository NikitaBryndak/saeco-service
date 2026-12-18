import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function BooksPager({ page, limit, total, onPage }: { page: number; limit: number; total: number; onPage: (page: number) => void }) {
    const pages = Math.max(1, Math.ceil(total / limit));
    if (pages <= 1 && page === 1) return null;
    return <nav className="row books-pager" aria-label="Сторінки результатів">
        <button type="button" className="btn g s" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={16} aria-hidden="true" /> Попередня</button>
        <span className="mute">{page} / {pages}</span>
        <button type="button" className="btn g s" disabled={page >= pages} onClick={() => onPage(page + 1)}>Наступна <ChevronRight size={16} aria-hidden="true" /></button>
    </nav>;
}

export function BooksField({ label, children }: { label: string; children: ReactNode }) {
    return <label className="fld books-field"><span>{label}</span>{children}</label>;
}
