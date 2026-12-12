import { Related } from "@/components/Reading";
import Image from "next/image";
import { Faq, PriceFrom, QuizSection, Steps } from "@/components/blocks";
import { MessengerRow } from "@/components/Messengers";
import { Breadcrumbs, ButtonLink, Container, JsonLd } from "@/components/ui";
import { HERO } from "@/content/photos";
import { breadcrumbSchema, faqSchema, pageMetadata, serviceSchema } from "@/lib/seo";
import { SITE } from "@/lib/site";
import { lowPrice, lowTurnkey } from "@/components/blocks";

// Адрес, title и H1 — как на Tilda (08.12.2026). Тексты перенесены без изменений, кроме
// гарантии: «3 года» заменено на 18 месяцев по слову владельца 08.12.2026.
const TITLE = "Раздвижные душевые перегородки из стекла на заказ в Москве — MGLASS";
const DESCRIPTION = `Раздвижные душевые перегородки из закалённого стекла 8 мм на заказ в Москве. Верхнеподвесная фурнитура без рельсов на полу, гарантия ${SITE.warrantyMonths} месяцев, замер засчитываем в заказ под ключ, 3D-проект бесплатно.`;
const PATH = "/razdvizhnye";

export const metadata = pageMetadata({ path: PATH, title: TITLE, description: DESCRIPTION, image: HERO.img });

const STEPS = [
  { title: "Замер и бесплатный 3D-проект", text: "Замерщик выезжает на объект, фиксирует геометрию, после чего готовим визуализацию и точную смету. При заказе под ключ стоимость замера вычитаем из заказа." },
  { title: "Производство — 15 рабочих дней", text: "Резка, закалка, обработка кромки, установка фурнитуры, контроль качества." },
  { title: `Монтаж под ключ и гарантия ${SITE.warrantyMonths} месяцев`, text: `Бригада устанавливает конструкцию, герметизирует стыки и проверяет работу. На перегородку и монтаж — гарантия ${SITE.warrantyMonths} месяцев.` },
];

const FAQ = [
  { q: "Сколько стоит раздвижная душевая перегородка?", a: `От ${lowPrice(["niche"], "sliding").toLocaleString("ru-RU")} ₽ за изделие — прямую раздвижную 1500 × 2000 мм; с замером и монтажом — от ${lowTurnkey(["niche"], "sliding").toLocaleString("ru-RU")} ₽. Стоимость зависит от размеров, типа стекла и фурнитуры. Точную цену назовём по вашим размерам.` },
  { q: "Нужны ли рельсы на полу?", a: "Нет. Ролики и направляющая закреплены сверху, на полу нет рельсов — ничто не собирает воду и грязь." },
  { q: "Можно сделать угловую раздвижную?", a: "Да. Изготавливаем раздвижные конструкции под любой проём: прямые, угловые и в нишу." },
  { q: "Какая гарантия?", a: `Под ключ — ${SITE.warrantyMonths} месяцев по договору на перегородку и монтаж. При самостоятельном монтаже — ${SITE.warrantySelfMonths} месяцев на стекло и фурнитуру.` },
];

