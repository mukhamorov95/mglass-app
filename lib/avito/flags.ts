// Единый источник правды по флажкам квалификации заявок Авито.
// Читают: скоринг (scoreLead), бот (avitoManagerRuntime), классификатор импорта,
// карточка лида /crm/[id]. Добавить/убрать флаг — правка ТОЛЬКО здесь.
//
// Идея: вместо одного непрозрачного score 0–100 лид описывается набором дискретных
// флажков. Из них детерминированно (в коде, не моделью) считается готовность и
// решение «отдать менеджеру».

export type FlagGroup = 'core' | 'support' | 'info' | 'spec' | 'disqualify'

export type FlagKey =
  | 'product' | 'sizes' | 'params_confirmed' | 'finish_known' | 'contact'
  | 'place' | 'photo' | 'ready_measure' | 'measure_agreed' | 'address_known' | 'object_ready'
  | 'price_asked' | 'price_ok' | 'price_quoted' | 'b2b' | 'repeat_referral' | 'timeline' | 'budget'
  | 'in_zone' | 'object_type' | 'stall' | 'big_deal'
  | 'spec_kind' | 'spec_thickness' | 'spec_material' | 'spec_edge'
  | 'spec_tempering' | 'spec_holes' | 'spec_curves' | 'spec_facet'
  | 'not_our_profile' | 'refused' | 'spam'

export type LeadFlags = Partial<Record<FlagKey, boolean>>

export type FlagDef = {
  key: FlagKey
  label: string          // как показываем менеджеру в карточке
  group: FlagGroup
  weight: number         // вклад в readiness (для не-disqualify групп)
  isCore?: boolean       // входит в портрет клиента — собран портрет, клиент уходит менеджеру
  askPriority?: number   // порядок, в котором бот узнаёт недостающее (меньше — раньше)
  ask?: string           // подсказка боту: что узнать, одним коротким вопросом
  desc?: string          // подсказка модели: когда ставить флаг
  byCode?: boolean       // ставит только код; модели флаг не показываем и от неё не берём
}

