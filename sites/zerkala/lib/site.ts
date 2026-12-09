// Факты о компании для сайта — одно место. У каждого значения источник.
// confirmed: false — владелец ещё не подтвердил именно для этого сайта.
// Открыть сайт для индексации (SITE_INDEXABLE=1) с неподтверждённым фактом
// нельзя: сборка упадёт в assertLaunchReady() со списком, что проверить.

type Fact<T> = { value: T; source: string; confirmed: boolean };

function siteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel) return `https://${vercel}`;
  return "http://localhost:3100";
}

export const FACTS = {
  phone: {
    value: { display: "+7 (931) 109-75-35", href: "tel:+79311097535" },
    source: "слова владельца 23.09.2026: «пусть везде будет телефон +7 (931) 109-75-35» — этот же номер оставлен единственным в карточке Яндекс Бизнеса вместо 495-го",
    confirmed: true,
  },
  foundedYear: {
    value: 2019,
    source: "ОГРНИП 319502700094848 — ИП зарегистрирован в 2019 (lib/companyRequisites.ts); mglass.pro «работает с 2019 г»",
    confirmed: true,
  },
  projects: {
    value: "5000+",
    source: "слова владельца 21.09.2026",
    confirmed: true,
  },
  legalName: {
    value: "ИП Мухаморов Владислав Сергеевич",
    source: "реквизиты исполнителя в договорах и счетах — lib/companyRequisites.ts (EXECUTOR)",
    confirmed: true,
  },
  inn: {
    value: "668505859957",
    source: "lib/companyRequisites.ts (EXECUTOR) — из шаблонов Договор/Счёт №0157-0",
    confirmed: true,
  },
  ogrnip: {
    value: "319502700094848",
    source: "lib/companyRequisites.ts (EXECUTOR)",
    confirmed: true,
  },
  leadTime: {
    value: { regular: "от 7 рабочих дней", urgent: "от 2 рабочих дней", urgentLed: "от 3 рабочих дней" },
    source: "слова владельца 21.09.2026: производство от 7 рабочих дней, срочно от 2, срочно с LED-подсветкой от 3",
    confirmed: true,
  },
  warrantyMonths: {
    value: 18,
    source: "слова владельца 21.09.2026; warrantyMonths: 18 в lib/companyRequisites.ts",
    confirmed: true,
  },
  measure: {
    value: "Выезжаем на замер",
    source: "слова владельца 21.09.2026 «замер для зеркал делаем»; бесплатно ли — не сказано, поэтому без «бесплатно»",
    confirmed: true,
  },
  serviceArea: {
    value: "Москва и Московская область",
    source: "слова владельца 22.09.2026",
    confirmed: true,
  },
  address: {
    value: {
      street: "1-й Силикатный пер., 12Б/1",
      locality: "Мытищи",
      region: "Московская область",
      full: "Московская обл., г. Мытищи, 1-й Силикатный пер., 12Б/1",
      mapsUrl: "https://yandex.ru/maps/org/mglass_ru/160929264216/",
    },
    source: "карточка «MGlass.ru» на Яндекс Картах (org 160929264216) + слова владельца 22.09.2026: «адрес в мытищах да»",
    confirmed: true,
  },
  shipping: {
    value: "Доставка транспортной компанией в любой регион",
    source: "слова владельца 22.09.2026: «либо доставка транспортной компанией в любой регион»",
    confirmed: true,
  },
  tintedThickness: {
    value: "4 мм",
    source: "слова владельца 08.12.2026: «бронза и графит 4, состаренное 4 мм» — 6 мм у тонированных не делаем",
    confirmed: true,
  },
  cutoutsPricing: {
    value: "Отверстия и вырезы считаются отдельно от полотна",
    source: "слова владельца 08.12.2026: «Отверстия и вырезы в рознице идут отдельно» (в B2B — отдельно с 25.11)",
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
  // Пустая ссылка — кнопки нет. У MAX нет ссылки по номеру: адрес max.ru/u/… выдаёт только
  // приложение на телефоне с этим номером (QR-код в профиле / «Контакты» → «+» → «Пригласить по ссылке»).
  // «Безопасный режим» MAX мешает переписке с незнакомцем — первое сообщение по кнопке проверять с чужого номера.
  messengers: {
    value: {
      whatsapp: `https://wa.me/79257885837?text=${encodeURIComponent("Здравствуйте! Пишу с сайта mglass-zerkala.ru, хочу рассчитать зеркало.")}`,
      telegram: "https://t.me/+79257885837",
      max: "https://max.ru/u/f9LHodD0cOLhvxTCrUAc3aqv83meYNV8k8tDdiBAKW-zArzb_5sa9OsfwvU",
    },
    source: "слова владельца 08.12.2026: «Добавь кнопку вотсап и Телеграм на сайт и можно ещё Макс»; Wazzup /v3/channels 08.12.2026: номер 925 подключён к CRM в WhatsApp («MGlass 1»), Telegram и MAX, все три активны; ссылка MAX — прислал владелец с рабочего телефона 925, 08.12.2026",
    confirmed: true,
  },
} satisfies Record<string, Fact<unknown>>;

export const SITE = {
  brand: "M-Glass",
  name: "M-Glass — зеркала на заказ",
  url: siteUrl(),
  indexable: process.env.SITE_INDEXABLE === "1",
  locale: "ru_RU",
  phone: FACTS.phone.value,
  foundedYear: FACTS.foundedYear.value,
  projects: FACTS.projects.value,
  legalName: FACTS.legalName.value,
  inn: FACTS.inn.value,
  ogrnip: FACTS.ogrnip.value,
  leadTime: FACTS.leadTime.value,
  warrantyMonths: FACTS.warrantyMonths.value,
  measure: FACTS.measure.value,
  serviceArea: FACTS.serviceArea.value,
  shipping: FACTS.shipping.value,
  address: FACTS.address.value,
  tintedThickness: FACTS.tintedThickness.value,
  cutoutsPricing: FACTS.cutoutsPricing.value,
  messengers: FACTS.messengers.value,
  profiles: FACTS.profiles.value,
  // Отзывы — официальным виджетом Яндекса с карточки «MGlass.ru» (org 160929264216):
  // копировать чужие отзывы к себе на сайт и размечать их своей разметкой нельзя
  // (правила Яндекса и Google). Виджет показывает живые отзывы и рейтинг и
  // обновляется сам — цифры на сайте не устареют.
  reviews: {
    orgId: "160929264216",
    mapsUrl: FACTS.address.value.mapsUrl,
    widgetUrl: "https://yandex.ru/maps-reviews-widget/160929264216?comments",
  },
  // Приём заявок — публичный маршрут mglass-app (site_leads + Telegram владельцу).
  // Локально по умолчанию выключен: иначе проверка формы будит владельца.
  leadEndpoint: process.env.NEXT_PUBLIC_LEAD_ENDPOINT || (process.env.VERCEL ? "https://mglass-app.vercel.app/api/configurator/lead" : ""),
  // Заявки идут в AmoCRM родной формой amoCRM (владелец 22.09.2026): лид создаёт виджет
  // amoCRM в браузере посетителя, наш код в CRM не пишет. Форма «Сайт зеркал —
  // mglass-zerkala.ru», воронка «Продажи» → «Неразобранное», тег «сайт-зеркала».
  // id и hash — публичные, они и так видны в коде любой страницы с формой.
  amoForm: {
    id: "1747238",
    hash: "2600451b11da58393f828487c0dbbe0e",
    src: "https://forms.amocrm.ru/forms/assets/js/amoforms.js?1790069110",
  },
  // Главный адрес — с www (22.09.2026). Голое имя mglass-zerkala.ru у части пользователей
  // с VPN (российские сайты идут мимо туннеля через провайдера) режется фильтром по точному
  // имени, а www проходит; к тому же www привязан к Vercel через CNAME, без ручных IP.
  // Голое имя только переадресует на www (настройка доменов в Vercel).
  productionDomain: "www.mglass-zerkala.ru",
  metrikaId: process.env.NEXT_PUBLIC_YM_ID || "",
  // Виджет Envybox (обратный звонок + чат), как на mglass.pro. Пусто — виджета нет: код
  // виджета для этого домена и маршрут его сделок в amo выбирает владелец.
  envyboxCode: process.env.NEXT_PUBLIC_ENVYBOX_CODE || "",
  // Свой виджет связи вместо Envybox (app.mglass.pro/w/contact.js, docs/sites/CONTACT_WIDGET_ROUTE.md):
  // «Перезвоните мне» → сделка в CRM приложения и звонок АТС очереди менеджеров, всплывающее окно.
  // Владелец 09.12.2026: «Да, конечно, ставь на сайт зеркал». Собрать без виджета — NEXT_PUBLIC_CONTACT_WIDGET=off.
  contactWidget: process.env.NEXT_PUBLIC_CONTACT_WIDGET !== "off",
  // Заявки виджета уходят в приложение только из боевой сборки (build:static); локально — демо, без звонка и Telegram.
  contactWidgetLive: process.env.STATIC_EXPORT === "1",
  yandexVerification: process.env.NEXT_PUBLIC_YANDEX_VERIFICATION || "",
  // Цены «от» (content/prices.generated.ts, считает движок приложения). Включены 08.12 по
  // «да» владельца на цифры; новые цифры после пересчёта — снова через его «да».
  pricesOn: true,
  // Дата последней правки текстов — идёт в lastmod карты сайта. Меняется руками
  // вместе с текстами: «сегодня» на каждой сборке Яндекс быстро перестаёт читать.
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
    throw new Error(
      `SITE_INDEXABLE=1, но факты не подтверждены владельцем:\n- ${open.join("\n- ")}\n` +
        "Подтвердите их в sites/zerkala/lib/site.ts (confirmed: true) или уберите SITE_INDEXABLE.",
    );
  }
  if (!/^https:\/\//.test(SITE.url) || SITE.url.includes("vercel.app")) {
    throw new Error(`SITE_INDEXABLE=1 требует боевой домен в NEXT_PUBLIC_SITE_URL, сейчас: ${SITE.url}`);
  }
}

export const abs = (path: string) => `${SITE.url}${path === "/" ? "" : path}`;
