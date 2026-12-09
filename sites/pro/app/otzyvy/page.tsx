import { KindCards, QuizSection, WorksGrid } from "@/components/blocks";
import { Breadcrumbs, ButtonLink, Container, JsonLd } from "@/components/ui";
import { KIND_LINKS } from "@/content/landings";
import { WORKS } from "@/content/photos";
import { breadcrumbSchema, pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

const TITLE = "Отзывы о MGLASS — душевые перегородки из стекла в Москве | MGLASS";
const DESCRIPTION = `Отзывы клиентов о душевых перегородках MGLASS с нашей карточки на Яндекс Картах — без правок. Изготовление и монтаж: ${SITE.serviceArea}, с ${SITE.foundedYear} года.`;

export const metadata = pageMetadata({ path: "/otzyvy", title: TITLE, description: DESCRIPTION });

export default function ReviewsPage() {
  const crumbs = [
    { name: "Душевые перегородки", path: "/" },
    { name: "Отзывы", path: "/otzyvy" },
  ];
  return (
    <>
      <JsonLd data={breadcrumbSchema(crumbs)} />
      <Container>
        <Breadcrumbs items={crumbs} />
        <h1 className="mt-6 text-3xl font-bold tracking-tight sm:text-5xl">Отзывы клиентов</h1>
        <p className="mt-4 max-w-3xl text-base leading-relaxed text-ink/80 sm:text-lg">
          Отзывы о наших душевых перегородках — с карточки MGLASS на Яндекс Картах, без правок. Оставить свой отзыв можно там же. Работаем с {SITE.foundedYear} года, изготавливаем и устанавливаем в Москве и Московской области.
        </p>
        <div className="mt-6">
          <ButtonLink href={SITE.reviews.mapsUrl} variant="light">
            Все отзывы на Яндекс Картах
          </ButtonLink>
        </div>
        <div className="mt-8 overflow-hidden rounded-2xl border border-line bg-card">
          <iframe src={SITE.reviews.widgetUrl} title="Отзывы о MGLASS на Яндекс Картах" loading="lazy" className="h-[640px] w-full border-0" />
        </div>
      </Container>
      <WorksGrid items={WORKS.slice(0, 8)} title="Наши работы" sub="Объекты, которые мы изготовили и смонтировали в Москве и области" />
      <QuizSection title="Посчитайте стоимость за минуту" sub="Выберите параметры — покажем цену-ориентир в двух категориях" />
      <KindCards items={KIND_LINKS} title="Виды душевых" sub="У каждого вида своя страница с фото наших работ, ценами и ответами на вопросы" />
    </>
  );
}
