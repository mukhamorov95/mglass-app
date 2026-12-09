import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import { MESSENGERS, MessengerLinks } from "@/components/Messengers";
import { Quiz, type KindChoice } from "@/components/Quiz";
import { Container, SectionTitle } from "@/components/ui";
import type { Kind, Opening } from "@/content/prices.generated";
import { PRICES } from "@/content/prices.generated";
import { WORKS } from "@/content/photos";
import { SITE } from "@/lib/site";

import { lowPrice, lowTurnkey, rub } from "@/lib/prices";

export { lowPrice, lowTurnkey };

export function PriceFrom({ kinds, opening, className = "" }: { kinds?: Kind[]; opening?: Opening; className?: string }) {
  return (
    <p className={`text-lg ${className}`}>
      <span className="font-bold tabular-nums">от {rub(lowPrice(kinds, opening))}</span>{" "}
      <span className="text-sm text-muted">за изделие, замер и монтаж — по желанию. Цену по вашим параметрам покажет расчёт ниже</span>
    </p>
  );
}

// Цифры о компании — только из lib/site.ts (подтверждены владельцем) и из статистики приложения.
export function Proof({ className = "" }: { className?: string }) {
  const items: [string, string][] = [
    [SITE.orders, "заказов с 2019 года"],
    [String(SITE.stats.ordersThisYear), `заказов в ${SITE.stats.year} году`],
    [`${SITE.warrantyMonths} мес.`, "гарантия по договору"],
    [SITE.leadTime.replace(" рабочих дней", " раб. дн."), "срок производства"],
  ];
  return (
    <dl className={`grid max-w-xl grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4 sm:gap-x-4 ${className}`}>
      {items.map(([v, label]) => (
        <div key={label} className="border-l-2 border-brass/60 pl-3">
          <dt className="sr-only">{label}</dt>
          <dd className="text-base font-bold leading-tight tabular-nums">{v}</dd>
          <dd className="mt-0.5 text-xs leading-snug text-muted">{label}</dd>
        </div>
      ))}
    </dl>
  );
}

export function QuizSection({
  title = "Расчёт стоимости",
  sub = "Узнайте стоимость стеклянной перегородки по вашим параметрам в 2-х ценовых категориях",
  kind,
  opening,
}: {
  title?: string;
  sub?: string;
  kind?: KindChoice;
  opening?: Opening;
}) {
  return (
    <section id="zayavka" className="scroll-mt-28 py-12 sm:py-16">
      <Container>
        <div className="grid gap-8 rounded-3xl bg-ink p-6 text-white sm:p-10 lg:grid-cols-[1fr_1.3fr]">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
            <p className="mt-3 text-white/70">{sub}. Цену-ориентир покажем сразу, без звонка.</p>
            <p className="mt-6 text-sm text-white/70">Или позвоните:</p>
            <a href={SITE.phone.href} data-place="lead" className="text-2xl font-semibold">
              {SITE.phone.display}
            </a>
            {MESSENGERS.length > 0 && (
              <>
                <p className="mt-6 text-sm text-white/70">Или напишите — можно сразу с фото ванной и размерами:</p>
                <MessengerLinks place="lead" tone="dark" className="mt-2" />
              </>
            )}
          </div>
          <div className="rounded-2xl bg-paper p-5 text-ink sm:p-6">
            <Quiz endpoint={SITE.leadEndpoint} source={SITE.leadSource} phone={SITE.phone} metrikaId={SITE.metrikaId} defaultKind={kind} defaultOpening={opening} />
          </div>
        </div>
      </Container>
    </section>
  );
}