// Портрет клиента. 17.09.2026: изделие, размеры, чистовая, телефон — и сразу менеджеру.
// 07.12.2026 (профиль продажника): всю подготовку до менеджера делает Иван. К портрету
// добавлены сверка параметров («правильно понял: стекло такое-то, фурнитура такая-то?»)
// и адрес («чтобы посчитать под ключ»). Менеджер, подключаясь, ничего не переспрашивает.
// Факты (стоимость замера, условия) — только из базы знаний, здесь их нет намеренно.
export const FLAGS: FlagDef[] = [
  // 🎯 Портрет клиента
  { key: 'product', label: 'Изделие определено', group: 'core', weight: 3, isCore: true, askPriority: 0,
    ask: 'какое изделие нужно',
    desc: 'клиент назвал изделие нашего профиля (душевая/зеркало/лофт/стекло)' },
  { key: 'sizes', label: 'Размеры', group: 'core', weight: 3, isCore: true, askPriority: 1,
    ask: 'примерные размеры',
    desc: 'есть размеры хотя бы примерные' },
  { key: 'params_confirmed', label: 'Стекло и фурнитура сверены', group: 'core', weight: 2, isCore: true, askPriority: 2,
    ask: 'сверить параметры одной фразой: «Для уточнения: стекло такое-то, фурнитура такого-то цвета, верно?» — даже если это видно на эскизе. Чего клиент не называл, предложи вариант из базы знаний',
    desc: 'клиент подтвердил или назвал стекло (тип, цвет) и цвет фурнитуры/профиля' },
  { key: 'finish_known', label: 'Известно про чистовую отделку', group: 'core', weight: 2, isCore: true, askPriority: 3,
    ask: 'готовы ли чистовые поверхности: плитка положена, стены и пол больше не меняются',
    desc: 'клиент ответил, готовы ли чистовые поверхности — неважно, да или нет' },
  { key: 'address_known', label: 'Адрес объекта', group: 'core', weight: 2, isCore: true, askPriority: 4,
    ask: 'адрес объекта — «чтобы посчитать всё под ключ, с доставкой и монтажом»',
    desc: 'клиент назвал адрес объекта (хотя бы улицу и дом или ЖК)' },
  { key: 'contact', label: 'Телефон получен', group: 'core', weight: 3, isCore: true, askPriority: 5,
    ask: 'телефон, чтобы менеджер связался',
    desc: 'клиент оставил номер телефона' },

  // ⚡ Усиливающие — видны менеджеру, бот их не выспрашивает
  { key: 'place', label: 'Место/тип установки', group: 'support', weight: 1,
    desc: 'понятно, где и как ставится (ниша/угол/проём/стена)' },
  { key: 'photo', label: 'Фото места установки', group: 'support', weight: 2,
    desc: 'клиент прислал фото проёма/места установки' },
  { key: 'object_ready', label: 'Чистовая отделка готова', group: 'support', weight: 2,
    desc: 'клиент подтвердил: чистовая отделка готова (плитка выложена, поддон/ванна стоят)' },
  { key: 'price_asked', label: 'Спросил цену', group: 'support', weight: 2,
    desc: 'клиент спросил цену или стоимость — сигнал покупки' },
  { key: 'ready_measure', label: 'Готов на замер', group: 'support', weight: 2,
    desc: 'клиент сам заговорил о замере или не против выезда' },
  { key: 'measure_agreed', label: 'Согласился на замер', group: 'support', weight: 2,
    desc: 'клиент явно согласился на замер' },
  { key: 'price_ok', label: 'Цена устроила', group: 'support', weight: 2,
    desc: 'цена названа и клиента устроила (важно: «дорого» — НЕ ставит этот флаг и НЕ отказ)' },
  { key: 'price_quoted', label: 'Цена озвучена', group: 'support', weight: 1,
    desc: 'клиенту назвали цену' },
  { key: 'b2b', label: 'Дизайнер / прораб / опт', group: 'support', weight: 2,
    desc: 'профессиональный покупатель (дизайнер, прораб, мастерская, производство, опт) или заказ стекла/зеркала деталями по размерам: резка, кромка, закалка' },
  { key: 'repeat_referral', label: 'Повторный / по рекомендации', group: 'support', weight: 2,
    desc: 'уже покупал у нас или пришёл по рекомендации — приоритетный клиент' },
  { key: 'timeline', label: 'Есть сроки', group: 'support', weight: 1,
    desc: 'есть срок или привязка к ремонту' },
  { key: 'budget', label: 'Бюджет подтверждён', group: 'support', weight: 1,
    desc: 'клиент назвал/подтвердил бюджет' },
  { key: 'in_zone', label: 'Москва / МО', group: 'support', weight: 1,
    desc: 'объект в Москве или области' },

  // ℹ️ Инфо-сегментация и состояние
  { key: 'object_type', label: 'Тип объекта известен', group: 'info', weight: 1,
    desc: 'выяснен тип объекта: квартира / частный дом / коммерция' },
  { key: 'stall', label: 'Отложен (ремонт/отпуск/позже)', group: 'info', weight: 0,
    desc: 'клиент отложил: «ремонт идёт», «в отпуске», «позже» — НЕ отказ' },
  // Ставит код, а не модель: предварительная сумма от 100 000 ₽ (решение владельца 07.12).
  // Иван ведёт дальше, а менеджер сразу видит, что сделка крупная.
  { key: 'big_deal', label: 'Крупная сделка (от 100 000 ₽)', group: 'info', weight: 0, byCode: true },

  // 🔷 Иван B2B: заказ стекла или зеркала по деталям. Флаг значит «параметр ясен» —
  // клиент назвал его, ответил на вопрос или параметр к заказу не относится. Порядок и
  // вопросы — lib/b2b/specQuestions.ts. Что видно в тексте, ставит код.
  { key: 'spec_kind', label: 'B2B: стекло или зеркало', group: 'spec', weight: 0,
    desc: 'B2B: ясно, стекло это или зеркало' },
  { key: 'spec_thickness', label: 'B2B: толщина', group: 'spec', weight: 0,
    desc: 'B2B: клиент назвал толщину' },
  { key: 'spec_material', label: 'B2B: материал', group: 'spec', weight: 0,
    desc: 'B2B: ясен материал стекла — обычное, осветлённое или тонированное' },
  { key: 'spec_edge', label: 'B2B: кромка', group: 'spec', weight: 0,
    desc: 'B2B: ясно про обработку кромки — полировка, шлифовка или не нужна' },
  { key: 'spec_tempering', label: 'B2B: закалка', group: 'spec', weight: 0,
    desc: 'B2B: клиент ответил, нужна ли закалка (да или нет)' },
  { key: 'spec_holes', label: 'B2B: отверстия и вырезы', group: 'spec', weight: 0,
    desc: 'B2B: ясно, есть ли отверстия или вырезы (да или нет)' },
  { key: 'spec_curves', label: 'B2B: криволинейка', group: 'spec', weight: 0,
    desc: 'B2B: ясно, есть ли скруглённые углы или фигурные детали (да или нет)' },
  { key: 'spec_facet', label: 'B2B: фацет', group: 'spec', weight: 0,
    desc: 'B2B: про фацет всё ясно — клиент его не просил, или сказал, на каких деталях' },

  // ⛔ Дисквалификация — гасит лид (readiness → 0, статус → refused)
  { key: 'not_our_profile', label: 'Не наш профиль', group: 'disqualify', weight: 0,
    desc: 'запрос не по нашему профилю (что не делаем — в базе знаний)' },
  { key: 'refused', label: 'Явный отказ', group: 'disqualify', weight: 0,
    desc: 'клиент явно отказался («не интересно / уже купил / передумал»); «дорого» сюда НЕ входит' },
  { key: 'spam', label: 'Спам / нерелевант', group: 'disqualify', weight: 0,
    desc: 'спам или нерелевантное сообщение' },
]

export const FLAG_BY_KEY = Object.fromEntries(FLAGS.map(f => [f.key, f])) as Record<FlagKey, FlagDef>
export const CORE_KEYS: FlagKey[] = FLAGS.filter(f => f.isCore).map(f => f.key)
export const POSITIVE_FLAGS: FlagDef[] = FLAGS.filter(f => f.group !== 'disqualify')
// Флаги, которые снимает с переписки модель. Остальные ставит код.
export const MODEL_FLAGS: FlagDef[] = FLAGS.filter(f => !f.byCode)
export const DISQUALIFY_KEYS: FlagKey[] = FLAGS.filter(f => f.group === 'disqualify').map(f => f.key)

// Порядок, в котором бот добывает недостающие флаги (по одному за сообщение).
export const ASK_ORDER: FlagKey[] = FLAGS
  .filter(f => f.askPriority != null)
  .sort((a, b) => (a.askPriority! - b.askPriority!))
  .map(f => f.key)
