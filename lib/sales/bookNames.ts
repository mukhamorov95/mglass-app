// Как сотрудник записан в книгах владельца («Продажи Мгласс», «Аналитика дохода»).
// В users.name стоят «Семен», «Дмитрий», «Администратор», а в книгах — «Семён»,
// «Дима», «Влад». Фильтр «только свои» по точному имени отдавал Семёну и
// Дмитрию пустые экраны, хотя строки с их именем в базе есть.
// Для RLS то же соответствие лежит в users.book_name (миграция
// 20261006_manager_stats_own_rows.sql): новый псевдоним — правка в обоих местах.

const ALIASES: Record<string, string[]> = {
  'семен': ['Семён', 'Семен'],
  'дмитрий': ['Дима', 'Дмитрий'],
  'дима': ['Дима', 'Дмитрий'],
  'администратор': ['Влад'],
  'владислав': ['Влад'],
  'влад': ['Влад'],
  'саша': ['Александра'],
  'александра': ['Александра'],
}

const key = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')

export function bookNames(userName: string): string[] {
  const name = userName.trim()
  if (!name) return []
  return [...new Set([name, ...(ALIASES[key(name)] ?? [])])]
}

// Одно имя для записи новой строки в реестр продаж — как в книге («Администратор» → «Влад»).
export function bookName(userName: string): string {
  const name = userName.trim()
  return ALIASES[key(name)]?.[0] ?? name
}
