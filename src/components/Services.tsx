import Image from "next/image";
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
              <div className="relative mb-6 h-16 w-16">
                <Image
                  src={service.image}
                  alt=""
                  fill
                  className="object-contain"
                  sizes="64px"
                />
              </div>

              <p className="mb-2 text-xs font-bold uppercase tracking-widest text-accent-bright lg:min-h-8">
                {service.subtitle}
              </p>
              <h3 className="mb-3 text-xl font-bold text-white lg:min-h-14">{service.title}</h3>
              <p className="mb-8 text-sm leading-relaxed text-muted">{service.description}</p>

              <div className="mt-auto border-t border-line pt-6">
                <p className="mb-5 text-3xl font-bold tracking-tight text-white">{service.price}</p>
                <a
                  href="tel:+380677566376"
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-line px-4 py-3.5 text-xs font-bold uppercase tracking-wide whitespace-nowrap text-white transition-all duration-300 group-hover:border-accent group-hover:bg-accent"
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
