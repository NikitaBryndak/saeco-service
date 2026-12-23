import { ArrowUpRight } from "lucide-react";
import SectionHeading from "./SectionHeading";

const services = [
  {
    id: 1,
    title: "Терміновий ремонт",
    subtitle: "Для безвідкладних ситуацій",
    price: "від 250 грн",
    image: "/image/warning.png",
    buttonText: "Замовити ремонт",
    description: "Ремонт виконується протягом одного робочого дня.",
  },
  {
    id: 2,
    title: "Діагностика кавомашин",
    subtitle: "Та засоби догляду",
    price: "від 350 грн",
    image: "/image/cog.png",
    buttonText: "Замовити діагностику",
    description: "Повна діагностика та підбір засобів для чищення і догляду.",
  },
  {
    id: 3,
    title: "Ремонт кавомашин",
    subtitle: "Будь-якої складності",
    price: "від 790 грн",
    image: "/image/coffee-machine.png",
    buttonText: "Дізнатись більше",
    description: "Saeco, Delonghi, Siemens, Krups, Philips, Bosch, Jura та інші бренди.",
  },
  {
    id: 4,
    title: "Оренда кавомашин",
    subtitle: "Для бізнесу та офісу",
    price: "від 1000 грн",
    image: "/image/handshake.png",
    buttonText: "Орендувати",
    description: "Ідеальне рішення для офісів, кафе та заходів будь-якого масштабу.",
  },
];

export default function Services() {
  return (
    <section id="services" className="relative py-20 md:py-28">
      <div className="container mx-auto px-4 md:px-6">
        <SectionHeading eyebrow="Послуги" title="Усе для вашої кавомашини">
          Повний спектр послуг для кавового обладнання — від термінового ремонту
          до регулярного обслуговування.
        </SectionHeading>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
          {services.map((service) => (
            <article
              key={service.id}
              className="group relative flex flex-col rounded-2xl border border-line bg-surface p-7 transition-colors duration-300 hover:border-accent/60 hover:bg-surface-2"
            >
              <div className="mb-6 grid h-16 w-16 place-items-center rounded-2xl bg-accent/12" aria-hidden="true">
                {/* The icons are one-colour PNGs: used as a mask so they take the brand coral. */}
                <span className="h-9 w-9 bg-accent-bright mask-contain mask-center mask-no-repeat" style={{ maskImage: `url(${service.image})` }} />
              </div>

              <p className="mb-2 text-xs font-bold uppercase tracking-widest text-accent-bright">
                {service.subtitle}
              </p>
              <h3 className="mb-3 text-xl font-bold text-foreground">{service.title}</h3>
              <p className="mb-8 text-sm leading-relaxed text-muted">{service.description}</p>

              <div className="mt-auto border-t border-line pt-6">
                <p className="mb-5 text-3xl font-bold tracking-tight text-foreground">{service.price}</p>
                <a
                  href="tel:+380677566376"
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-line px-4 py-3.5 text-xs font-bold uppercase tracking-wide whitespace-nowrap text-foreground transition-all duration-300 group-hover:border-accent group-hover:bg-accent group-hover:text-on-accent"
                >
                  {service.buttonText}
                  <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
