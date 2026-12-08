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

// Разбивка для РОПа (08.12): по менеджеру, отвечающему за клиента. Клиент без ответственного —
// тому, кто ответил; нет ни того, ни другого — «без ответственного». Замер 08.12 за 7 дней: у 266
// из 463 обращений клиент не закреплён (мессенджеры без сверки с amo), отвечали им менеджеры.
export type OwnedEpisode = Episode & { owner: string | null }
export type ManagerRow = {
  name: string; episodes: number; replied: number; within: number; medianMin: number | null
  noReply: number; missedCalls: number; missedNoCallback: number; byReplier: number
}
export const NO_OWNER = 'без ответственного'

export function statsByManager(eps: OwnedEpisode[]): ManagerRow[] {
  const by = new Map<string, { eps: OwnedEpisode[]; byReplier: number }>()
  for (const e of eps) {
    const viaReplier = !e.owner && !!e.replied_by && e.replied_by !== 'звонок'
    const name = e.owner ?? (viaReplier ? e.replied_by! : NO_OWNER)
    const g = by.get(name) ?? { eps: [], byReplier: 0 }
    g.eps.push(e)
    if (viaReplier) g.byReplier++
    by.set(name, g)
  }
  return [...by.entries()].map(([name, g]) => {
    const replied = g.eps.filter(e => e.replied_at)
    const mins = replied.map(e => workMinutesBetween(new Date(e.started_at), new Date(e.replied_at!)))
    const calls = g.eps.filter(e => e.start_kind === 'call')
    return {
      name, episodes: g.eps.length, replied: replied.length, within: mins.filter(m => m < SOFT_LIMIT_MIN).length,
      medianMin: median(mins), noReply: g.eps.length - replied.length,
      missedCalls: calls.length, missedNoCallback: calls.filter(e => !e.replied_at).length, byReplier: g.byReplier,
    }
  }).sort((a, b) => (a.name === NO_OWNER ? 1 : 0) - (b.name === NO_OWNER ? 1 : 0) || b.episodes - a.episodes)
}
