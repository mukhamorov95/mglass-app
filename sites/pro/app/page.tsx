import { ProjectStories } from "@/components/ProjectStories";
import Image from "next/image";
import { Cards, Faq, KindCards, PriceFrom, PriceTable, Proof, QuizSection, Steps, Works, YandexReviews } from "@/components/blocks";
import { MessengerRow } from "@/components/Messengers";
import Link from "next/link";
import { ButtonLink, Container, JsonLd, SectionTitle } from "@/components/ui";
import { HERO } from "@/content/photos";
import { KIND_LINKS } from "@/content/landings";
import { breadcrumbSchema, faqSchema, pageMetadata, serviceSchema } from "@/lib/seo";
import { SITE } from "@/lib/site";
import { lowPrice, lowTurnkey } from "@/components/blocks";

// Title и H1 — слово в слово с Tilda (08.12.2026): адрес ранжируется, менять их будем
// отдельно и по одному, глядя на позиции. В description «гарантия 3 года» заменена на
// 18 месяцев по слову владельца 08.12.2026; остальное как было.
const TITLE = "Стеклянные душевые перегородки на заказ в Москве — MGLASS";
const DESCRIPTION = `Производство и монтаж стеклянных душевых перегородок под ключ в Москве. Закалённое стекло 8 мм, гарантия ${SITE.warrantyMonths} месяцев, ${SITE.free3dProject}, срок 15 дней. Замер и расчёт — звоните!`;

export const metadata = pageMetadata({ path: "/", title: TITLE, description: DESCRIPTION, image: HERO.img });

const FEATURES = [
  {
    title: "Надёжная верхоподвесная фурнитура",
    text: "С ресурсом более 200 000 циклов. Конструкции могут иметь все возможные модификации движения — откатные, распашные, телескопические (каскадные), складные. Системы синхронного движения и автоматического доведения полотен.",
  },
  {
    title: "Узкий изящный профиль 17 × 30 мм",
    text: "Профиль каркаса в цельнолитом исполнении и скрытые стальные крепления — прочная конструкция при утончённом внешнем виде. Полотна более 3000 мм в высоту и более 1200 мм в ширину.",
  },
  {
    title: "Безопасное закалённое стекло 8 мм",
    text: "Обычное стекло при ударе разбивается на острые осколки. Закалённое 8 мм с трудом разрушается и рассыпается на маленькие округлые кусочки, не способные причинить вред.",
  },
  {
    title: "На полу нет никаких рельс",
    text: "На полу нет направляющих, рельсов и порожков. Напольное покрытие — в одной плоскости, ноги никогда не заденут за «препятствия».",
  },
];

const WHY = [
  { title: `${SITE.orders} заказов`, text: "Опытные специалисты и свои монтажные бригады." },
  { title: "Качество и безопасность", text: "Всё по ГОСТу, качественные материалы. Фурнитура — нержавеющая сталь, алюминий и латунь, никогда не цинк." },
  { title: SITE.ownShop, text: "Сами собираем перегородки — без посредников." },
  { title: "Любой размер и дизайн", text: "Сделаем по вашим размерам с точностью до 1 мм — перегородка впишется в вашу душевую." },
];

const HARDWARE = [
  { title: "Базовая", text: "Скромный дизайн, распространённый вид бюджетной фурнитуры." },
  { title: "Стандартная", text: "Латунная фурнитура линейки «Стандарт» — цена и качество." },
  { title: "Премиум", text: "Фурнитура Vetro: несколько дизайн-решений и десятки цветов и оттенков — хром, чёрный, золото, бронза." },
];

const GLASS = [
  { title: "Осветлённое", text: "Бесцветное, прозрачное стекло (прозрачное или матовое)." },
  { title: "Стандартное", text: "Стекло с зеленоватым оттенком (прозрачное или матовое)." },
  { title: "Бронзовое", text: "Стильное стекло с бронзовой тонировкой (прозрачное или матовое)." },
  { title: "Нестандартное", text: "Стекло любого цвета, с возможностью нанесения рисунка." },
];

const STEPS = [
  { title: "Заявка", text: "Оставьте заявку на сайте, позвоните или напишите в мессенджер." },
  { title: "Замер и договор", text: "Профессиональный замер, конечный расчёт стоимости, договор." },
  { title: "Производство", text: "Сборка перегородки 12–15 рабочих дней. Держим в курсе каждого этапа, согласуем вопросы с прорабом и дизайнером." },
  { title: "Доставка и монтаж", text: "Доставка, подъём в квартиру, монтаж, гарантийный талон." },
];

