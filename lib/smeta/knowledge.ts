// База знаний сметчика B2B/B2C — раздел «Сметы» в общей базе /ai/knowledge
// (таблица ai_knowledge, category = 'smeta'). Одна база на всю программу:
//  • сметчик в Claude получает правила в deal_brief и инструментом smeta_rules;
//  • ассистент менеджера, разбор звонков и база продаж для Claude — через for_assistant;
//  • сканер дизайн-проектов — блоком в промпте.
// Боту Авито (Ивану) раздел не виден никогда: for_bot = false принудительно — здесь
// себестоимость и внутренняя кухня цены.
//
// Цена клиенту по-прежнему считается кодом (lib/smeta, priceDealLines). Правила —
// это знание сметчика: что спросить, какие строки себестоимости не забыть, как
// читать чертёж. Модель по ним не называет цену.
//
// Автообучение (решение владельца 09.12.2026):
//  • то, что владелец говорит сметчику во вкладке Claude (smeta_learn), действует сразу;
//  • выводы из поправок менеджеров — ответы на вопросы сметчика и правки черновика КП —
//    попадают в «Чего не знает» на /ai/knowledge и становятся правилом после «да» владельца.

import type { SupabaseClient } from '@supabase/supabase-js'
import { anonymize } from '@/lib/knowledge/anonymize'
import { normalizeGapQuestion } from '@/lib/knowledge/aiKnowledge'

export const SMETA_CATEGORY = 'smeta'
export const SMETA_AGENT_KEY = 'smetchik'
export const SMETA_TAB_SOURCE = 'вкладка сметчика (Claude)'
/** Источники предложений в ai_knowledge_gaps. */
export const GAP_SOURCE_ANSWER = 'smeta-answer'
export const GAP_SOURCE_KP = 'smeta-kp'
export const GAP_SOURCE_PROPOSAL = 'smeta'

export type SmetaRule = { id?: number; title: string; content: string; source?: string | null; updated_at?: string }

const RULES_LIMIT = 24000

export function formatSmetaRules(rows: SmetaRule[]): string {
  const out: string[] = []
  let size = 0
  for (const r of rows) {
    const line = `- ${r.title}: ${r.content.trim()}`
    if (size + line.length > RULES_LIMIT) break
    out.push(line)
    size += line.length
  }
  return out.join('\n')
}

let memo: { at: number; rows: SmetaRule[] } | null = null
const MEMO_MS = 60_000

/** Действующие правила сметчика. Fail-open: база недоступна → пустой список, а не ошибка сметы. */
export async function loadSmetaRules(svc: SupabaseClient, opts: { fresh?: boolean } = {}): Promise<SmetaRule[]> {
  if (!opts.fresh && memo && Date.now() - memo.at < MEMO_MS) return memo.rows
  try {
    const { data, error } = await svc.from('ai_knowledge').select('id,title,content,source,updated_at')
      .eq('active', true).eq('category', SMETA_CATEGORY).order('sort_order').order('id')
    if (error) return memo?.rows ?? []
    memo = { at: Date.now(), rows: (data ?? []) as SmetaRule[] }
    return memo.rows
  } catch {
    return memo?.rows ?? []
  }
}

/** Блок для системного промпта агентов, которые считают или разбирают изделия. */
export function smetaRulesBlock(rules: string, purpose: string): string {
  if (!rules) return ''
  return `\n\nПРАВИЛА СМЕТЧИКА M-GLASS (раздел «Сметы» базы /ai/knowledge; ${purpose}).
Это накопленный опыт смет: что уточнить, что не забыть, как читать чертёж.
Цену по ним не называй — цену считает калькулятор приложения. Себестоимость клиенту не пересказывай.

${rules}`
}

// ── Запись правил ────────────────────────────────────────────────────────────

// Правило пишет владелец — текст не обезличиваем (размеры и суммы похожи на телефоны).
export function cleanRule(title: unknown, content: unknown): { title: string; content: string } | null {
  const t = String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  const c = String(content ?? '').trim().slice(0, 4000)
  if (t.length < 3 || c.length < 10) return null
  return { title: t, content: c }
}

/**
 * Правило от владельца из вкладки сметчика — действует сразу. Тот же заголовок —
 * правка существующего правила (а не дубль).
 */
