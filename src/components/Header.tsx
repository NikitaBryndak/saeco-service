"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { Phone } from "lucide-react";

const NAV = [
  { id: "services", label: "Послуги" },
  { id: "real-services", label: "Товар" },
  { id: "contact", label: "Контакти" },
];

export default function Header() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 24);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = isMenuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMenuOpen]);

  const closeMenu = () => setIsMenuOpen(false);

  return (
    <>
      <header
        className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
          isMenuOpen
            ? "bg-background border-b border-line py-2"
            : scrolled
            ? "bg-background/85 backdrop-blur-md border-b border-line py-2"
            : "bg-transparent py-4"
        }`}
      >
        <div className="container mx-auto px-4 md:px-6 flex items-center justify-between">
          <Link
            href="/"
            className="relative block h-12 w-40 md:h-14 md:w-48"
            onClick={() => {
              closeMenu();
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            <Image
              src="/image/kfix-logo.png"
              alt="KFix Service"
              fill
              className="object-contain object-left"
              priority
              sizes="192px"
            />
          </Link>

          <nav className="hidden md:flex items-center gap-8" aria-label="Основна навігація">
            {NAV.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="relative group text-sm uppercase tracking-widest font-medium text-foreground/80 hover:text-foreground transition-colors"
              >
                {item.label}
                <span className="absolute -bottom-1 left-0 h-0.5 w-0 bg-accent transition-all duration-300 group-hover:w-full" />
              </a>
            ))}
            <a
              href="tel:+380689070070"
              className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-bold uppercase tracking-wider text-on-accent transition-colors hover:bg-accent-bright"
            >
              <Phone className="w-4 h-4" aria-hidden="true" />
              Зв&apos;язатися
            </a>
          </nav>

          <div className="flex items-center gap-2 md:hidden">
            <a
              href="tel:+380689070070"
              aria-label="Подзвонити"
              className="p-2 text-accent-bright hover:text-foreground transition-colors"
            >
              <Phone className="w-6 h-6" />
            </a>
            <button
              type="button"
              className="p-2 text-foreground"
              onClick={() => setIsMenuOpen((v) => !v)}
              aria-label={isMenuOpen ? "Закрити меню" : "Відкрити меню"}
              aria-expanded={isMenuOpen}
              aria-controls="mobile-menu"
            >
              <span className="relative flex h-5 w-6 flex-col justify-between" aria-hidden="true">
                <span className={`h-0.5 w-full bg-white transition-all duration-300 ${isMenuOpen ? "translate-y-[9px] rotate-45" : ""}`} />
                <span className={`h-0.5 w-full bg-white transition-opacity duration-300 ${isMenuOpen ? "opacity-0" : ""}`} />
                <span className={`h-0.5 w-full bg-white transition-all duration-300 ${isMenuOpen ? "-translate-y-[9px] -rotate-45" : ""}`} />
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile menu: kept outside <header> so the header's backdrop-filter doesn't clip this fixed layer */}
      <div
        id="mobile-menu"
        inert={!isMenuOpen}
        aria-hidden={!isMenuOpen}
        className={`fixed inset-0 z-40 overflow-y-auto overscroll-contain bg-background px-4 pb-8 pt-24 md:hidden ${
          isMenuOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <nav className="flex flex-col items-center gap-6 text-center" aria-label="Мобільна навігація">
        {NAV.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            onClick={closeMenu}
            className="text-3xl font-light uppercase tracking-widest text-foreground hover:text-accent-bright transition-colors"
          >
            {item.label}
          </a>
        ))}
        <a
          href="tel:+380689070070"
          className="mt-2 inline-flex max-w-full items-center gap-3 rounded-full bg-accent px-6 py-3 text-lg font-bold uppercase tracking-wider text-on-accent"
        >
          <Phone className="w-5 h-5" aria-hidden="true" />
          Подзвонити
        </a>
        </nav>
      </div>
    </>
  );
}
