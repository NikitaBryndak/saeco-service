import { Phone } from "lucide-react";

export default function Footer() {
  return (
    <>
      <footer className="border-t border-line bg-deep pb-24 pt-10 md:pb-10">
        <div className="container mx-auto flex flex-col gap-6 px-4 text-sm text-muted md:flex-row md:items-center md:justify-between md:px-6">
          <div className="flex flex-col gap-1">
            <p className="font-bold text-foreground">KFix Service · Хмельницький</p>
            <p>вул. Подільська, 171/1 · Пн–Пт 9:00–18:00</p>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 font-bold">
            <a href="tel:+380689070070" className="text-accent-bright transition-colors hover:text-foreground">
              +38 068 90 700 70
            </a>
            <a href="tel:+380969962525" className="text-foreground transition-colors hover:text-accent-bright">
              +38 096 99 625 25
            </a>
          </div>
        </div>
      </footer>

      <a
        href="tel:+380689070070"
        aria-label="Подзвонити"
        className="fixed bottom-5 right-5 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-accent text-on-accent shadow-lg shadow-accent/30 transition-colors hover:bg-accent-bright md:hidden"
      >
        <Phone className="h-6 w-6" aria-hidden="true" />
      </a>
    </>
  );
}
