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
