import { KIND_LINKS, LANDINGS } from "@/content/landings";
import type { WorkKind } from "@/content/photos";
import { SITE } from "@/lib/site";

// Страницы доверия и справки (STRUCTURE_PRO_PEREGORODKI.md §2, строки 9–11): работы, отзывы, вопросы.
// Тексты — только из файла фактов и уже выложенных ответов страниц видов; новых обещаний здесь нет.

export const WORK_GROUPS: { kind: WorkKind; href: string }[] = [
  { kind: "walkin", href: "/bez-poddona" },
  { kind: "niche", href: "/dver-v-nishu" },
  { kind: "corner", href: "/uglovye" },
  { kind: "bath", href: "/shtorka-na-vannu" },
];

export const kindLink = (href: string) => {
  const k = KIND_LINKS.find((x) => x.href === href);
  if (!k) throw new Error(`Нет вида ${href}`);
  return k;
};

const faqOf = (slug: string) => LANDINGS.find((l) => l.slug === slug)?.faq ?? [];
// В группе «Виды» — вопросы о самих видах; цены, сроки и гарантия собраны в своих группах.
const aboutKind = (q: string) => !/Сколько стоит|гаранти|Сколько времени|Сколько делаете|Какое стекло/i.test(q);

const dedupe = (groups: { id: string; title: string; items: { q: string; a: string }[] }[]) => {
  const seen = new Set<string>();
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => (seen.has(i.q) ? false : (seen.add(i.q), true))) }));
};

export const FAQ_GROUPS = dedupe([
  { id: "ceny", title: "Цены", items: faqOf("ceny") },
  {
    id: "vidy",
    title: "Виды душевых",
    items: ["bez-poddona", "dver-v-nishu", "uglovye", "shtorka-na-vannu"].flatMap((s) => faqOf(s).filter((i) => aboutKind(i.q))),
  },
  {
    id: "steklo",
    title: "Стекло и фурнитура",
    items: [
      { q: "Какой толщины стекло в душевой?", a: `${SITE.glass[0].toUpperCase()}${SITE.glass.slice(1)}. Закалённое стекло в несколько раз прочнее обычного, а при сильном ударе рассыпается на мелкие неострые кусочки.` },
      ...faqOf("steklo-i-profil"),
    ],
  },
  {
    id: "montazh",
    title: "Монтаж, гарантия и оплата",
    items: [...faqOf("montazh"), { q: "Как можно оплатить?", a: "Наличный и безналичный расчёт." }],
  },
  {
    id: "uhod",
    title: "Уход",
    items: [
      { q: "Как ухаживать за стеклянной душевой?", a: "После душа сгоните воду скребком и протрите стекло мягкой салфеткой — так не остаётся известковых пятен. Для мытья подходит средство для стекла без абразива: порошки и жёсткие губки царапают стекло и фурнитуру." },
    ],
  },
]);