// Примеры с Tilda: цены — из смет этих объектов, как были на сайте.
const EXAMPLES = [
  { title: "Прямая, комфорт", spec: "Высота 2200, дверь 700, общая ширина 1600 мм, осветлённое 8 мм, Vetro хром", price: "85 500 ₽" },
  { title: "Раздвижная, комфорт", spec: "Высота 2200, дверь 600, общая ширина 1200 мм, осветлённое 8 мм, Vetro чёрный", price: "64 600 ₽" },
  { title: "Угловая распашная", spec: "Высота 2000, дверь 600, 900 × 900 мм, осветлённое 8 мм, Vetro хром", price: "90 800 ₽" },
  { title: "Прямая, книжка, премиум", spec: "Высота 2500, дверь 500, 1000 × 2500 мм, осветлённое 8 мм, Vetro хром", price: "105 800 ₽" },
  { title: "ЖК «Сердце столицы»", spec: "Замер, изготовление, доставка и монтаж", price: "53 810 ₽" },
  { title: "Мытищи, ЖК «Императорские Мытищи»", spec: "Замер, изготовление, доставка и монтаж", price: "47 500 ₽" },
];

const FAQ = [
  { q: "Не знаю, что мне нужно, вы мне поможете?", a: "Как только вы оставляете заявку на сайте, к вам прикрепляется менеджер и дизайнер. Они предложат варианты, из которых вы выберете свой." },
  { q: "Сколько стоит душевая перегородка?", a: `От ${lowPrice().toLocaleString("ru-RU")} ₽ за стационарное стекло 1000 × 2000 мм с П-профилем и трубой-стабилизатором — это цена изделия. С нашим замером и монтажом — от ${lowTurnkey().toLocaleString("ru-RU")} ₽. Цена зависит от вида, размеров, стекла и фурнитуры — ориентир покажет расчёт на сайте.` },
  { q: "Можно купить без монтажа?", a: `Да. Изготовим по вашим размерам, приложим схему монтажа и подскажем, как точно замерить проём. Доставляем по всей России, доставку считаем отдельно. По Москве и области можем приехать на замер и смонтировать под ключ: стоимость замера вычитаем из заказа. Гарантия при самостоятельном монтаже — ${SITE.warrantySelfMonths} месяцев на стекло и фурнитуру.` },
  { q: "Какие условия гарантии?", a: `Под ключ — ${SITE.warrantyMonths} месяцев по договору на перегородку и монтаж. При самостоятельном монтаже — ${SITE.warrantySelfMonths} месяцев на стекло и фурнитуру.` },
  { q: "Способы оплаты?", a: "Наличный и безналичный расчёт." },
  { q: "Мне нужно искать бригаду для монтажа?", a: "Нет, если берёте под ключ: у нас свои монтажные бригады по Москве и области — подрядчиков на стороне искать не нужно." },
  { q: "Можете изготовить перегородку по нашему проекту?", a: "Да. Отправьте чертёж вашего проекта — мы с радостью рассчитаем стоимость работ." },
  { q: "Сколько лет вашей компании?", a: `Работаем с ${SITE.foundedYear} года.` },
  { q: "Я получу документы после окончания работ?", a: "Да. После сдачи объекта вы получите акт выполненных работ и гарантийный талон." },
];

