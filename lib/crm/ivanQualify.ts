import type { DialogMsg } from '@/lib/ai-tools/avitoGuards'
import { FLAGS, type LeadFlags } from '@/lib/avito/flags'

// Квалификация новых обращений Иваном в тени (решение владельца 09.12.2026).
// Новое обращение — клиент, у которого первое событие во «Входящих» случилось не раньше
// NEW_DAYS назад. Текущим клиентам посреди сделки Иван не отвечает: в тени 08–09.12 он их
// не понимал (не видит сделку) и спрашивал «душевая, зеркало или перегородка?».
export const NEW_DAYS = 7
export const MAX_PER_RUN = 10
export const MAX_MESSAGES = 40

export type QualEvent = { kind: string; direction: string | null; text: string | null; occurred_at: string }

// Переписка для Ивана: входящие — слова клиента, исходящие — наша сторона. Звонки без
// расшифровки текста не несут и в диалог не идут.
export function dialogFromEvents(events: QualEvent[], max = MAX_MESSAGES): DialogMsg[] {
  return [...events]
    .filter(e => e.kind === 'message' && (e.text ?? '').trim() && (e.direction === 'in' || e.direction === 'out'))
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
    .slice(-max)
    .map(e => ({ from: e.direction === 'in' ? 'client' as const : 'manager' as const, text: e.text!.trim().slice(0, 1500) }))
}

// Для CRM используем извлечённую спецификацию и явно записанный адрес объекта.
export function qualificationFlags(
  flags: LeadFlags,
  extracted: { product?: string | null; sizes?: string | null },
  clientText: string,
): LeadFlags {
  const resolved = { ...flags }
  if (/душев|стекл|зеркал|перегород|огражден|скинал|лофт/i.test(extracted.product ?? '')) resolved.product = true
  if (/\d+(?:[.,]\d+)?\s*(?:мм|см|м)?\s*[×хx*]\s*\d/i.test(extracted.sizes ?? '')) resolved.sizes = true
  // Консервативный запасной вариант: улица с названием и явно указанным номером дома.
  if (/(?:^|[\s,])(?:ул\.|улица)\s+[а-яё][а-яё -]{0,60},?\s+(?:д\.|дом)\s*\d/iu.test(clientText)) resolved.address_known = true
  return resolved
}

// Чего не хватает до портрета — словами из единого справочника флагов.
export function missingCore(flags: LeadFlags): string[] {
  return FLAGS.filter(f => f.isCore && !(f.key === 'finish_known' ? flags.finish_known || flags.object_ready : flags[f.key]))
    .map(f => f.label)
}

// Нужен ли новый разбор: клиент написал после прошлого разбора.
export function needsRun(lastClientAt: string, basedOnAt: string | null): boolean {
  return !basedOnAt || Date.parse(lastClientAt) > Date.parse(basedOnAt)
}
