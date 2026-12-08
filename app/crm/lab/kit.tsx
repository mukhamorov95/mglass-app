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

export type IP = { s?: number }
export const I = ({ s = 16, children }: IP & { children: React.ReactNode }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
export function IconList({ s }: IP) { return <I s={s}><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></I> }
export function IconBoard({ s }: IP) { return <I s={s}><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="11" rx="1.5" /><rect x="17" y="4" width="4" height="7" rx="1.5" /></I> }
export function IconFilter({ s }: IP) { return <I s={s}><path d="M4 6h16M7 12h10M10 18h4" /></I> }
export function IconSearch({ s }: IP) { return <I s={s}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></I> }
export function IconSun({ s = 22 }: IP) { return <I s={s}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></I> }
export function IconInbox({ s = 22 }: IP) { return <I s={s}><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.5 5h13L22 12v6a2 2 0 01-2 2H4a2 2 0 01-2-2v-6z" /></I> }
export function IconAlert({ s = 14 }: IP) { return <I s={s}><path d="M12 8v5M12 16.5h.01" /><circle cx="12" cy="12" r="9" /></I> }
export function IconCal({ s = 14 }: IP) { return <I s={s}><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></I> }
export function IconFlag({ s = 14 }: IP) { return <I s={s}><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></I> }
export function IconPause({ s = 14 }: IP) { return <I s={s}><circle cx="12" cy="12" r="9" /><path d="M10 9v6M14 9v6" /></I> }
export function IconPhone({ s = 20 }: IP) { return <I s={s}><path d="M5 3h3l2 5-2.5 1.5a11 11 0 006 6L15 13l5 2v3a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z" /></I> }
export function IconOpen({ s = 18 }: IP) { return <I s={s}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" /></I> }
export function IconCopy({ s = 18 }: IP) { return <I s={s}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3" /></I> }
export function IconX({ s = 14 }: IP) { return <I s={s}><path d="M6 6l12 12M18 6L6 18" /></I> }
export function Spark({ s = 15 }: IP) {
  return <svg width={s} height={s} viewBox="0 0 24 24"><defs><linearGradient id="mgsp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--mg-ai1)" /><stop offset=".5" stopColor="var(--mg-ai2)" /><stop offset="1" stopColor="var(--mg-ai3)" /></linearGradient></defs><path fill="url(#mgsp)" d="M12 2l2.2 6.6L21 11l-6.8 2.3L12 20l-2.2-6.7L3 11l6.8-2.4z" /></svg>
}
