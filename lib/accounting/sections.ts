// У1: кабинет бухгалтера одной лентой из 14 вкладок не помещался на экран — половина
// уезжала за край, и «Контрагенты» находились прокруткой. Делим на пять групп по вопросу,
// с которым человек приходит, а не по тому, из какой таблицы данные.
//
// Структура отдельно от разметки, чтобы её можно было проверить тестом: каждый экран
// ровно в одной группе и ни один не потерян — иначе при следующей правке экран исчезнет
// из меню, оставшись в коде, и это заметят не скоро.

export const ACCOUNTING_TABS = [
  'queue', 'audit', 'bank', 'rules', 'unposted', 'entry', 'odds', 'docs',
  'payroll', 'taxes', 'partners', 'requests', 'committee', 'finweek', 'notes',
] as const

export type AccountingTab = (typeof ACCOUNTING_TABS)[number]

export type TabItem = { key: AccountingTab; label: string; hint: string }
export type TabGroup = { key: string; title: string; items: TabItem[] }

export const ACCOUNTING_GROUPS: TabGroup[] = [
  {
    key: 'today', title: 'Сегодня',
    items: [
      { key: 'queue', label: 'Ждут действия', hint: 'Очередь на сегодня: с чего начать' },
      { key: 'audit', label: 'Проверка', hint: 'Что выглядит подозрительно и просит глаз' },
    ],
  },
  {
    key: 'money', title: 'Деньги',
    items: [
      { key: 'bank', label: 'Выписка', hint: 'Строки из банка: разнести по фондам' },
      { key: 'rules', label: 'Правила', hint: 'Кому за что платим: выписка разносится сама' },
      { key: 'unposted', label: 'К проведению', hint: 'Оплаты, которых ещё нет в ОДДС' },
      { key: 'entry', label: 'Ввод операций', hint: 'Наличные и то, чего нет в банке' },
      { key: 'odds', label: 'Движение денег', hint: 'Куда ушли и откуда пришли деньги — по фондам, ИП и ООО' },
    ],
  },
  {
    key: 'docs', title: 'Документы',
    items: [
      { key: 'docs', label: 'Счета и договоры', hint: 'Что выставлено и чем закрыто' },
    ],
  },
  {
    key: 'duties', title: 'Обязательства',
    items: [
      { key: 'payroll', label: 'Зарплата', hint: 'Начислено, выплачено, долг людям' },
      { key: 'taxes', label: 'Налоги', hint: 'Сроки платежей и что уже закрыто' },
      { key: 'partners', label: 'Контрагенты', hint: 'Кому должны мы и кто должен нам' },
    ],
  },
  {
    key: 'decisions', title: 'Решения',
    items: [
      { key: 'requests', label: 'Заявки на оплату', hint: 'Что просят оплатить' },
      { key: 'committee', label: 'Комитет', hint: 'Неделя: что одобрено и сколько свободно в фондах' },
      { key: 'finweek', label: 'Финнеделя', hint: 'Недельный круг: план и факт' },
      { key: 'notes', label: '🎙 Предложения', hint: 'Сказать голосом, что мешает' },
    ],
  },
]

/** Группа, в которой лежит экран. Неизвестный ключ — первая группа, чтобы меню не исчезло. */
export function groupOfTab(tab: string): TabGroup {
  return ACCOUNTING_GROUPS.find(g => g.items.some(i => i.key === tab)) ?? ACCOUNTING_GROUPS[0]
}

export const tabItem = (tab: string): TabItem | null =>
  ACCOUNTING_GROUPS.flatMap(g => g.items).find(i => i.key === tab) ?? null
