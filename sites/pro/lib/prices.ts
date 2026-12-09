import type { Kind, Opening } from "@/content/prices.generated";
import { PRICES } from "@/content/prices.generated";

// Нижняя граница «от» — самая дешёвая строка движка среди нужных видов. Цифры только отсюда.
export function lowPrice(kinds?: Kind[], opening?: Opening): number {
  const rows = PRICES.filter((p) => (!kinds || kinds.includes(p.kind)) && (!opening || p.opening === opening));
  return Math.min(...rows.map((p) => p.from));
}

// То же под ключ — с нашим замером и монтажом.
export function lowTurnkey(kinds?: Kind[], opening?: Opening): number {
  const rows = PRICES.filter((p) => (!kinds || kinds.includes(p.kind)) && (!opening || p.opening === opening));
  return Math.min(...rows.map((p) => p.turnkeyFrom));
}

export const rub = (n: number) => `${n.toLocaleString("ru-RU")} ₽`;
