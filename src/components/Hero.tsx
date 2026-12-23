import Image from "next/image";
import { Phone, ArrowDown, MapPin } from "lucide-react";

const facts = [
  { value: "від 250 грн", label: "Терміновий ремонт" },
  { value: "1 день", label: "Для безвідкладних ситуацій" },
  { value: "Пн–Пт 9:00–18:00", label: "Графік роботи" },
];

export default function Hero() {
  return (
    <section
      id="home"
      className="relative isolate flex min-h-[100svh] w-full items-end overflow-hidden md:items-center"
    >
      <div className="absolute inset-0 -z-10">
        <Image
          src="/image/machine.jpg"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/75 to-background/10 md:bg-gradient-to-r md:from-background md:from-20% md:via-background/70 md:via-45% md:to-transparent md:to-75%" />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-transparent via-30% to-background/70" />
      </div>

      <div className="container mx-auto px-4 md:px-6 pt-32 pb-12 md:pb-16">
        <div className="max-w-3xl">
          <p className="mb-6 flex items-center gap-3 text-xs font-bold uppercase tracking-[0.25em] text-accent-bright">
            <span className="h-px w-8 bg-accent" aria-hidden="true" />
            Сервіс кавового обладнання · Хмельницький
          </p>

          <h1 className="text-5xl font-bold leading-[1.05] tracking-tight text-foreground sm:text-6xl lg:text-7xl">
            Ремонт кавомашин <span className="text-accent-bright">у&nbsp;Хмельницькому</span>
          </h1>

          <p className="mt-6 max-w-xl text-lg leading-relaxed text-foreground/80 md:text-xl">
            Професійний ремонт та обслуговування кавового обладнання Saeco, DeLonghi,
            Philips, Jura та інших брендів. Ми повертаємо смак вашій каві.
          </p>

          <div className="mt-10 flex flex-col flex-wrap gap-4 sm:flex-row">
            <a
              href="tel:+380689070070"
              className="inline-flex items-center justify-center gap-3 rounded-full bg-accent px-8 py-4 text-base font-bold uppercase tracking-wider text-on-accent shadow-lg shadow-accent/25 transition-all hover:bg-accent-bright hover:shadow-accent/40"
            >
              <Phone className="h-5 w-5" aria-hidden="true" />
              Подзвонити
            </a>
            <a
              href="/request"
              className="inline-flex items-center justify-center gap-3 rounded-full border border-accent/60 px-8 py-4 text-base font-bold uppercase tracking-wider text-foreground transition-colors hover:bg-accent/20"
            >
              Заявка на ремонт
            </a>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-3 text-sm text-foreground/80">
            <a
              href="https://maps.app.goo.gl/sG3cfGpuL8hFi9LP6"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 transition-colors hover:text-foreground"
            >
              <MapPin className="h-4 w-4 text-accent-bright" aria-hidden="true" />
              вул. Подільська, 171/1, Хмельницький
            </a>
            <a href="#services" className="inline-flex items-center gap-2 transition-colors hover:text-foreground">
              Наші послуги
              <ArrowDown className="h-4 w-4 text-accent-bright" aria-hidden="true" />
            </a>
          </div>
        </div>

        <dl className="mt-14 grid max-w-3xl grid-cols-1 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-3">
          {facts.map((fact) => (
            <div key={fact.label} className="bg-background/70 px-6 py-5 backdrop-blur-md">
              <dt className="sr-only">{fact.label}</dt>
              <dd className="text-xl font-bold text-foreground">{fact.value}</dd>
              <p className="mt-1 text-sm text-muted" aria-hidden="true">
                {fact.label}
              </p>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
