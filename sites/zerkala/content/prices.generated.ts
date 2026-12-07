// Сгенерировано: npx tsx scripts/site-zerkala-prices.ts --write (из mglass-app). Руками не править.
// Цена = себестоимость «Расчёта» (lib/mirror/mirrorCost) + сборка и комплектующие из materials,
// делённая на (1 − маржа − налог); financial_settings · mirror: маржа 40%, налог 12%. Серебро 4 мм, без доставки и монтажа.
// engine — цена до рубля, from — она же, округлённая вверх до 100 ₽ для витрины.
export const PRICES_COMPUTED_AT = "2026-12-08";

export const PRICES = {
  plain600x800: { from: 5000, engine: 5000, label: "зеркало 600 × 800 мм без подсветки" },
  aura600x800: { from: 11000, engine: 10969, label: "зеркало 600 × 800 мм с подсветкой-аурой и сенсорным выключателем" },
  full600x1800: { from: 6100, engine: 6010, label: "зеркало 600 × 1800 мм в полный рост без подсветки" },
} as const;

export type PriceKey = keyof typeof PRICES;