export async function saveSmetaRule(svc: SupabaseClient, rule: { title: string; content: string }, by: string | null) {
  const now = new Date().toISOString()
  const { data: same } = await svc.from('ai_knowledge').select('id').eq('category', SMETA_CATEGORY).eq('title', rule.title).limit(1).maybeSingle()
  const row = {
    content: rule.content, active: true, for_bot: false, for_assistant: true,
    source: SMETA_TAB_SOURCE, updated_at: now, updated_by: by ?? SMETA_TAB_SOURCE,
  }
  const q = same
    ? svc.from('ai_knowledge').update(row).eq('id', (same as { id: number }).id)
    : svc.from('ai_knowledge').insert({ category: SMETA_CATEGORY, title: rule.title, sort_order: 100, ...row })
  const { data, error } = await q.select('id').single()
  if (error) throw new Error(error.message)
  memo = null
  return { id: (data as { id: number }).id, updated: !!same }
}

/** Предложение правила — ждёт «да» владельца во вкладке «Чего не знает» на /ai/knowledge. */
export async function proposeSmetaRule(svc: SupabaseClient, text: string, source: string, opts: { replacePrefix?: string } = {}) {
  const question = normalizeGapQuestion(anonymize(text))
  if (question.length < 10) return false
  try {
    // Одна поправка — одно предложение: свежая версия заменяет прежнюю (правки КП идут пачкой сохранений).
    if (opts.replacePrefix) {
      await svc.from('ai_knowledge_gaps').delete().eq('status', 'open').eq('source', source).like('question', `${opts.replacePrefix}%`)
    }
    const { data: dup } = await svc.from('ai_knowledge_gaps').select('id').eq('status', 'open').eq('question', question).limit(1)
    if (dup && dup.length) return false
    const { error } = await svc.from('ai_knowledge_gaps').insert({ question, source })
    return !error
  } catch {
    return false // обучение не должно ломать работу менеджера
  }
}

// ── Автообучение: чистые функции ─────────────────────────────────────────────

/** Вопрос сметчика + ответ менеджера → предложение правила. */
export function answerLesson(q: string, answer: string, product: string | null): string {
  const where = product ? ` (${product})` : ''
  return `Сметчик спросил${where}: «${q.trim()}» — менеджер ответил: «${answer.trim()}». Если это верно всегда — сделать правилом раздела «Сметы», чтобы сметчик не спрашивал.`
}

type KpItem = { name?: unknown; title?: unknown; price?: unknown; qty?: unknown; quantity?: unknown; sum?: unknown; total?: unknown }

const itemName = (i: KpItem) => String(i.name ?? i.title ?? '').replace(/\s+/g, ' ').trim()
function itemSum(i: KpItem): number {
  const s = Number(i.sum ?? i.total)
  if (Number.isFinite(s) && s > 0) return s
  const p = Number(i.price), q = Number(i.qty ?? i.quantity ?? 1)
  return Number.isFinite(p) ? p * (Number.isFinite(q) && q > 0 ? q : 1) : 0
}
const rub = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`

/**
 * Что менеджер поменял в черновике КП сметчика: позиции убраны/добавлены, сумма
 * позиции изменилась больше чем на 3%. Пусто — поправки нет.
 */
export function kpCorrections(smeta: KpItem[], edited: KpItem[]): string[] {
  const norm = (s: string) => s.toLowerCase()
  const before = new Map(smeta.map(i => [norm(itemName(i)), i]))
  const after = new Map(edited.map(i => [norm(itemName(i)), i]))
  const out: string[] = []
  for (const [k, i] of before) {
    if (!k) continue
    const e = after.get(k)
    if (!e) { out.push(`убрал «${itemName(i)}»`); continue }
    const a = itemSum(i), b = itemSum(e)
    if (a > 0 && Math.abs(b - a) / a > 0.03) out.push(`«${itemName(i)}»: ${rub(a)} → ${rub(b)}`)
  }
  for (const [k, e] of after) if (k && !before.has(k)) out.push(`добавил «${itemName(e)}» ${rub(itemSum(e))}`)
  return out
}

export function kpLessonPrefix(kpNumber: string | number): string {
  return `Поправка черновика КП №${kpNumber}`
}

export function kpLesson(kpNumber: string | number, product: string | null, changes: string[]): string {
  const where = product ? ` (${product})` : ''
  return `${kpLessonPrefix(kpNumber)}${where}: менеджер ${changes.slice(0, 4).join('; ')}. Почему — и что сметчику учитывать в следующий раз? Ответ станет правилом раздела «Сметы».`
}
