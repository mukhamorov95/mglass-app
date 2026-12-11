import Link from "next/link";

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

export function ProjectStories() {
  return (
    <section aria-labelledby="projects" className="mt-6">
      <h2 id="projects" className="scroll-mt-32 text-xl font-semibold">Проекты с фотографиями и чертежами</h2>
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
  );
}
