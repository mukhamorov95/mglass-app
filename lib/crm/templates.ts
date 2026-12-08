// Шаблоны ответов (CRM 20.9): подстановка {имя} и {менеджер}. Нет имени — обращение убирается
// вместе с запятой: «Здравствуйте, {имя}!» → «Здравствуйте!».
export type ReplyTemplate = { id: number; text: string; shared: boolean; mine: boolean }

const firstName = (n: string | null | undefined) => {
  const w = (n ?? '').trim().split(/\s+/)[0] ?? ''
  return /^[A-Za-zА-Яа-яЁё-]{2,}$/.test(w) && !/^без$/i.test(w) ? w : ''
}

export function fillTemplate(text: string, vars: { client?: string | null; manager?: string | null }): string {
  const client = firstName(vars.client)
  const manager = firstName(vars.manager)
  return text
    .replace(/,?\s*\{имя\}/g, client ? `, ${client}` : '')
    .replace(/\{менеджер\}/g, manager)
    .replace(/\s+([!?.,])/g, '$1')
    .replace(/^,\s*/, '')
    .trim()
}
