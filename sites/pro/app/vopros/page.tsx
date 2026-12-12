import { Related } from "@/components/Reading";
import Link from "next/link";
import { Faq, QuizSection } from "@/components/blocks";
import { Breadcrumbs, Container, JsonLd } from "@/components/ui";
import { FAQ_GROUPS } from "@/content/pages";
import { TOPIC_LINKS } from "@/content/landings";
import { breadcrumbSchema, faqSchema, pageMetadata } from "@/lib/seo";

const TITLE = "Вопросы о стеклянных душевых перегородках: цены, монтаж, уход | MGLASS";
const DESCRIPTION = "Короткие ответы на частые вопросы о стеклянных душевых перегородках: сколько стоят, какое стекло выбрать, как проходит замер и монтаж, какая гарантия и как ухаживать за стеклом.";

export const metadata = pageMetadata({ path: "/vopros", title: TITLE, description: DESCRIPTION });

export default function QuestionsPage() {
  const crumbs = [
    { name: "Душевые перегородки", path: "/" },
    { name: "Вопросы", path: "/vopros" },
  ];
  const all = FAQ_GROUPS.flatMap((g) => g.items);
  return (
    <>
      <JsonLd data={[breadcrumbSchema(crumbs), faqSchema(all)]} />
      <Container className="max-w-3xl">
        <Breadcrumbs items={crumbs} />
        <h1 className="mt-6 text-3xl font-bold tracking-tight [text-wrap:balance] sm:text-5xl">Вопросы о стеклянных душевых перегородках</h1>
        <p className="mt-4 text-base leading-relaxed text-ink/80 sm:text-lg">
          Короткие ответы: сколько стоит, какое стекло выбрать, как проходят замер и монтаж, какая гарантия и как ухаживать за стеклом. Не нашли ответа — напишите в мессенджер или позвоните.
        </p>
        <nav className="mt-6 flex flex-wrap gap-2" aria-label="Темы вопросов">
          {FAQ_GROUPS.map((g) => (
            <a key={g.title} href={`#${g.id}`} className="rounded-full border border-line bg-card px-4 py-2 text-sm font-semibold hover:border-ink">
              {g.title}
            </a>
          ))}
        </nav>
        <p className="mt-6 text-sm text-muted">
          Подробнее:{" "}
          {TOPIC_LINKS.filter((t) => t.href !== "/vopros").map((t, i) => (
            <span key={t.href}>
              {i ? " · " : ""}
              <Link href={t.href} className="underline underline-offset-4 hover:text-ink">{t.label}</Link>
            </span>
          ))}
        </p>
      </Container>
      <Related ids={["price","door","width","corner"]}/>
      {FAQ_GROUPS.map((g) => (
        <div key={g.title} id={g.id} className="scroll-mt-24">
          <Faq items={g.items} title={g.title} />
        </div>
      ))}
      <QuizSection title="Посчитайте стоимость за минуту" sub="Выберите параметры — покажем цену-ориентир в двух категориях" />
    </>
  );
}
