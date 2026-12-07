import { PRICES, type PriceKey } from "@/content/prices.generated";
import { SITE } from "@/lib/site";

// Цены «от» считает движок приложения (scripts/site-zerkala-prices.ts в mglass-app),
// руками они не пишутся. На страницы выходят, только когда SITE.pricesOn = true.
export type { PriceKey };
export const PRICE_TERMS = "Серебро 4 мм, без доставки и монтажа";

export const rub = (n: number) => `${n.toLocaleString("ru-RU")} ₽`;

export function pricesFor(keys: readonly PriceKey[] | undefined) {
  if (!SITE.pricesOn || !keys?.length) return [];
  return keys.map((k) => PRICES[k]);
}

export function lowPrice(keys: readonly PriceKey[] | undefined): number | undefined {
  const list = pricesFor(keys);
  return list.length ? Math.min(...list.map((p) => p.from)) : undefined;
}

// Для ответов «Сколько стоит»: «От 5 000 ₽ — зеркало 600 × 800 мм без подсветки (серебро 4 мм, …).»
// Цены выключены — пустая строка, и ответ остаётся прежним.
export function priceSentence(keys: readonly PriceKey[]): string {
  const list = pricesFor(keys);
  if (!list.length) return "";
  const s = list.map((p) => `от ${rub(p.from)} — ${p.label}`).join("; ");
  return `${s[0].toUpperCase()}${s.slice(1)} (${PRICE_TERMS.toLowerCase()}).`;
}

export function withPrice(keys: readonly PriceKey[], text: string): string {
  return [priceSentence(keys), text].filter(Boolean).join(" ");
}
