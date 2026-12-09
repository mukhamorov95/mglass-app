// Уровень сметчика — «прокачка» как в игре, но по живым цифрам (просьба владельца 09.12.2026).
//
// Уровень не ставится руками: он вычисляется из того, что сметчик реально знает и сделал.
// Каждый уровень — набор условий; следующий уровень показывает, чего не хватает и что
// сделать, чтобы его взять. Чистый модуль: метрики собирает lib/smeta/progressServer.ts.

export type SmetchikMetrics = {
  rules: number               // действующие правила в разделе «Сметы» на /ai/knowledge
  estimates: number           // смет по сделкам через агента
  kpDrafts: number            // из них ушли черновиком КП в сделку
  questionsAsked: number      // смет, где сметчик спрашивал менеджера
  lessonsOpen: number         // поправки менеджеров ждут «да» владельца
  lessonsLearned: number      // поправки менеджеров, ставшие правилом
  queue: number               // сделок ждут сметы сейчас
  factChecked: number         // смет, сверенных с фактом закупок
  factErrorPct: number | null // средняя ошибка себестоимости к факту, %
  ratesToReview: number       // ставок с пометкой «проверить»
}

export type Goal = { label: string; done: boolean; now: string; how: string }
export type LevelDef = { n: number; title: string; meaning: string; goals: (m: SmetchikMetrics) => Goal[] }

const g = (label: string, done: boolean, now: string, how: string): Goal => ({ label, done, now, how })

export const LEVELS: LevelDef[] = [
  {
    n: 1, title: 'Знает методику',
    meaning: 'Считает себестоимость по ставкам и формуле: только переменные, цена делением, пол 30%.',
    goals: m => [g('Ставки сметчика в базе', true, 'smeta_rates', 'уже есть'),
      g('Правила себестоимости', m.rules >= 5, `${m.rules} правил`, 'записать методику в раздел «Сметы»')],
  },
  {
    n: 2, title: 'Первые сметы',
    meaning: 'Считал живые сделки, менеджеры видели его черновики КП.',
    goals: m => [g('Смет по сделкам', m.estimates >= 5, `${m.estimates} из 5`, 'менеджеры жмут «Передать сметчику» в сделке, владелец — «посчитай очередь»'),
      g('Черновиков КП в сделках', m.kpDrafts >= 3, `${m.kpDrafts} из 3`, 'смета с make_kp — черновик КП на менеджера сделки')],
  },
  {
    n: 3, title: 'Учится у менеджеров',
    meaning: 'Поправки менеджеров к его сметам превращаются в правила.',
    goals: m => [g('Смет по сделкам', m.estimates >= 20, `${m.estimates} из 20`, 'больше сделок через сметчика'),
      g('Правил из поправок менеджеров', m.lessonsLearned >= 5, `${m.lessonsLearned} из 5`, 'одобрять предложения во вкладке «Чего не знает» на /ai/knowledge'),
      g('Ставок «проверить»', m.ratesToReview <= 3, `${m.ratesToReview} (надо ≤ 3)`, 'вписать эквайринг, отсрочку, утвердить зоны доставки B2B')],
  },
  {
    n: 4, title: 'Сверен с фактом',
    meaning: 'Его себестоимость сравнивается с тем, что реально закупили и заплатили монтажникам.',
    goals: m => [g('Смет сверено с фактом закупок', m.factChecked >= 10, `${m.factChecked} из 10`, 'подключить таблицу закупок к сверке смет'),
      g('Ошибка к факту', m.factErrorPct != null && m.factErrorPct <= 10, m.factErrorPct == null ? 'не измерена' : `${m.factErrorPct}% (надо ≤ 10%)`, 'править ставки по отклонениям')],
  },
  {
    n: 5, title: 'Точный сметчик',
    meaning: 'Себестоимость сходится с фактом, ему можно доверять цену без перепроверки.',
    goals: m => [g('Смет сверено с фактом', m.factChecked >= 50, `${m.factChecked} из 50`, 'сверка каждого закрытого заказа'),
      g('Ошибка к факту', m.factErrorPct != null && m.factErrorPct <= 5, m.factErrorPct == null ? 'не измерена' : `${m.factErrorPct}% (надо ≤ 5%)`, 'ставки по факту за квартал')],
  },
]

