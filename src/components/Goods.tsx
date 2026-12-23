import Image from "next/image";
import { Phone } from "lucide-react";
import SectionHeading from "./SectionHeading";

const goods = [
  {
    id: 1,
    title: "Кавомашини Б/У",
    description: "Великий вибір якісних вживаних кавомашин за доступними цінами. Перевірені та готові до роботи.",
    image: "/image/machine.jpg",
    phone: "+380677566376",
    buttonText: "Перевірити в наявності",
    price: "від 4650 грн",
  },
  {
    id: 2,
    title: "Кава та чай Gemini",
    description: "Пропонуємо моносорта, купажі, дріпи та чай для використання вдома, в офісі, кав'ярні та ресторанах.",
    image: "/image/geminis.jpg",
    phone: "+380969962525",
    buttonText: "Замовити каву",
    price: "від 205 грн",
  },
  {
    id: 3,
    title: "Чай Світ Чаю",
    description: "Пропонуємо 250+ видів чаю з усього світу. Замовлення від 300 грам — доставка безкоштовна.",
    image: "/image/tea.jpg",
    phone: "+380969962525",
    buttonText: "Замовити чай",
    price: "від 150 грн",
  },
  {
    id: 4,
    title: "Засоби догляду",
    description: "Необхідні засоби для чищення та догляду за кавовим обладнанням. Підтримуйте смак кави в ідеальному стані.",
    image: "/image/repairs.jpg",
    phone: "+380689070070",
    buttonText: "Замовити засоби",
    price: "від 160 грн",
  },
];

export default function Goods() {
  return (
    <section id="real-services" className="relative border-t border-line bg-deep py-20 md:py-28">
      <div className="container mx-auto px-4 md:px-6">
        <SectionHeading eyebrow="Товар" title="Кавомашини, кава, чай і догляд">
          Широкий вибір кавомашин, кави, чаю та засобів догляду за кавовим обладнанням.
        </SectionHeading>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {goods.map((item) => (
            <article
              key={item.id}
              className="group relative flex min-h-[420px] overflow-hidden rounded-2xl border border-line"
            >
              <Image
                src={item.image}
                alt={item.title}
                fill
                className="object-cover transition-transform duration-700 group-hover:scale-105"
                sizes="(max-width: 768px) 100vw, 50vw"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-background/95 via-background/65 to-background/10" />

              <span className="absolute right-5 top-5 rounded-full border border-white/20 bg-background/75 px-4 py-1.5 text-sm font-bold text-foreground backdrop-blur-md">
                {item.price}
              </span>

              <div className="relative z-10 mt-auto flex w-full flex-col items-start p-7">
                <h3 className="mb-3 text-3xl font-bold text-foreground">{item.title}</h3>
                <p className="mb-6 max-w-md text-base leading-relaxed text-foreground/80">
                  {item.description}
                </p>
                <a
                  href={`tel:${item.phone}`}
                  className="inline-flex items-center gap-2 rounded-full bg-accent px-6 py-3 text-sm font-bold uppercase tracking-wider text-on-accent transition-colors hover:bg-accent-bright"
                >
                  <Phone className="h-4 w-4" aria-hidden="true" />
                  {item.buttonText}
                </a>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
