import { Related } from "@/components/Reading";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Faq, KeyFacts, KindCards, KindPriceTable, QuizSection, Steps, WorksGrid, YandexReviews } from "@/components/blocks";
import { MessengerRow } from "@/components/Messengers";
import { Breadcrumbs, ButtonLink, Container, JsonLd, SectionTitle } from "@/components/ui";
import { KIND_LINKS, LANDINGS, getLanding } from "@/content/landings";
import { worksOf } from "@/content/photos";
import { breadcrumbSchema, faqSchema, pageMetadata, serviceSchema } from "@/lib/seo";
import { lowPrice, lowTurnkey, rub } from "@/lib/prices";
import { SITE } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  return LANDINGS.map((l) => ({ slug: l.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const l = getLanding(slug);
  if (!l) return {};
  return pageMetadata({ path: `/${l.slug}`, title: l.title, description: l.description, image: l.photo });
}

const STEPS = [
  { title: "Заявка", text: "Расчёт на сайте, звонок или сообщение в мессенджер — можно сразу с фото и размерами." },
  { title: "Замер и договор", text: "Замер по готовой плитке, окончательный расчёт и договор. При заказе под ключ стоимость замера вычитаем из заказа." },
  { title: "Изготовление", text: `${SITE.leadTime[0].toUpperCase()}${SITE.leadTime.slice(1)}: резка, закалка, обработка кромки, подготовка фурнитуры.` },
  { title: "Монтаж или доставка", text: `Под ключ — доставка, подъём, монтаж и гарантийный талон, гарантия ${SITE.warrantyMonths} месяцев. Без монтажа — схема и доставка по России.` },
];

export default async function KindPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const l = getLanding(slug);
  if (!l) notFound();

  const path = `/${l.slug}`;
  const crumbs = [
    { name: "Душевые перегородки", path: "/" },
    { name: l.crumb ?? KIND_LINKS.find((k) => k.href === path)?.label ?? l.h1, path },
  ];
  const works = l.works ?? (l.workKind ? worksOf(l.workKind) : []);
  const isKind = KIND_LINKS.some((k) => k.href === path);
  const others = KIND_LINKS.filter((k) => k.href !== path);
  const from = l.priceKinds ? lowPrice(l.priceKinds) : undefined;

  return (
    <>
      <JsonLd
        data={[
          serviceSchema({ name: l.h1, serviceType: l.serviceType, description: l.description, path, image: l.photo.src, lowPrice: from }),
          breadcrumbSchema(crumbs),
          faqSchema(l.faq),
        ]}
      />
      <Container>
        <Breadcrumbs items={crumbs} />
      </Container>

      <section className="pb-6 pt-6 sm:pb-8">
        <Container className="grid items-center gap-8 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
          <div className="min-w-0">
            <div className="text-xs font-semibold uppercase tracking-wider text-brass">{SITE.serviceArea}</div>
            <h1 className="mt-3 text-3xl font-bold leading-[1.08] tracking-tight [text-wrap:balance] sm:text-5xl">{l.h1}</h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-ink/80 sm:text-lg">{l.lead}</p>
            <p className="mt-5 text-lg">
              {from && l.heroTurnkey ? (
                <>
                  <span className="font-bold tabular-nums">под ключ от {rub(lowTurnkey(l.priceKinds))}</span>{" "}
                  <span className="text-sm text-muted">изделие без монтажа — от {rub(from)}</span>
                </>
              ) : from ? (
                <>
                  <span className="font-bold tabular-nums">от {rub(from)}</span>{" "}
                  <span className="text-sm text-muted">за изделие, под ключ — от {rub(lowTurnkey(l.priceKinds))}</span>
                </>
              ) : (
                <span className="font-semibold">Цена — по вашим размерам: пришлите размеры или фото</span>
              )}
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <ButtonLink href="#zayavka">Посчитать за минуту</ButtonLink>
              {l.model3d && (
                <ButtonLink href={`/3d-proekt?model=${encodeURIComponent(l.model3d)}`} variant="light">
                  Собрать в 3D
                </ButtonLink>
              )}
              <div className="hidden sm:block">
                <ButtonLink href={SITE.phone.href} variant="light">
                  {SITE.phone.display}
                </ButtonLink>
              </div>
            </div>
            <MessengerRow className="mt-4" />
          </div>
          <div className="relative aspect-[4/5] overflow-hidden rounded-3xl lg:aspect-auto lg:h-[min(560px,calc(100svh-9rem))]">
            <Image src={l.photo} alt={l.photoAlt} fill priority sizes="(max-width: 1024px) 100vw, 45vw" className="object-cover" placeholder="blur" />
            <span className="absolute left-4 top-4 rounded-full bg-paper/90 px-3 py-1 text-xs font-semibold backdrop-blur">Наша работа</span>
            <span className="absolute bottom-4 left-4 rounded-full bg-paper/90 px-3 py-1 text-xs font-semibold backdrop-blur">{l.photoCaption}</span>
          </div>
        </Container>
      </section>

      <KeyFacts items={l.facts} />

      {works.length > 1 && <WorksGrid items={works} title="Наши работы" sub="Объекты, которые мы изготовили и смонтировали в Москве и области" />}

      <section className="py-12 sm:py-16">
        <Container>
          <SectionTitle sub={l.optionsSub ?? "Подберём вариант под ваш санузел и бюджет"}>{l.optionsTitle ?? "Какие бывают варианты"}</SectionTitle>
          <div className={`grid gap-4 sm:grid-cols-2 ${l.options.length % 3 === 0 ? "lg:grid-cols-3" : "lg:grid-cols-4"}`}>
            {l.options.map((o) => (
              <div key={o.title} className="rounded-2xl border border-line bg-card p-5">
                <h3 className="font-semibold">{o.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{o.text}</p>
              </div>
            ))}
          </div>
        </Container>
      </section>

      {l.priceKinds && !l.noPriceTable && <KindPriceTable kinds={l.priceKinds} title={l.priceTitle ?? "Сколько стоит: примеры размеров"} />}

      {l.slug === "dver-v-nishu" ? <Related ids={["sub","roll","door","width"]}/> : l.slug === "uglovye" ? <Related ids={["corner","door"]}/> : l.slug === "ceny" ? <Related ids={["price","sub"]}/> : l.slug === "montazh" ? <Related ids={["roll","width"]}/> : l.slug === "steklo-i-profil" ? <Related ids={["sub","corner"]}/> : null}
      <QuizSection title="Посчитайте стоимость за минуту" sub="Выберите параметры — покажем цену-ориентир в двух категориях" kind={l.quizKind} opening={l.quizOpening} />

      <section className="py-12 sm:py-16">
        <Container className="max-w-3xl">
          {l.sections.map((s, i) => (
            <div key={s.h2} className={i ? "mt-10" : ""}>
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{s.h2}</h2>
              {s.paras?.map((p) => (
                <p key={p} className="mt-4 leading-relaxed text-ink/85">
                  {p}
                </p>
              ))}
              {s.list && (
                <ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed text-ink/85">
                  {s.list.map((li) => (
                    <li key={li}>{li}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </Container>
      </section>

      <Steps title="Как мы работаем" items={STEPS} />
      <Faq items={l.faq} />
      <YandexReviews />
      {isKind ? (
        <KindCards items={others} title="Другие виды душевых" sub="Не тот вариант? Посмотрите соседние — у каждого своя страница с ценами и фото" />
      ) : (
        <KindCards items={others} title="Виды душевых" sub="У каждого вида своя страница с фото наших работ, ценами и ответами на вопросы" />
      )}
    </>
  );
}