export default function SlidingPage() {
  const crumbs = [
    { name: "Душевые перегородки", path: "/" },
    { name: "Раздвижные", path: PATH },
  ];
  return (
    <>
      <JsonLd
        data={[
          serviceSchema({ name: "Раздвижные душевые перегородки на заказ", serviceType: "Изготовление и монтаж раздвижных душевых перегородок", description: DESCRIPTION, path: PATH, image: HERO.img.src, lowPrice: lowPrice(["niche", "corner"], "sliding") }),
          breadcrumbSchema(crumbs),
          faqSchema(FAQ),
        ]}
      />
      <Container>
        <Breadcrumbs items={crumbs} />
      </Container>
      <section className="pb-12 pt-6 sm:pb-16">
        <Container className="grid items-center gap-10 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
          <div className="min-w-0">
            <h1 className="text-3xl font-bold leading-[1.08] tracking-tight [text-wrap:balance] sm:text-5xl">
              Раздвижные душевые перегородки из стекла на заказ в Москве
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-ink/75 sm:text-lg">
              Производство и монтаж раздвижных стеклянных душевых перегородок по индивидуальным размерам. Закалённое стекло 8 мм,
              верхнеподвесная фурнитура без рельсов на полу, гарантия {SITE.warrantyMonths} месяцев.
            </p>
            <PriceFrom kinds={["niche", "corner"]} opening="sliding" className="mt-5" />
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="#zayavka">Рассчитать стоимость</ButtonLink>
              <ButtonLink href={`/3d-proekt?model=${encodeURIComponent("М10")}`} variant="light">
                Собрать в 3D
              </ButtonLink>
            </div>
            <MessengerRow className="mt-4" />
          </div>
          <div className="relative aspect-[4/5] overflow-hidden rounded-3xl lg:aspect-auto lg:h-[min(560px,calc(100svh-9rem))]">
            <Image src={HERO.img} alt={HERO.alt} fill priority sizes="(max-width: 1024px) 100vw, 45vw" className="object-cover" placeholder="blur" />
            <span className="absolute left-4 top-4 rounded-full bg-paper/90 px-3 py-1 text-xs font-semibold backdrop-blur">Наша работа</span>
          </div>
        </Container>
      </section>

      <section className="py-10">
        <Container className="max-w-3xl">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Когда выбирают раздвижную систему</h2>
          <div className="prose-site mt-4 leading-relaxed text-ink/85">
            <p>
              Раздвижная перегородка — оптимальное решение для небольших и средних ванных комнат, где распашная дверь «съедала» бы
              пространство. Дверь сдвигается вдоль стены и не требует места для открывания. Это удобно, безопасно и визуально легко.
            </p>
            <p>
              Мы изготавливаем раздвижные конструкции под любой проём: прямые, угловые и в нишу. Каждое изделие проектируется по вашим
              замерам с точностью до 1 мм, поэтому встаёт идеально — без щелей и переходников.
            </p>
          </div>
          <h2 className="mt-10 text-2xl font-semibold tracking-tight sm:text-3xl">Конструкция и фурнитура</h2>
          <ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed text-ink/85">
            <li>Ролики и направляющая закреплены сверху — на полу нет рельсов. Ничто не собирает воду и грязь, уборка проще.</li>
            <li>Надёжная фурнитура рассчитана на годы ежедневного использования без люфтов и провисаний.</li>
            <li>Аккуратный цельнолитой профиль и скрытый крепёж делают конструкцию визуально лёгкой.</li>
          </ul>
          <h2 className="mt-10 text-2xl font-semibold tracking-tight sm:text-3xl">Стекло и безопасность</h2>
          <div className="prose-site mt-4 leading-relaxed text-ink/85">
            <p>
              Используем только безопасное закалённое стекло толщиной 8 мм. Оно в несколько раз прочнее обычного, а при сильном ударе
              рассыпается на мелкие неострые фрагменты — это базовое требование безопасности для влажной зоны. Доступны прозрачное,
              матовое и тонированное стекло, а также различные цвета профиля и фурнитуры.
            </p>
          </div>
        </Container>
      </section>

      <Steps title="Этапы и сроки" items={STEPS} />

      <section className="py-10">
        <Container className="max-w-3xl">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Сколько стоит раздвижная душевая перегородка</h2>
          <p className="mt-4 leading-relaxed text-ink/85">
            Стоимость зависит от размеров, типа стекла и фурнитуры. Точную цену назовём по вашим размерам. Работаем в двух
            ценовых категориях — подберём решение под ваш бюджет. Ориентир по вашим параметрам покажет расчёт ниже.
          </p>
        </Container>
      </section>

      <Related ids={["roll","corner","width","door"]}/>
      <Faq items={FAQ} />
      <QuizSection title="Закажите раздвижную перегородку в MGLASS" sub="Москва и область, монтаж под ключ: замер засчитываем в заказ. Бесплатный 3D-проект" kind="niche" opening="sliding" />
    </>
  );
}