export default function HomePage() {
  return (
    <>
      <JsonLd
        data={[
          serviceSchema({ name: "Стеклянные душевые перегородки на заказ", serviceType: "Изготовление и монтаж душевых перегородок", description: DESCRIPTION, path: "/", image: HERO.img.src, lowPrice: lowPrice() }),
          breadcrumbSchema([{ name: "Душевые перегородки", path: "/" }]),
          faqSchema(FAQ),
        ]}
      />

      <section className="pb-12 pt-6 sm:pb-16 sm:pt-10">
        <Container className="grid items-center gap-10 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
          <div className="min-w-0">
            <div className="text-xs font-semibold uppercase tracking-wider text-brass">{SITE.serviceArea}</div>
            <h1 className="mt-3 text-3xl font-bold leading-[1.08] tracking-tight [text-wrap:balance] sm:text-5xl">
              Проектирование, производство и монтаж стеклянных душевых перегородок под ключ
            </h1>
            <a href="#projects" className="mt-3 inline-block font-semibold underline underline-offset-4">Наши проекты с фото и чертежами ↓</a>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-ink/75 sm:mt-5 sm:text-lg">
              Стеклянные душевые кабины, шторки для душа из стекла, двери и стекло для душевой. Профессиональное проектирование,
              производство, монтаж.
            </p>
            <PriceFrom className="mt-5" />
            <Proof className="mt-6" />
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="#zayavka">Рассчитать стоимость</ButtonLink>
              <div className="hidden sm:block">
                <ButtonLink href={SITE.phone.href} variant="light">
                  {SITE.phone.display}
                </ButtonLink>
              </div>
            </div>
            <MessengerRow className="mt-4" />
            <p className="mt-3 text-sm text-muted">Сделаем по вашим размерам с точностью до 1 мм.{" "}
              <Link href="/3d-proekt" className="font-semibold text-ink underline underline-offset-4 hover:text-brass">
                {SITE.free3dProject[0].toUpperCase() + SITE.free3dProject.slice(1)}
              </Link>
              .</p>
          </div>
          <div className="relative aspect-[4/5] overflow-hidden rounded-3xl lg:aspect-auto lg:h-[min(640px,calc(100svh-9rem))]">
            <Image src={HERO.img} alt={HERO.alt} fill priority sizes="(max-width: 1024px) 100vw, 45vw" className="object-cover" placeholder="blur" />
            <span className="absolute left-4 top-4 rounded-full bg-paper/90 px-3 py-1 text-xs font-semibold backdrop-blur">Наша работа</span>
            <span className="absolute inset-x-4 bottom-4 rounded-2xl bg-paper/95 p-3 text-sm leading-snug shadow-lg backdrop-blur sm:inset-x-auto sm:left-4 sm:max-w-sm">
              <span className="block text-muted">{HERO.place}</span>
              <span className="block font-semibold">{HERO.caption}</span>
            </span>
          </div>
        </Container>
      </section>

      <Container><ProjectStories /></Container>

      <KindCards items={KIND_LINKS} title="Какую душевую сделать" sub="Пять видов — у каждого своя страница с фото наших работ, ценами и ответами на вопросы" />

      <Cards title="Больше не нужно выбирать между стилем и практичностью" items={FEATURES} />

      <div id="ceny" className="scroll-mt-28">
        <PriceTable />
      </div>

      <section className="py-12 sm:py-16">
        <Container>
          <SectionTitle sub="Цены — из смет этих заказов">Примеры наших перегородок</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {EXAMPLES.map((e) => (
              <div key={e.title} className="rounded-2xl border border-line bg-card p-5">
                <h3 className="font-semibold">{e.title}</h3>
                <p className="mt-2 text-sm text-muted">{e.spec}</p>
                <p className="mt-3 text-lg font-bold tabular-nums">{e.price}</p>
              </div>
            ))}
          </div>
        </Container>
      </section>

      <Works />

      <QuizSection />

      <section id="o-kompanii" className="scroll-mt-28 py-12 sm:py-16">
        <Container className="grid gap-8 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">О компании {SITE.brand}</h2>
            <div className="prose-site mt-4 leading-relaxed text-ink/85">
              <p>
                Стеклянные конструкции разного типа: зеркала, полочки, душевые перегородки, межкомнатные и офисные перегородки, лестничные
                ограждения, перегородки лофт.
              </p>
              <p>
                Все изделия для бытовых целей — из безопасного закалённого стекла, а фурнитура — из нержавеющей стали, алюминия и латуни.
                Мы никогда не используем цинковую фурнитуру.
              </p>
              <p>
                Основная область — Москва и область, но принимаем заказы и из других городов России. Самая дальняя точка, куда мы
                доставили душевые, — остров Сахалин.
              </p>
            </div>
          </div>
          <Proof className="self-center" />
        </Container>
      </section>

      <Cards title="Почему выгодно заказать у нас" items={WHY} />
      <Cards title="Большой выбор фурнитуры" sub="Подберём фурнитуру под дизайн ванной и бюджет" items={HARDWARE} cols={3} />
      <Cards title="Безопасное закалённое стекло" sub="Закалённое стекло в 5 раз прочнее обычного и при разрушении рассыпается на мелкие гранулы" items={GLASS} />

      <div id="etapy" className="scroll-mt-28">
        <Steps title="Ничего не скрываем и держим в курсе каждого этапа" items={STEPS} />
      </div>

      <YandexReviews />

      <div id="voprosy" className="scroll-mt-28">
        <Faq items={FAQ} />
      </div>

      <section className="pb-4">
        <Container className="max-w-3xl text-muted">
          Также делаем зеркала на заказ по индивидуальным размерам — с подсветкой, в раме, любой формы:{" "}
          <a href={SITE.mirrorsUrl} target="_blank" rel="noopener" className="font-semibold text-ink underline">
            зеркала на заказ в Москве
          </a>
          .
        </Container>
      </section>
    </>
  );
}
