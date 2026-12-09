import { Cards, Faq, KindCards } from "@/components/blocks";
import { Constructor3D } from "@/components/Constructor3D";
import { MessengerRow } from "@/components/Messengers";
import { Breadcrumbs, Container, JsonLd } from "@/components/ui";
import { KIND_LINKS } from "@/content/landings";
import { breadcrumbSchema, faqSchema, pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

const TITLE = "Бесплатный 3D-проект душевой перегородки — соберите по своим размерам | MGLASS";
const DESCRIPTION = "Соберите стеклянную душевую перегородку по своим размерам в 3D-конструкторе: вид, стекло, цвет фурнитуры. Сразу монтажная схема и две цены — изделие и под ключ с замером и монтажом в Москве и области.";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

const FAQ = [
  { q: "Сколько стоит 3D-проект?", a: "Нисколько: собрать душевую, посмотреть схему и 3D-модель и узнать цену можно бесплатно, без звонка и регистрации." },
  { q: "Цена в конструкторе окончательная?", a: `Это цена для ваших размеров и выбранной комплектации. Окончательную называем после замера по готовой плитке, она идёт в договор. ${cap(SITE.measureCredited)}.` },
  { q: "Что входит в две цены?", a: `Изделие — ${SITE.glass}, фурнитура и чертёж: ставите сами по нашей схеме монтажа. Под ключ — плюс замер и монтаж в Москве и области, гарантия ${SITE.warrantyMonths} месяцев. Доставка в обе цены не входит — считаем отдельно.` },
  { q: "Какие душевые можно собрать?", a: "Стационарное стекло без двери (walk-in), прямые распашные и раздвижные в нишу, угловые распашные и раздвижные, трапецию. Шторку на ванну конструктор пока не собирает — пришлите размеры ванны, посчитаем." },
  { q: "Что будет после заявки?", a: "Менеджер получит вашу сборку вместе с размерами и ценой — объяснять заново не придётся. Он свяжется, уточнит детали и договорится о замере." },
];

export const metadata = pageMetadata({ path: "/3d-proekt", title: TITLE, description: DESCRIPTION });

export default function Project3dPage() {
  const crumbs = [
    { name: "Душевые перегородки", path: "/" },
    { name: "3D-проект", path: "/3d-proekt" },
  ];
  return (
    <>
      <JsonLd data={[breadcrumbSchema(crumbs), faqSchema(FAQ)]} />
      <Container>
        <Breadcrumbs items={crumbs} />
        <h1 className="mt-6 text-3xl font-bold tracking-tight [text-wrap:balance] sm:text-5xl">Бесплатный 3D-проект душевой перегородки</h1>
        <p className="mt-4 max-w-3xl text-base leading-relaxed text-ink/80 sm:text-lg">
          Соберите душевую по своим размерам: выберите вид, задайте ширину и высоту, стекло и цвет фурнитуры. Конструктор сразу покажет монтажную схему, 3D-модель и две цены — за изделие и под ключ. Без звонка и регистрации.
        </p>
      </Container>
      {/* id="zayavka": кнопки «Рассчитать» в шапке и нижней панели ведут сюда, квиза на странице нет */}
      <section id="zayavka" className="scroll-mt-28 pt-8 pb-4 sm:pt-10">
        <Container>
          <Constructor3D metrikaId={SITE.metrikaId} />
          <p className="mt-4 text-sm text-muted">
            Окончательную цену называем после замера по готовой плитке. Удобнее обсудить голосом — {SITE.phone.display}, или напишите:
          </p>
          <MessengerRow className="mt-3" />
        </Container>
      </section>
      <Cards
        cols={3}
        title="Что вы получите"
        items={[
          { title: "Ваши размеры", text: "Ширина, высота и дверь — в миллиметрах. Схема, модель и цена меняются сразу." },
          { title: "Две цены", text: "Изделие — стекло, фурнитура и чертёж, ставите сами по нашей схеме. Под ключ — плюс замер и монтаж в Москве и области. Доставка — отдельно." },
          { title: "Заявка со сборкой", text: "Оставьте телефон в конструкторе — менеджер получит вашу сборку и цену, объяснять заново не придётся." },
        ]}
      />
      <Faq items={FAQ} />
      <KindCards items={KIND_LINKS} title="Виды душевых" sub="У каждого вида своя страница с фото наших работ, ценами и ответами на вопросы" />
    </>
  );
}
