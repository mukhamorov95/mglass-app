import { ProjectStories } from "@/components/ProjectStories";
import Link from "next/link";
import { KindCards, QuizSection, WorksGrid } from "@/components/blocks";
import { Breadcrumbs, Container, JsonLd } from "@/components/ui";
import { KIND_LINKS } from "@/content/landings";
import { WORK_GROUPS, kindLink } from "@/content/pages";
import { worksOf } from "@/content/photos";
import { breadcrumbSchema, pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

const TITLE = "Фото работ: стеклянные душевые перегородки в Москве | MGLASS";
const DESCRIPTION = `Фото душевых перегородок, которые мы изготовили и установили: без поддона (walk-in), двери в нишу, угловые и шторки на ванну. ${SITE.serviceArea}, закалённое стекло 8 мм.`;

export const metadata = pageMetadata({ path: "/raboty", title: TITLE, description: DESCRIPTION });

export default function WorksPage() {
  const crumbs = [
    { name: "Душевые перегородки", path: "/" },
    { name: "Наши работы", path: "/raboty" },
  ];
  return (
    <>
      <JsonLd data={breadcrumbSchema(crumbs)} />
      <Container>
        <Breadcrumbs items={crumbs} />
        <h1 className="mt-6 text-3xl font-bold tracking-tight [text-wrap:balance] sm:text-5xl">Наши работы: стеклянные душевые перегородки</h1>
        <ProjectStories />
        <h2 className="mt-10 text-xl font-semibold">Фото работ по типам душевых</h2>
        <nav className="mt-6 flex flex-wrap gap-2" aria-label="Виды на странице">
          {WORK_GROUPS.map((g) => (
            <a key={g.kind} href={`#${g.kind}`} className="rounded-full border border-line bg-card px-4 py-2 text-sm font-semibold hover:border-ink">
              {kindLink(g.href).label}
            </a>
          ))}
        </nav>
      </Container>
      {WORK_GROUPS.map((g) => {
        const k = kindLink(g.href);
        return (
          <div key={g.kind} id={g.kind} className="scroll-mt-24">
            <WorksGrid items={worksOf(g.kind)} title={k.label} sub={k.text} />
            <Container className="-mt-6 pb-4 sm:-mt-10">
              <Link href={g.href} className="text-sm font-semibold underline underline-offset-4 hover:text-brass">
                {k.label}: цены, варианты и ответы на вопросы →
              </Link>
            </Container>
          </div>
        );
      })}
      <QuizSection title="Посчитайте стоимость за минуту" sub="Выберите параметры — покажем цену-ориентир в двух категориях" />
      <KindCards items={KIND_LINKS} title="Виды душевых" sub="У каждого вида своя страница с фото наших работ, ценами и ответами на вопросы" />
    </>
  );
}
