import { readings } from "@/content/readings";
import { SITE, abs } from "@/lib/site";
import { PRICES, PRICE_TERMS } from "@/content/prices.generated";
import { LANDINGS } from "@/content/landings";

export const dynamic = "force-static";

// Оглавление сайта для нейросетей (llmstxt.org). Только то, что уже стоит на страницах:
// факты — из SITE, цены — из движка (content/prices.generated.ts). Руками цифры не писать.
const rub = (n: number) => `${n.toLocaleString("ru-RU")} ₽`;
const min = (pick: (p: (typeof PRICES)[number]) => boolean, key: "from" | "turnkeyFrom") =>
  Math.min(...PRICES.filter(pick).map((p) => p[key]));

export function GET() {
  const all = () => true;
  const sliding = (p: (typeof PRICES)[number]) => p.opening === "sliding";
  const body = [
    `# ${SITE.name}`,
    "",
    `> Проектирование, изготовление и монтаж стеклянных душевых перегородок на заказ: ${SITE.glass}, ${SITE.serviceArea}. Работаем с ${SITE.foundedYear} года, ${SITE.orders} заказов.`,
    "",
    "## Главное",
    "",
    `- Цена изделия — от ${rub(min(all, "from"))}, под ключ с замером и монтажом — от ${rub(min(all, "turnkeyFrom"))} (${PRICE_TERMS}). Точную цену считаем по размерам.`,
    `- Срок производства — ${SITE.leadTime}.`,
    `- Гарантия под ключ — ${SITE.warrantyMonths} месяцев по договору; при самостоятельном монтаже — ${SITE.warrantySelfMonths} месяцев на стекло и фурнитуру.`,
    "- Бесплатный 3D-проект; стоимость замера вычитаем из заказа под ключ.",
    "- Можно купить без монтажа: изготовим по размерам и приложим схему монтажа, доставка по России — отдельно.",
    `- Производство: ${SITE.address.full}. Часы работы: ${SITE.hours}.`,
    `- Исполнитель: ${SITE.legalName}, ИНН ${SITE.inn}.`,
    "",
    "## Страницы",
    "",
    `- [Душевые перегородки на заказ](${abs("/")}): виды (в нишу, угловые, walk-in), стекло и фурнитура, цены «от», расчёт онлайн, вопросы и ответы`,
    `- [Раздвижные душевые перегородки](${abs("/razdvizhnye")}): верхнеподвесная фурнитура без рельсов на полу, цена изделия от ${rub(min(sliding, "from"))}`,
    ...LANDINGS.map((l) => `- [${l.h1}](${abs(`/${l.slug}`)}): ${l.description}`),
    `- [Бесплатный 3D-проект душевой](${abs("/3d-proekt")}): конструктор — вид, размеры, стекло, цвет фурнитуры; монтажная схема, 3D-модель и две цены (изделие и под ключ)`,
    `- [Наши работы](${abs("/raboty")}): фото душевых перегородок, которые мы изготовили и установили, по видам`,
    `- [Отзывы](${abs("/otzyvy")}): отзывы клиентов с карточки MGLASS на Яндекс Картах`,
    `- [Вопросы о душевых перегородках](${abs("/vopros")}): цены, стекло, монтаж, гарантия, уход — короткие ответы`,
    `- [Контакты](${abs("/kontakty")}): телефон, мессенджеры, адрес производства, часы работы`,
    "",
    "## Проекты и разборы",
    ...Object.values(readings).map(r => `- [${r.title}](${abs(r.path)}) — ${r.caption}`),
    "",
    "## Дополнительно",
    "",
    `- [Отзывы на Яндекс Картах](${SITE.reviews.mapsUrl})`,
    `- [Зеркала на заказ — сайт компании](${SITE.mirrorsUrl})`,
    `- [Политика конфиденциальности](${abs("/policy")})`,
    "",
    `Обновлено: ${SITE.contentUpdated}`,
    "",
  ];
  return new Response(body.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
