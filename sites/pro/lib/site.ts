// Факты о компании для сайта душевых mglass.pro — одно место. У каждого значения источник.
// Устроено как sites/zerkala/lib/site.ts: confirmed: false — владелец ещё не подтвердил
// именно для этого сайта, и открыть сайт для индексации (SITE_INDEXABLE=1) нельзя.

import { STATS } from "@/content/stats.generated";

type Fact<T> = { value: T; source: string; confirmed: boolean };

function siteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel) return `https://${vercel}`;
  return "http://localhost:3200";
}

const SOURCE_TEXT = "Здравствуйте! Пишу с сайта mglass.pro, хочу рассчитать душевую.";

export const FACTS = {
  phone: {
    value: { display: "+7 (931) 109-75-35", href: "tel:+79311097535" },
    source: "номер на mglass.pro (Tilda, 08.12.2026) и единственный номер сайта зеркал — слова владельца 23.09.2026",
    confirmed: true,
  },
  email: {
    value: "mglass.ceo@gmail.com",
    source: "почта в шапке и контактах mglass.pro (Tilda, 08.12.2026)",
    confirmed: true,
  },
  foundedYear: {
    value: 2019,
    source: "ОГРНИП 319502700094848 — ИП зарегистрирован в 2019; mglass.pro «работает с 2019 г»",
    confirmed: true,
  },
  orders: {
    value: "5000+",
    source: "слова владельца 08.12.2026: «я бы придерживался 18 месяцев и 5000 плюс заказов» (~400 объектов в год с 2019)",
    confirmed: true,
  },
  warrantyMonths: {
    value: 18,
    source: "слова владельца 08.12.2026: «Гарантия 18 месяцев, 3 года нужно убрать»; warrantyMonths: 18 в lib/companyRequisites.ts",
    confirmed: true,
  },
  warrantySelfMonths: {
    value: 12,
    source: "слова владельца 08.12.2026: «Гарантия на стекло и фурнитуру 12 месяцев» — при самостоятельном монтаже; под ключ — warrantyMonths",
    confirmed: true,
  },
  measureCredited: {
    value: "стоимость замера вычитается из заказа под ключ с монтажом",
    source: "слова владельца 08.12.2026: «Замер вычитается из стоимости заказа при заказе под ключ с монтажом»",
    confirmed: true,
  },
  ownShop: {
    value: "Собственный цех",
    source: "слова владельца 09.12.2026: «Не надо убирать с главной собственный цех»; производство в Мытищах — слова владельца 01.10.2026",
    confirmed: true,
  },
  free3dProject: {
    value: "бесплатный 3D-проект",
    source: "слова владельца 09.12.2026: оставить на главной; клиентский 3D-конструктор доводит вкладка приложения — docs/configurator/SITE_CONFIGURATOR_TASK.md",
    confirmed: true,
  },
  leadTime: {
    value: "15 рабочих дней",
    source: "mglass.pro (Tilda, 08.12.2026): «Срок производства 15 рабочих дней» — перенесено без изменений",
    confirmed: true,
  },
  glass: {
    value: "закалённое стекло 8 мм",
    source: "mglass.pro (Tilda, 08.12.2026) и движок расчёта душевых (толщина по умолчанию 8 мм)",
    confirmed: true,
  },
  legalName: { value: "ИП Мухаморов Владислав Сергеевич", source: "lib/companyRequisites.ts (EXECUTOR)", confirmed: true },
  inn: { value: "668505859957", source: "lib/companyRequisites.ts (EXECUTOR)", confirmed: true },
  ogrnip: { value: "319502700094848", source: "lib/companyRequisites.ts (EXECUTOR)", confirmed: true },
  serviceArea: { value: "Москва и Московская область", source: "mglass.pro: «в Москве и МО с 2019 г»", confirmed: true },
  hours: { value: "Пн–Пт 8:00–18:00, Сб 8:00–15:00", source: "контакты mglass.pro (Tilda, 08.12.2026)", confirmed: true },
  address: {
    value: {
      street: "1-й Силикатный пер., 12Б/1",
      locality: "Мытищи",
      region: "Московская область",
      full: "Московская обл., г. Мытищи, 1-й Силикатный пер., 12Б/1",
      mapsUrl: "https://yandex.ru/maps/org/mglass_ru/160929264216/",
    },
    source: "контакты mglass.pro + карточка «MGlass.ru» на Яндекс Картах (org 160929264216)",
    confirmed: true,
  },
  // Внешние профили компании — в sameAs разметки Organization: нейросети и поиск склеивают
  // компанию по одинаковым названию, адресу и телефону на разных площадках (маршрут SEO/GEO, С6).
  // Видимой ссылкой на сайте — после обновления карточки 2ГИС (там старый номер и рубрика «Перегородки»).
  profiles: {
    value: {
      twoGis: "https://2gis.ru/mytishchi/firm/70000001093964296",
    },
    source: "2ГИС, карточка «Mglass. ru», открыта 09.12.2026: адрес 1-й Силикатный пер., 12Б/1, Мытищи совпал, телефон — рабочий мобильный менеджера (docs/LEAD_DAY_NOTES_ROUTE.md); «да» владельца на профили на сайтах 09.12.2026",
    confirmed: true,
  },
  // Номер 925 подключён к CRM через Wazzup (WhatsApp «MGlass 1», Telegram, MAX). Готовый текст
  // «Пишу с сайта mglass.pro» — по нему CRM узнаёт источник сделки (распознавание — PR 1394).
  messengers: {
    value: {
      whatsapp: `https://wa.me/79257885837?text=${encodeURIComponent(SOURCE_TEXT)}`,
      telegram: "https://t.me/+79257885837",
      max: "https://max.ru/u/f9LHodD0cOLhvxTCrUAc3aqv83meYNV8k8tDdiBAKW-zArzb_5sa9OsfwvU",
    },
    source: "поручение владельца 08.12.2026: кнопки WhatsApp/Telegram на номер 925 с текстом «Пишу с сайта mglass.pro»; ссылки — как на сайте зеркал (sites/zerkala/lib/site.ts)",
    confirmed: true,
  },
} satisfies Record<string, Fact<unknown>>;

