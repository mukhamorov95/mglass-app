// Скорость первого ответа (Э1, шаг E) — цифры руководителя над «Входящими».
// Эпизод: клиент написал или позвонил, а до этого ему уже ответили (или это первое обращение).
// Ответ — первое сообщение менеджера, исходящий звонок или принятый входящий; бот не считается.
// Время — в рабочих минутах (9–18 МСК, будни), как у таймера.

import { workMinutesBetween, SOFT_LIMIT_MIN } from '@/lib/crm/responseTimer'

export type Episode = { started_at: string; start_kind: string; replied_at: string | null; replied_by: string | null }

export type ResponseStats = {
  episodes: number
  replied: number
  within: number
  medianMin: number | null
  missedCalls: number
  missedNoCallback: number
  byManager: { name: string; replied: number; within: number; medianMin: number }[]
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)
}

export function responseStats(eps: Episode[]): ResponseStats {
  const replied = eps.filter(e => e.replied_at)
  const minutes = replied.map(e => workMinutesBetween(new Date(e.started_at), new Date(e.replied_at!)))
  const by = new Map<string, number[]>()
  replied.forEach((e, i) => {
    const name = e.replied_by ?? 'без имени'
    by.set(name, [...(by.get(name) ?? []), minutes[i]])
  })
  const calls = eps.filter(e => e.start_kind === 'call')
  return {
    episodes: eps.length,
    replied: replied.length,
    within: minutes.filter(m => m < SOFT_LIMIT_MIN).length,
    medianMin: median(minutes),
    missedCalls: calls.length,
    missedNoCallback: calls.filter(e => !e.replied_at).length,
    byManager: [...by.entries()]
      .map(([name, ms]) => ({ name, replied: ms.length, within: ms.filter(m => m < SOFT_LIMIT_MIN).length, medianMin: median(ms)! }))
      .sort((a, b) => b.replied - a.replied),
  }
}