export function Faq({ items, title = "Частые вопросы" }: { items: { q: string; a: string }[]; title?: string }) {
  return (
    <section className="py-12 sm:py-16">
      <Container className="max-w-3xl">
        <h2 className="mb-6 text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
        <div className="divide-y divide-line rounded-2xl border border-line bg-card">
          {items.map((i) => (
            <details key={i.q} className="group px-5 py-4">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-4 font-semibold">
                <h3 className="text-base">{i.q}</h3>
                <span aria-hidden="true" className="mt-0.5 text-xl leading-none text-brass transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 leading-relaxed text-muted">{i.a}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}

export function Cards({ title, sub, items, cols = 4 }: { title: string; sub?: string; items: { title: string; text: string }[]; cols?: 2 | 3 | 4 }) {
  const grid = cols === 4 ? "sm:grid-cols-2 lg:grid-cols-4" : cols === 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2";
  return (
    <section className="py-12 sm:py-16">
      <Container>
        <SectionTitle sub={sub}>{title}</SectionTitle>
        <div className={`grid gap-4 ${grid}`}>
          {items.map((i) => (
            <div key={i.title} className="rounded-2xl border border-line bg-card p-5">
              <h3 className="font-semibold">{i.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{i.text}</p>
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}

export function Steps({ title, items }: { title: string; items: { title: string; text: string }[] }) {
  return (
    <section className="py-12 sm:py-16">
      <Container>
        <SectionTitle>{title}</SectionTitle>
        <ol className={`grid gap-4 ${items.length > 3 ? "md:grid-cols-4" : "md:grid-cols-3"}`}>
          {items.map((s, i) => (
            <li key={s.title} className="rounded-2xl border border-line bg-card p-5">
              <div className="text-sm font-semibold text-brass">{String(i + 1).padStart(2, "0")}</div>
              <h3 className="mt-2 font-semibold">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{s.text}</p>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}

// Таблица цен «от» — те же строки движка, что в квизе.
export function PriceTable() {
  const label = (k: Kind, o: Opening | null) =>
    ({ corner: "Угловая", niche: "В нишу", walkin: "Стационарная (walk-in)" })[k] + (o ? (o === "swing" ? ", распашная" : ", раздвижная") : "");
  const keys = [...new Set(PRICES.map((p) => `${p.kind}|${p.opening ?? ""}`))];
  return (
    <section className="py-12 sm:py-16">
      <Container>
        <SectionTitle sub="Пример размера, прозрачное закалённое стекло 8 мм, без доставки. Изделие — со схемой монтажа; под ключ — с нашим замером и монтажом. Посчитано нашим калькулятором.">
          Сколько стоит душевая перегородка
        </SectionTitle>
        <div className="overflow-x-auto rounded-2xl border border-line bg-card">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Вид</th>
                <th className="px-4 py-3 font-medium">Размер</th>
                <th className="px-4 py-3 font-medium">Стандарт</th>
                <th className="px-4 py-3 font-medium">Премиум</th>
                <th className="px-4 py-3 font-medium">Под ключ, стандарт</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {keys.map((key) => {
                const [k, o] = key.split("|") as [Kind, Opening | ""];
                const rows = PRICES.filter((p) => p.kind === k && (p.opening ?? "") === o);
                const b = rows.find((r) => r.tier === "budget");
                const p = rows.find((r) => r.tier === "premium");
                return (
                  <tr key={key}>
                    <td className="px-4 py-3 font-semibold">{label(k, o || null)}</td>
                    <td className="px-4 py-3 text-muted">{rows[0].size}</td>
                    <td className="px-4 py-3 tabular-nums">{b ? `от ${rub(b.from)}` : "—"}</td>
                    <td className="px-4 py-3 tabular-nums">{p ? `от ${rub(p.from)}` : "—"}</td>
                    <td className="px-4 py-3 tabular-nums">{b ? `от ${rub(b.turnkeyFrom)}` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Container>
    </section>
  );
}

export function YandexReviews() {
  return (
    <section className="py-10 sm:py-14">
      <Container className="grid gap-6 lg:grid-cols-[1fr_1.4fr] lg:items-center">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Что о нас пишут</h2>
          <p className="mt-3 leading-relaxed text-muted">Отзывы клиентов с нашей карточки на Яндекс Картах — без правок.</p>
        </div>
        <div className="overflow-hidden rounded-2xl border border-line bg-card">
          <iframe src={SITE.reviews.widgetUrl} title="Отзывы о MGLASS на Яндекс Картах" loading="lazy" className="h-[480px] w-full border-0 sm:h-[520px]" />
        </div>
      </Container>
    </section>
  );
}

export function Works({ title = "Наши работы" }: { title?: string }) {
  return (
    <section className="py-12 sm:py-16">
      <Container>
        <SectionTitle sub="Объекты, которые мы изготовили и смонтировали в Москве и области">{title}</SectionTitle>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {WORKS.map((w) => (
            <figure key={w.img.src} className="overflow-hidden rounded-2xl bg-card">
              <div className="relative aspect-[3/4]">
                <Image src={w.img} alt={w.alt} fill sizes="(max-width: 1024px) 50vw, 25vw" className="object-cover" placeholder="blur" />
              </div>
              <figcaption className="px-3 py-2.5 text-xs text-muted sm:text-sm">{w.caption}</figcaption>
            </figure>
          ))}
        </div>
      </Container>
    </section>
  );
}

// Коротко о главном — первым после заголовка: цена, срок, стекло, гарантия, где. Такой список
// поиск и нейросети берут в ответ целиком, а человек за 5 секунд понимает, подходит ли ему.
export function KeyFacts({ items, className = "" }: { items: [string, string][]; className?: string }) {
  const updated = new Date(SITE.contentUpdated).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
  return (
    <section className={`py-6 ${className}`}>
      <Container>
        <div className="rounded-2xl border border-line bg-card p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Коротко о главном</h2>
          <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {items.map(([k, v]) => (
              <div key={k} className="border-l-2 border-brass/60 pl-3">
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="mt-0.5 text-sm font-semibold leading-snug">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs text-muted">
            Цены посчитаны нашим калькулятором, обновлено <time dateTime={SITE.contentUpdated}>{updated}</time>
          </p>
        </div>
      </Container>
    </section>
  );
}

// Цены одного вида — те же строки движка, что в квизе и в общей таблице.
export function KindPriceTable({ kinds, title, sub }: { kinds: Kind[]; title: string; sub?: string }) {
  const rows = PRICES.filter((p) => kinds.includes(p.kind));
  const keys = [...new Set(rows.map((p) => `${p.kind}|${p.opening ?? ""}`))];
  const label = (k: Kind, o: string) =>
    ({ corner: "Угловая", niche: "В нишу", walkin: "Стационарное стекло (walk-in)" })[k] + (o ? (o === "swing" ? ", распашная" : ", раздвижная") : "");
  return (
    <section className="py-12 sm:py-16">
      <Container>
        <SectionTitle sub={sub ?? "Прозрачное закалённое стекло 8 мм, без доставки. Изделие — со схемой монтажа; под ключ — с нашим замером и монтажом."}>
          {title}
        </SectionTitle>
        <div className="overflow-x-auto rounded-2xl border border-line bg-card">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Вид и размер</th>
                <th className="px-4 py-3 font-medium">Изделие, стандарт</th>
                <th className="px-4 py-3 font-medium">Изделие, премиум</th>
                <th className="px-4 py-3 font-medium">Под ключ, стандарт</th>
                <th className="px-4 py-3 font-medium">Под ключ, премиум</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {keys.map((key) => {
                const [k, o] = key.split("|") as [Kind, string];
                const pair = rows.filter((p) => p.kind === k && (p.opening ?? "") === o);
                const b = pair.find((r) => r.tier === "budget");
                const p = pair.find((r) => r.tier === "premium");
                return (
                  <tr key={key}>
                    <td className="px-4 py-3">
                      <span className="font-semibold">{label(k, o)}</span>
                      <span className="block text-muted">{pair[0].size}</span>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{b ? `от ${rub(b.from)}` : "—"}</td>
                    <td className="px-4 py-3 tabular-nums">{p ? `от ${rub(p.from)}` : "—"}</td>
                    <td className="px-4 py-3 tabular-nums">{b ? `от ${rub(b.turnkeyFrom)}` : "—"}</td>
                    <td className="px-4 py-3 tabular-nums">{p ? `от ${rub(p.turnkeyFrom)}` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-muted">Стандарт — фурнитура из нержавеющей стали; премиум — фурнитура Vetro, больше цветов. Цену по вашим размерам покажет расчёт ниже.</p>
      </Container>
    </section>
  );
}

// Работы одного вида — подпись под каждым кадром говорит, что на нём.
export function WorksGrid({ items, title, sub }: { items: { img: StaticImageData; alt: string; caption: string }[]; title: string; sub?: string }) {
  if (!items.length) return null;
  return (
    <section className="py-12 sm:py-16">
      <Container>
        <SectionTitle sub={sub}>{title}</SectionTitle>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {items.map((w) => (
            <figure key={w.img.src} className="overflow-hidden rounded-2xl bg-card">
              <div className="relative aspect-[3/4]">
                <Image src={w.img} alt={w.alt} fill sizes="(max-width: 1024px) 50vw, 25vw" className="object-cover" placeholder="blur" />
              </div>
              <figcaption className="px-3 py-2.5 text-xs text-muted sm:text-sm">{w.caption}</figcaption>
            </figure>
          ))}
        </div>
      </Container>
    </section>
  );
}

// Виды душевых карточками: фото, что это, цена «от», ссылка на страницу вида.
export function KindCards({
  items,
  title,
  sub,
}: {
  items: { href: string; label: string; text: string; photo: StaticImageData; alt: string; price?: number }[];
  title: string;
  sub?: string;
}) {
  return (
    <section className="py-12 sm:py-16">
      <Container>
        <SectionTitle sub={sub}>{title}</SectionTitle>
        <div className={`grid gap-4 sm:grid-cols-2 ${items.length >= 5 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
          {items.map((k) => (
            <Link key={k.href} href={k.href} className="group flex overflow-hidden rounded-2xl border border-line bg-card transition-colors hover:border-ink sm:block">
              <div className="relative aspect-[3/4] w-28 shrink-0 sm:aspect-[4/3] sm:w-auto lg:aspect-[3/4]">
                <Image src={k.photo} alt={k.alt} fill sizes="(max-width: 640px) 112px, (max-width: 1024px) 50vw, 25vw" className="object-cover" placeholder="blur" />
              </div>
              <div className="flex min-w-0 flex-col justify-center p-4">
                <h3 className="font-semibold group-hover:text-brass">{k.label}</h3>
                <p className="mt-1 text-sm leading-snug text-muted">{k.text}</p>
                <p className="mt-2 text-sm font-semibold tabular-nums">{k.price ? `от ${rub(k.price)}` : "цена по вашим размерам"}</p>
              </div>
            </Link>
          ))}
        </div>
      </Container>
    </section>
  );
}
