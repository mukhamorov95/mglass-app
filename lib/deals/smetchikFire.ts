import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'

// Сметчик на подписке Claude владельца (решение 09.12.2026: без кредитов API, только подписка).
// Приложение не зовёт модель само: оно запускает запланированную задачу «Сметчик» в Claude по её
// API-адресу (Claude Code → scheduled task → API trigger). Задача сама берёт заявку (smeta_take)
// и считает через коннектор M-Glass: deal_brief → deal_images → smeta_ask | smeta_estimate.
// Если адрес не задан или запуск не удался — заявку подберёт та же задача по расписанию (раз в час).
//
// Настройки (Vercel, задаёт владелец): SMETCHIK_FIRE_URL — Fire URL задачи,
// SMETCHIK_FIRE_TOKEN — её токен. Токен даёт только запуск этой задачи.

const BETA = 'experimental-cc-routine-2026-04-01'

export type FireResult = { fired: boolean; reason?: string; sessionUrl?: string | null }

/** Только адреса Claude: не отправлять токен куда-то ещё из-за опечатки в настройке. */
export function fireUrlOk(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname === 'api.anthropic.com' && /^\/v1\/claude_code\/routines\/trig_[A-Za-z0-9]+\/fire$/.test(u.pathname)
  } catch { return false }
}

export async function fireSmetchik(svc: SupabaseClient, estimateId: number, dealId: number): Promise<FireResult> {
  const url = process.env.SMETCHIK_FIRE_URL?.trim()
  const token = process.env.SMETCHIK_FIRE_TOKEN?.trim()
  const now = new Date().toISOString()
  // Новый запуск снимает прежний захват: после ответов менеджера сметчик берёт заявку заново.
  await svc.from('deal_estimates').update({ agent_fired_at: now, agent_run_at: null, agent_error: null }).eq('id', estimateId)
  if (!url || !token) return { fired: false, reason: 'not_configured' }
  if (!fireUrlOk(url)) {
    await svc.from('deal_estimates').update({ agent_error: 'Адрес запуска сметчика в настройках не похож на адрес Claude — посчитаю по расписанию' }).eq('id', estimateId)
    return { fired: false, reason: 'bad_url' }
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`, 'anthropic-beta': BETA, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json',
      },
      // В тексте — только номер сделки: всё остальное сметчик читает через коннектор.
      body: JSON.stringify({ text: `deal_id=${dealId}` }),
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) {
      const msg = res.status === 429 ? 'лимит запусков в час' : res.status === 401 ? 'токен не подошёл' : `ответ ${res.status}`
      await svc.from('deal_estimates').update({ agent_error: `Сметчик не запустился (${msg}) — посчитаю по расписанию` }).eq('id', estimateId)
      return { fired: false, reason: msg }
    }
    const body = await res.json().catch(() => ({})) as { claude_code_session_url?: string }
    const sessionUrl = body.claude_code_session_url ?? null
    if (sessionUrl) await svc.from('deal_estimates').update({ agent_session_url: sessionUrl }).eq('id', estimateId)
    return { fired: true, sessionUrl }
  } catch (e) {
    await svc.from('deal_estimates').update({ agent_error: 'Сметчик не запустился (нет связи) — посчитаю по расписанию' }).eq('id', estimateId)
    return { fired: false, reason: (e as Error).message }
  }
}