export type Progress = {
  level: number              // 0 — ни один уровень не взят
  title: string
  meaning: string
  levels: { n: number; title: string; meaning: string; done: boolean; goals: Goal[] }[]
  next: { n: number; title: string; goals: Goal[]; pct: number } | null
}

// Уровни берутся по порядку: нельзя быть «сверенным с фактом», не сделав первых смет.
export function smetchikProgress(m: SmetchikMetrics): Progress {
  const levels = LEVELS.map(l => {
    const goals = l.goals(m)
    return { n: l.n, title: l.title, meaning: l.meaning, done: goals.every(x => x.done), goals }
  })
  let level = 0
  for (const l of levels) { if (l.done) level = l.n; else break }
  const cur = levels.find(l => l.n === level)
  const nx = levels.find(l => l.n === level + 1) ?? null
  return {
    level,
    title: cur?.title ?? 'Без уровня',
    meaning: cur?.meaning ?? 'Ещё не знает методику.',
    levels,
    next: nx ? { n: nx.n, title: nx.title, goals: nx.goals, pct: Math.round(nx.goals.filter(x => x.done).length / nx.goals.length * 100) } : null,
  }
}

export type SkillState = 'yes' | 'partial' | 'no'
export type Skill = { name: string; state: SkillState; note: string }

// Что умеет сегодня — честно, со слабыми местами из аудита 09.12.2026.
export const SKILLS: Skill[] = [
  { name: 'Читает сделку', state: 'yes', note: 'клиент, адрес, изделие, замеры, расчёты, договорённости (deal_brief)' },
  { name: 'Снимает размеры с фото и чертежей', state: 'yes', note: 'deal_images; неясное не угадывает, а спрашивает' },
  { name: 'Спрашивает менеджера', state: 'yes', note: 'вопросы появляются в карточке сделки, ответ возвращает заявку в очередь' },
  { name: 'Смета → черновик КП', state: 'yes', note: 'цену считает код; у каждой суммы источник, оценки помечены' },
  { name: 'Душевые', state: 'yes', note: 'комплект фурнитуры, раскрой стёкол и хлыстов, монтаж и доставка' },
  { name: 'Зеркала', state: 'partial', note: 'честная себестоимость — в PR 1426; быстрый расчёт без строк сборки не даёт цену' },
  { name: 'Перегородки (лофт)', state: 'partial', note: 'только полной сметой: быстрый расчёт выключен, ставки монтажа нет' },
  { name: 'Стекло B2B', state: 'partial', note: 'отход 30% и надбавка за форму пока не по раскрою' },
  { name: 'Защита от продажи в минус', state: 'yes', note: 'ниже переменных — только владелец; ниже 30% — согласование' },
  { name: 'Учится на правках менеджеров', state: 'yes', note: 'ответы и правки КП → предложения правил, после «да» владельца' },
  { name: 'Сверка с фактом закупок', state: 'no', note: 'факт пока в Google-таблице закупок, в приложение не подключён' },
]

export const HOW_TO_USE: { who: string; what: string }[] = [
  { who: 'Менеджер', what: 'Карточка сделки → «Документы» → блок «Сметчик» → «Передать сметчику». Можно приложить «Фото с размерами».' },
  { who: 'Владелец', what: 'В Claude, проект «Сметчик б2с и б2б», написать «посчитай очередь» — сметчик берёт сделки из очереди по одной.' },
  { who: 'Менеджер', what: 'Если сметчику что-то неясно, вопросы появятся в том же блоке «Сметчик» — ответить там же.' },
  { who: 'Менеджер', what: 'Готовая смета и черновик КП появляются в сделке. Проверить и отправить клиенту.' },
  { who: 'Владелец', what: 'Научить: сказать правило сметчику в Claude — оно сразу в «Сметы». Поправки менеджеров одобрять на /ai/knowledge → «Чего не знает».' },
]
