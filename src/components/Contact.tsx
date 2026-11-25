import { Send, Phone, PhoneCall, Instagram, Mail, Clock } from "lucide-react";
import SectionHeading from "./SectionHeading";

const linkClass = "flex items-center gap-3 text-lg font-medium text-gray-200 transition-colors hover:text-white";

export default function Contact() {
  return (
    <section id="contact" className="relative border-t border-line py-20 md:py-28">
      <div className="container mx-auto px-4 md:px-6">
        <SectionHeading eyebrow="Контакти" title="Давайте будемо на зв'язку">
          Завжди раді допомогти з будь-якими питаннями щодо кавового обладнання та товарів для нього.
        </SectionHeading>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="relative h-[420px] overflow-hidden rounded-2xl border border-line lg:col-span-7 lg:h-auto lg:min-h-[560px]">
            <iframe
              title="Карта: вул. Подільська, 171, Хмельницький"
              src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d2595.298968467384!2d26.998903063880554!3d49.422161580837376!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x473206518fe5946f%3A0xc2dd091979bfd0b6!2z0YPQuy4g0J_QvtC00L7Qu9GM0YHQutCw0Y8sIDE3MSwg0KXQvNC10LvRjNC90LjRhtC60LjQuSwg0KXQvNC10LvRjNC90LjRhtC60LDRjyDQvtCx0LvQsNGB0YLRjCwg0KPQutGA0LDQuNC90LAsIDI5MDAw!5e0!3m2!1sru!2suk!4v1714323834025!5m2!1sru!2suk"
              width="100%"
              height="100%"
              style={{ border: 0 }}
              allowFullScreen
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              className="absolute inset-0 grayscale-[0.6] transition-all duration-700 hover:grayscale-0"
            ></iframe>
            <div className="absolute bottom-4 left-4 right-4 rounded-xl border border-line bg-background/90 px-5 py-4 backdrop-blur-md md:max-w-xs">
              <p className="text-sm font-medium text-white md:text-base">
                м. Хмельницький, вул. Подільська, 171/1
              </p>
              <a
                href="https://maps.app.goo.gl/qJdkE2hdf2TnL4Nb7"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-block text-xs font-bold uppercase tracking-wider text-accent-bright hover:underline md:text-sm"
              >
                Прокласти маршрут
              </a>
            </div>
          </div>

          <div className="flex flex-col gap-5 lg:col-span-5">
            <div className="rounded-2xl border border-line bg-surface p-7">
              <h3 className="mb-5 flex items-center gap-3 text-sm font-bold uppercase tracking-widest text-accent-bright">
                <Phone className="h-4 w-4" aria-hidden="true" />
                Подзвонити
              </h3>
              <div className="space-y-3">
                <a
                  href="tel:+380689070070"
                  className="block text-3xl font-bold tracking-tight text-white transition-colors hover:text-accent-bright"
                >
                  +38 068 90 700 70
                </a>
                <a
                  href="tel:+380969962525"
                  className="block text-2xl font-medium tracking-tight text-gray-300 transition-colors hover:text-white"
                >
                  +38 096 99 625 25
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5">
              <div className="rounded-2xl border border-line bg-surface p-6">
                <h3 className="mb-5 text-sm font-bold uppercase tracking-widest text-accent-bright">Написати</h3>
                <div className="space-y-3">
                  <a href="mailto:khmsaeco@gmail.com" className={linkClass}>
                    <Mail className="h-5 w-5 shrink-0 text-secondary-bright" aria-hidden="true" />
                    khmsaeco@gmail.com
                  </a>
                  <a href="https://t.me/saeco_khmel" target="_blank" rel="noopener noreferrer" className={linkClass}>
                    <Send className="h-5 w-5 shrink-0 text-secondary-bright" aria-hidden="true" />
                    @saeco_khmel
                  </a>
                  <a href="viber://chat?number=+380969962525" className={linkClass}>
                    <PhoneCall className="h-5 w-5 shrink-0 text-secondary-bright" aria-hidden="true" />
                    Viber
                  </a>
                </div>
              </div>

              <div className="rounded-2xl border border-line bg-surface p-6">
                <h3 className="mb-5 flex items-center gap-3 text-sm font-bold uppercase tracking-widest text-accent-bright">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                  Графік
                </h3>
                <dl className="space-y-3 text-base">
                  <div>
                    <dt className="text-sm text-muted">Пн–Пт</dt>
                    <dd className="font-bold text-white">9:00 – 18:00</dd>
                  </div>
                  <div>
                    <dt className="text-sm text-muted">Сб–Нд</dt>
                    <dd className="font-bold text-white">За домовленістю</dd>
                  </div>
                </dl>
              </div>
            </div>

            <a
              href="https://www.instagram.com/saeco_khmel/?utm_source=qr&igsh=MXZ4amZ5Z2ZkZmtheg%3D%3D"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-4 rounded-2xl border border-line bg-surface p-6 transition-colors hover:border-accent/60 hover:bg-surface-2"
            >
              <Instagram className="h-7 w-7 text-accent-bright" aria-hidden="true" />
              <span className="text-xl font-bold text-white">Instagram</span>
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
