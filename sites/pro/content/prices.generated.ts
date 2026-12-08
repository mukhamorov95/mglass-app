// Цены «от» для квиза mglass.pro — движком душевых приложения (shower_quote → serverQuote,
// сметчик от ИП, цена при целевой марже). Руками цифры не придумывать.
// Пересчёт — инструментом shower_quote коннектора M-Glass с параметрами из строк ниже
// (модель, размер, tier): engine — with_measure=false, with_install=false (изделие),
// turnkey — с замером и монтажом (по умолчанию). Себестоимость в файл не идёт: репозиторий публичный.
// Решение владельца 08.12.2026: на сайте цена ИЗДЕЛИЯ (стекло, фурнитура, чертёж, брак).
// Замер и монтаж — опция «под ключ» по Москве и области; без неё — самостоятельный монтаж
// по нашей схеме, доставка по России отдельно.
// Условия: стекло прозрачное закалённое 8 мм, высота 2000 мм, двери по умолчанию движка, без доставки.
// from / turnkeyFrom — цена движка, округлённая вверх до 100 ₽ для витрины.
export const PRICES_COMPUTED_AT = "2026-12-08";

export const PRICE_TERMS = "прозрачное закалённое стекло 8 мм, без доставки";

export type Kind = "corner" | "niche" | "walkin";
export type Opening = "swing" | "sliding";
export type Tier = "budget" | "premium";

type Row = { kind: Kind; opening: Opening | null; tier: Tier; model: string; size: string; engine: number; from: number; turnkey: number; turnkeyFrom: number };

export const PRICES: Row[] = [
  { kind: "niche", opening: "swing", tier: "budget", model: "М2", size: "1000 × 2000 мм", engine: 40430, from: 40500, turnkey: 68020, turnkeyFrom: 68100 },
  { kind: "niche", opening: "swing", tier: "premium", model: "М2", size: "1000 × 2000 мм", engine: 68900, from: 68900, turnkey: 96490, turnkeyFrom: 96500 },
  { kind: "niche", opening: "sliding", tier: "budget", model: "М10", size: "1500 × 2000 мм", engine: 48060, from: 48100, turnkey: 75650, turnkeyFrom: 75700 },
  { kind: "niche", opening: "sliding", tier: "premium", model: "М10", size: "1500 × 2000 мм", engine: 68680, from: 68700, turnkey: 96270, turnkeyFrom: 96300 },
  { kind: "corner", opening: "swing", tier: "budget", model: "М7", size: "900 × 900 × 2000 мм", engine: 52100, from: 52100, turnkey: 89850, turnkeyFrom: 89900 },
  { kind: "corner", opening: "swing", tier: "premium", model: "М7", size: "900 × 900 × 2000 мм", engine: 83610, from: 83700, turnkey: 121360, turnkeyFrom: 121400 },
  { kind: "corner", opening: "sliding", tier: "budget", model: "М8", size: "1000 × 1000 × 2000 мм", engine: 65140, from: 65200, turnkey: 113050, turnkeyFrom: 113100 },
  { kind: "corner", opening: "sliding", tier: "premium", model: "М8", size: "1000 × 1000 × 2000 мм", engine: 89550, from: 89600, turnkey: 137470, turnkeyFrom: 137500 },
  // М1 — стекло 1000 × 2000 мм (ширина проёма 1613: стекло занимает 0,62 проёма), П-профиль, труба 30 × 10
  // с креплением к стене и держателем стекла — базовое изделие по слову владельца 08.12.2026.
  { kind: "walkin", opening: null, tier: "budget", model: "М1", size: "стекло 1000 × 2000 мм", engine: 27890, from: 27900, turnkey: 45320, turnkeyFrom: 45400 },
  { kind: "walkin", opening: null, tier: "premium", model: "М1", size: "стекло 1000 × 2000 мм", engine: 34550, from: 34600, turnkey: 51970, turnkeyFrom: 52000 },
];
