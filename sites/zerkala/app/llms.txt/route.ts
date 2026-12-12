import { SITE, abs } from "@/lib/site";
import { PRICES, PRICES_COMPUTED_AT } from "@/content/prices.generated";
import { landingsByCluster } from "@/content/landings";
import { WORK_PREVIEWS } from "@/content/work-previews";
import { QUESTIONS } from "@/content/questions";

export const dynamic = "force-static";

// Оглавление сайта для нейросетей (llmstxt.org). Только то, что уже стоит на страницах:
// факты — из SITE, цены — из движка (content/prices.generated.ts). Руками цифры не писать.
const rub = (n: number) => `${n.toLocaleString("ru-RU")} ₽`;
const short = (s: string) => s.replace(/\s*\|\s*M-Glass\s*$/, "");

export function GET() {
  const body = [
    `# ${SITE.name}`,
    "",
    `> Изготовление зеркал на заказ по размерам: с подсветкой, в раме, в полный рост, тонированные, резка и обработка. ${SITE.serviceArea}; ${SITE.shipping.toLowerCase()}. Работаем с ${SITE.foundedYear} года, ${SITE.projects} проектов.`,
    "",
    "## Главное",
    "",
    ...Object.values(PRICES).map((p) => `- Цена: ${p.label} — от ${rub(p.from)} (без доставки и монтажа, расчёт ${PRICES_COMPUTED_AT}). Точную цену считаем по размерам.`),
    `- Срок производства — ${SITE.leadTime.regular}; срочно — ${SITE.leadTime.urgent}, срочно с подсветкой — ${SITE.leadTime.urgentLed}.`,
    `- Гарантия — ${SITE.warrantyMonths} месяцев.`,
    `- ${SITE.measure}. ${SITE.cutoutsPricing}.`,
    `- Производство: ${SITE.address.full}.`,
    `- Исполнитель: ${SITE.legalName}, ИНН ${SITE.inn}. Телефон: ${SITE.phone.display}.`,
    "",
    ...landingsByCluster().flatMap((c) => [
      `## ${c.title}`,
      "",
      ...c.items.map((l) => `- [${l.h1}](${abs(`/${l.slug}`)}): ${l.description}`),
      "",
    ]),
    "## Готовые работы",
    "",
    ...WORK_PREVIEWS.map((o) => `- [${o.card.line}](${abs(`/raboty/${o.slug}`)}): ${o.photos[0].alt}`),
    "",
    "## Вопросы и ответы",
    "",
    ...QUESTIONS.map((q) => `- [${q.h1}](${abs(`/vopros/${q.slug}`)}): ${short(q.description)}`),
    "",
    "## Дополнительно",
    "",
    `- [Контакты](${abs("/kontakty")})`,
    `- [Отзывы](${abs("/otzyvy")}) и [отзывы на Яндекс Картах](${SITE.reviews.mapsUrl})`,
    "- [Душевые перегородки на заказ — сайт компании](https://mglass.pro)",
    "",
    `Обновлено: ${SITE.contentUpdated}`,
    "",
  ];
  return new Response(body.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
