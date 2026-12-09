// Контент-конвейер: статусы черновиков и подписи для экрана /marketing/content.
// Цепочка и правила — docs/marketing/CONTENT_PIPELINE.md.

export type DraftStatus = 'draft' | 'edited' | 'legal_ok' | 'legal_block' | 'owner_ok' | 'rejected' | 'published'

export const DRAFT_STATUS: Record<DraftStatus, { label: string; who: string }> = {
  draft:       { label: 'Черновик автора',      who: 'ждёт редактора' },
  edited:      { label: 'Отредактировано',      who: 'ждёт юриста' },
  legal_ok:    { label: 'Юрист: можно',         who: 'ждёт вашего решения' },
  legal_block: { label: 'Юрист: нельзя',        who: 'автор переписывает' },
  owner_ok:    { label: 'Вы одобрили',          who: 'публикатор выложит по вашему слову' },
  rejected:    { label: 'Отклонено',            who: '—' },
  published:   { label: 'Опубликовано',         who: '—' },
}

export const SITE_LABEL: Record<string, string> = {
  zerkala: 'Зеркала (mglass-zerkala.ru)',
  pro: 'Душевые (mglass.pro)',
  peregorodki: 'Перегородки',
}

/** Решение владельца возможно только после «можно» юриста — юрист проверяет до публикации. */
export function ownerCanDecide(status: DraftStatus): boolean {
  return status === 'legal_ok'
}

export function wordCount(md: string): number {
  return md.replace(/[#*_>`[\]()\-—–]/g, ' ').split(/\s+/).filter(Boolean).length
}
