import type { SupabaseClient } from '@supabase/supabase-js'
import type { DialogMsg } from '@/lib/ai-tools/avitoGuards'

// Теневой режим Ивана (решение владельца 08.12.2026). Иван выключен для клиентов
// (ai_settings.bot_enabled = false), но на каждое сообщение клиента пишет черновик.
// Черновик лежит в ivan_shadow_drafts рядом с ответом живого менеджера, клиенту
// не уходит ничего. Владелец ставит оценку на /ai/ivan-shadow.
export async function isShadowMode(svc: SupabaseClient): Promise<boolean> {
  try {
    const { data } = await svc.from('ai_settings').select('value').eq('key', 'ivan_shadow').maybeSingle()
    return (data as { value?: string } | null)?.value === 'true'
  } catch {
    return false
  }
}

// В тени менеджер ведёт чат сам, поэтому его реплики («МЕНЕДЖЕР: …») — это наша
// сторона диалога, а не слова клиента.
export function shadowHistory(texts: string[]): DialogMsg[] {
  const out: DialogMsg[] = []
  for (const t of texts) {
    if (t.startsWith('БОТ: ')) out.push({ from: 'manager', text: t.slice(5) })
    else if (t.startsWith('МЕНЕДЖЕР: ')) out.push({ from: 'manager', text: t.slice(10) })
    else out.push({ from: 'client', text: t.replace(/^КЛИЕНТ: /, '') })
  }
  return out
}

export type ShadowVerdict = 'as_is' | 'with_edit' | 'no'
export const SHADOW_VERDICTS: { value: ShadowVerdict; label: string }[] = [
  { value: 'as_is', label: 'Отправил бы как есть' },
  { value: 'with_edit', label: 'С правкой' },
  { value: 'no', label: 'Не отправил бы' },
]

// ── Тень на переписках сделок amoCRM (решение владельца 08.12.2026) ──
// Переписки сделок amoCRM идут через Wazzup (WhatsApp, Telegram, MAX): входящие
// лежат в avito_messages_raw, ответы менеджеров — в wazzup_outgoing_messages.
// Иван читает их и пишет черновик; клиенту ничего не уходит, в amoCRM — тоже.
export const SHADOW_CHAT_TYPES = ['whatsapp', 'telegram', 'max'] as const

export type ChatMsg = { at: string; dir: 'in' | 'out'; text: string }

// Входящие и исходящие одного чата → диалог по времени; подряд идущие реплики клиента
// склеивает уже рантайм Ивана (mergeClientBurst).
export function chatHistory(msgs: ChatMsg[], limit = 30): { from: 'client' | 'manager'; text: string }[] {
  return [...msgs]
    .filter(m => m.text.trim())
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(-limit)
    .map(m => ({ from: m.dir === 'in' ? 'client' as const : 'manager' as const, text: m.text.trim() }))
}

// Ходы клиента: пачка подряд идущих входящих закончена, если за ней ответил менеджер
// или клиент молчит дольше quietMs. Для каждого хода — диалог до него (на нём Иван пишет
// черновик) и первый ответ менеджера после (для сравнения).
export type ClientTurn = {
  at: string
  text: string
  history: { from: 'client' | 'manager'; text: string }[]
  managerReply: string | null
}

export function clientTurns(msgs: ChatMsg[], nowMs: number, quietMs = 5 * 60_000): ClientTurn[] {
  const sorted = [...msgs].filter(m => m.text.trim()).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const out: ClientTurn[] = []
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].dir !== 'in') continue
    const next = sorted[i + 1]
    if (next?.dir === 'in') continue                       // пачка ещё идёт
    if (!next && nowMs - Date.parse(sorted[i].at) < quietMs) continue // клиент ещё пишет
    let start = i
    while (start > 0 && sorted[start - 1].dir === 'in') start--
    out.push({
      at: sorted[i].at,
      text: sorted.slice(start, i + 1).map(m => m.text.trim()).join('\n'),
      history: chatHistory(sorted.slice(0, i + 1)),
      managerReply: next ? next.text.trim() : null,
    })
  }
  return out
}
