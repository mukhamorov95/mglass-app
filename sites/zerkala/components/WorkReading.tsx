import Link from "next/link";
import { QUESTIONS } from "@/content/questions";
import { WORK_PREVIEWS } from "@/content/work-previews";

const reading: Record<string, string[]> = {
  "dva-arochnyh-zerkala-nad-rakovinami": ["razmer-zerkala-nad-tumboy", "odno-ili-dva-zerkala-nad-rakovinami"],
  "dva-zerkala-v-prihozhey": ["kak-prohodit-zamer", "zerkalo-v-nishu", "kak-krepitsya-zerkalo-na-stenu"],
  "zerkala-ot-pola-do-potolka-zhk-sobytie": ["zerkalo-na-vsyu-stenu", "panno-ili-odno-zerkalo", "kak-prohodit-montazh"],
  "zerkala-s-podsvetkoj-zhk-subbota": ["stoimost-zerkala-s-montazhom", "aura-ili-frontalnaya-podsvetka", "kak-vybrat-zerkalo-v-vannuyu", "kak-podklyuchit-zerkalo-s-podsvetkoj", "iz-chego-skladyvaetsya-cena-zerkala"],
};

export function WorkReading({ work, question }: { work?: string; question?: string }) {
  const links = work
    ? QUESTIONS.filter(q => reading[work]?.includes(q.slug)).map(q => ["/vopros/" + q.slug, q.h1])
    : WORK_PREVIEWS.filter(o => question && reading[o.slug]?.includes(question)).map(o => ["/raboty/" + o.slug, o.card.line]);
  if (!links.length) return null;
  return <nav className="mx-auto max-w-6xl px-5 py-6" aria-label={work ? "Вопросы по объекту" : "Примеры работ"}>
    <h2 className="mb-3 text-xl font-semibold">{work ? "Что учесть при заказе" : "Как это выглядит после монтажа"}</h2>
    {links.map(([href, label]) => <Link className="block py-2 underline underline-offset-4" key={href} href={href}>{label}</Link>)}
  </nav>;
}
