import type { BoardCard } from '@/lib/crm/pipelineBoard'
import { EASE } from '@/lib/design/tokens'

// Общие правила и значки лаборатории: телефон и компьютер берут их отсюда.

export type Card = BoardCard & { stageName: string; zone: 1 | 2 | 3 | null; closed: boolean }

export const ZONES: { id: 0 | 1 | 2 | 3 | -1; label: string }[] = [
  { id: 0, label: 'Все' }, { id: 1, label: 'Квалификация' }, { id: 2, label: 'Продажа' }, { id: 3, label: 'Производство' }, { id: -1, label: 'Вне зон' },
]

export const MSK = 'Europe/Moscow'
export const rub = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
export const dayKey = (ms: number) => new Date(ms + 3 * 3600_000).toISOString().slice(0, 10)
export const hm = (ms: number) => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: MSK })

export function fmtDue(iso: string | null, now: number): string | null {
  if (!iso) return null
  const t = Date.parse(iso)
  const d = Math.round((Date.parse(dayKey(t)) - Date.parse(dayKey(now))) / 86_400_000)
  if (d === 0) return `сегодня, ${hm(t)}`
  if (d === 1) return `завтра, ${hm(t)}`
  if (d === -1) return 'вчера'
  if (d < -1) return `${-d} дн. назад`
  return new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: MSK })
}

export type Tone = 'red' | 'orange' | 'plain' | 'blue'
export function nextAction(c: Card, now: number): { text: string; due: string | null; tone: Tone } {
  const due = fmtDue(c.taskAt, now)
  if (c.closed) return { text: c.lossReason ? `Закрыта: ${c.lossReason}` : 'Сделка закрыта', due: null, tone: 'plain' }
  if (c.taskState === 'late') return { text: c.nextTitle ?? 'Задача просрочена', due, tone: 'red' }
  if (c.taskState === 'today') return { text: c.nextTitle ?? 'Задача на сегодня', due, tone: 'blue' }
  if (c.taskState === 'future') return { text: c.nextTitle ?? 'Задача запланирована', due, tone: 'plain' }
  return { text: 'Нет следующего шага', due: null, tone: 'orange' }
}

export const initials = (n: string | null) => (n ?? '—').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || '—'
export const daysSince = (iso: string, now: number) => Math.floor((now - Date.parse(iso)) / 86_400_000)
export const TONE: Record<Tone, string> = { red: 'var(--mg-red)', orange: 'var(--mg-orange)', blue: 'var(--mg-blue)', plain: 'var(--mg-label2)' }

export const rank = (c: Card) => (c.taskState === 'late' ? 0 : c.taskState === 'today' ? 1 : c.taskState === 'none' ? 2 : 3)

export function Avatar({ name }: { name: string | null }) {
  return <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--mg-fill)] text-[9px] font-semibold text-[var(--mg-label2)]">{initials(name)}</span>
}
export function Switch({ on }: { on: boolean }) {
  return <span className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors ${on ? 'bg-[var(--mg-green)]' : 'bg-[var(--mg-fill)]'}`}><span className="absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,.15)]" style={{ left: on ? 22 : 2, transition: `left .25s ${EASE}` }} /></span>
}
export const Check = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="var(--mg-blue)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5l3.2 3L13 4.5" /></svg>
export const Chevron = () => <svg width="8" height="13" viewBox="0 0 8 13" fill="none" stroke="var(--mg-label3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1.5 1.5l5 5-5 5" /></svg>

export * from '@/components/mg/icons'