export const SITE = {
  brand: "MGLASS",
  name: "MGLASS — душевые перегородки на заказ",
  url: siteUrl(),
  indexable: process.env.SITE_INDEXABLE === "1",
  locale: "ru_RU",
  phone: FACTS.phone.value,
  email: FACTS.email.value,
  foundedYear: FACTS.foundedYear.value,
  orders: FACTS.orders.value,
  warrantyMonths: FACTS.warrantyMonths.value,
  warrantySelfMonths: FACTS.warrantySelfMonths.value,
  leadTime: FACTS.leadTime.value,
  measureCredited: FACTS.measureCredited.value,
  ownShop: FACTS.ownShop.value,
  free3dProject: FACTS.free3dProject.value,
  glass: FACTS.glass.value,
  legalName: FACTS.legalName.value,
  inn: FACTS.inn.value,
  ogrnip: FACTS.ogrnip.value,
  serviceArea: FACTS.serviceArea.value,
  hours: FACTS.hours.value,
  address: FACTS.address.value,
  messengers: FACTS.messengers.value,
  profiles: FACTS.profiles.value,
  // Счётчик заказов за год — из «Продаж M-Glass» (crm_sales), обновляется раз в неделю
  // скриптом scripts/site-pro-stats.ts в mglass-app. Руками не правится.
  stats: STATS,
  reviews: {
    orgId: "160929264216",
    mapsUrl: FACTS.address.value.mapsUrl,
    widgetUrl: "https://yandex.ru/maps-reviews-widget/160929264216?comments",
  },
  // Сайт зеркал — соседний сайт компании; ссылка в подвале и в «О компании», как сейчас на Tilda.
  mirrorsUrl: "https://www.mglass-zerkala.ru/",
  // Заявки квиза и формы — в приём заявок mglass-app (site_leads → CRM + Telegram владельцу),
  // источник site-pro. Локально выключено, чтобы проверка формы не будила владельца.
  leadEndpoint: process.env.NEXT_PUBLIC_LEAD_ENDPOINT || (process.env.VERCEL ? "https://mglass-app.vercel.app/api/configurator/lead" : ""),
  leadSource: "site-pro",
  productionDomain: "mglass.pro",
  // Свой счётчик 113436523. GTM и счётчик подрядчика, calltracking.ru и victorycorp.ru
  // не переносим — решение владельца 08.12.2026 («мы за них не платим, их можно убрать»).
  metrikaId: process.env.NEXT_PUBLIC_YM_ID || "",
  // Envybox (обратный звонок + чат), как сейчас на Tilda; его заявки идут в CRM через
  // /api/intake/envybox. Код виджета задаётся переменной сборки, пусто — виджета нет.
  // На Tilda стояли два виджета (wcb_code 3f55… и cc71…) — переносим оба, через запятую.
  envyboxCodes: (process.env.NEXT_PUBLIC_ENVYBOX_CODE || "").split(",").map((c) => c.trim()).filter(Boolean),
  // Подтверждения Вебмастера и Search Console — те же метатеги, что стояли на Tilda (08.12.2026),
  // чтобы права на сайт в обоих кабинетах не слетели при переезде.
  yandexVerification: process.env.NEXT_PUBLIC_YANDEX_VERIFICATION || "",
  googleVerification: process.env.NEXT_PUBLIC_GOOGLE_VERIFICATION || "",
  // Цены «от» считает движок душевых приложения (content/prices.generated.ts).
  // «Да» владельца на цены квиза и тексты — 08.12.2026 вечером, вместе с переключением домена.
  pricesApproved: true,
  contentUpdated: "2026-12-10",
};

export function unconfirmedFacts(): string[] {
  return Object.entries(FACTS)
    .filter(([, f]) => !f.confirmed)
    .map(([k, f]) => `${k}: ${JSON.stringify(f.value)} (источник: ${f.source})`);
}

export function assertLaunchReady(): void {
  if (!SITE.indexable) return;
  const open = unconfirmedFacts();
  if (open.length) {
    throw new Error(`SITE_INDEXABLE=1, но факты не подтверждены владельцем:\n- ${open.join("\n- ")}`);
  }
  if (!SITE.pricesApproved) {
    throw new Error("SITE_INDEXABLE=1, но цены квиза не подтверждены владельцем (SITE.pricesApproved)");
  }
  if (!/^https:\/\//.test(SITE.url) || SITE.url.includes("vercel.app")) {
    throw new Error(`SITE_INDEXABLE=1 требует боевой домен в NEXT_PUBLIC_SITE_URL, сейчас: ${SITE.url}`);
  }
}

export const abs = (path: string) => `${SITE.url}${path === "/" ? "" : path}`;
