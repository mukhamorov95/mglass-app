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

const projects = [
  {
    slug: "dushevaya-v-nishu-zhk-subbota",
    photo: "gotovaya.webp",
    title: "Душевая в ЖК «Суббота»",
    detail: "Распашная дверь, фурнитура под золото. 132 500 ₽ с монтажом.",
  },
  {
    slug: "dushevaya-v-nishu-na-rolikah",
    photo: "obshchiy-vid.webp",
    title: "Душевая на роликах в нише",
    detail: "Проём 1183 мм. Фото установки и схема открывания двери.",
  },
];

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
        <section aria-labelledby="projects" className="mt-6">
          <h2 id="projects" className="text-xl font-semibold">Проекты с фотографиями и чертежами</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {projects.map((project) => (
              <Link key={project.slug} href={`/raboty/${project.slug}`} className="group flex overflow-hidden rounded-2xl border border-line bg-card hover:border-ink">
                <img src={`/objects/${project.slug}/${project.photo}`} alt="" width="140" height="160" className="w-1/3 shrink-0 self-stretch object-cover" />
                <div className="flex flex-col items-start gap-2 p-4">
                  <h3 className="text-lg font-semibold leading-tight">{project.title}</h3>
                  <p className="text-sm text-muted">{project.detail}</p>
                  <span className="mt-auto text-sm font-semibold underline underline-offset-4">Смотреть проект →</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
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
