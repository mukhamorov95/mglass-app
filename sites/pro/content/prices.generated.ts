// Цены «от» для квиза mglass.pro — движком душевых приложения (shower_quote → serverQuote,
// сметчик от ИП, цена при целевой марже). Руками цифры не придумывать.
// Пересчёт — инструментом shower_quote коннектора M-Glass (тот же serverQuote, что у визуализатора)
// с параметрами из строк ниже (модель, размер, tier); from = ceil(engine / 100) * 100.
// Себестоимость в файл не идёт: репозиторий сайта публичный.
// Условия: стекло прозрачное закалённое 8 мм, высота 2000 мм, двери по умолчанию движка;
// в цену входят замер, чертёж и монтаж, доставка — отдельно.
// engine — цена движка до рубля, from — она же, округлённая вверх до 100 ₽ для витрины.
export const PRICES_COMPUTED_AT = "2026-12-08";

export const PRICE_TERMS = "прозрачное закалённое стекло 8 мм, с замером и монтажом, без доставки";

export type Kind = "corner" | "niche" | "walkin";
export type Opening = "swing" | "sliding";
export type Tier = "budget" | "premium";

type Row = { kind: Kind; opening: Opening | null; tier: Tier; model: string; size: string; engine: number; from: number };

export const PRICES: Row[] = [
  { kind: "niche", opening: "swing", tier: "budget", model: "М2", size: "1000 × 2000 мм", engine: 68020, from: 68100 },
  { kind: "niche", opening: "swing", tier: "premium", model: "М2", size: "1000 × 2000 мм", engine: 96490, from: 96500 },
  { kind: "niche", opening: "sliding", tier: "budget", model: "М10", size: "1500 × 2000 мм", engine: 75650, from: 75700 },
  { kind: "niche", opening: "sliding", tier: "premium", model: "М10", size: "1500 × 2000 мм", engine: 96270, from: 96300 },
  { kind: "corner", opening: "swing", tier: "budget", model: "М7", size: "900 × 900 × 2000 мм", engine: 89850, from: 89900 },
  { kind: "corner", opening: "swing", tier: "premium", model: "М7", size: "900 × 900 × 2000 мм", engine: 121360, from: 121400 },
  { kind: "corner", opening: "sliding", tier: "budget", model: "М8", size: "1000 × 1000 × 2000 мм", engine: 113050, from: 113100 },
  { kind: "corner", opening: "sliding", tier: "premium", model: "М8", size: "1000 × 1000 × 2000 мм", engine: 137470, from: 137500 },
  // М1 — стекло 1000 × 2000 мм (ширина проёма 1613: стекло занимает 0,62 проёма), П-профиль, труба 30 × 10
  // с креплением к стене и держателем стекла — базовое изделие по слову владельца 08.12.2026.
  { kind: "walkin", opening: null, tier: "budget", model: "М1", size: "стекло 1000 × 2000 мм", engine: 45320, from: 45400 },
  { kind: "walkin", opening: null, tier: "premium", model: "М1", size: "стекло 1000 × 2000 мм", engine: 51970, from: 52000 },
];
