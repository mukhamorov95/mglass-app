import { stageZone, type Zone } from '@/lib/salesZones'

// «Зависла» — открытая сделка без изменений STUCK_DAYS дней (updatedAt amo / приложения;
// входа в этап у карточки нет). Порог — по живому распределению 08.12.2026 04:10 МСК,
// 365 открытых сделок: медиана 10,4 дн, p25 2,9, p75 25,8; ≥7 дн — 209 (57 %, шум),
// ≥14 дн — 123 (34 %): зона 1 — 58 из 176, зона 2 — 1 из 31, зона 3 — 7 из 62, без зоны — 57 из 96.
export const STUCK_DAYS = 14
export const NO_RESP = 'без ответственного'

// Одно правило «зависла» для панели РОПа и пресета воронки.
export function isStuck(updatedAt: string, now: number, days = STUCK_DAYS): boolean {
  return Date.parse(updatedAt) < now - days * 86_400_000
}

type Card = { updatedAt: string; responsible: string | null; taskState?: string }
type Column = { name: string; kind: 'open' | 'won' | 'lost'; cards: Card[] }

export type StuckRow = { stuck: number; open: number }
export type StuckSummary = {
  zones: { zone: Zone | null; stuck: number; open: number }[]
  // noTask — открытые без задачи (как пресет «Без задач» в фильтре воронки).
  people: ({ name: string; noTask: number } & StuckRow)[]
  total: StuckRow
}

export function stuckByZone(columns: Column[], now: number, days = STUCK_DAYS): StuckSummary {
  const zones = new Map<Zone | null, StuckRow>()
  const people = new Map<string, StuckRow & { noTask: number }>()
  const total: StuckRow = { stuck: 0, open: 0 }
  for (const col of columns) {
    if (col.kind !== 'open') continue
    const z = stageZone(col.name)
    for (const c of col.cards) {
      const stuck = isStuck(c.updatedAt, now, days) ? 1 : 0
      const zr = zones.get(z) ?? { stuck: 0, open: 0 }
      zr.open++; zr.stuck += stuck; zones.set(z, zr)
      const who = c.responsible ?? NO_RESP
      const pr = people.get(who) ?? { stuck: 0, open: 0, noTask: 0 }
      pr.open++; pr.stuck += stuck; if (c.taskState === 'none') pr.noTask++; people.set(who, pr)
      total.open++; total.stuck += stuck
    }
  }
  const order = (z: Zone | null) => z ?? 9
  return {
    zones: [...zones].map(([zone, r]) => ({ zone, ...r })).sort((a, b) => order(a.zone) - order(b.zone)),
    people: [...people].map(([name, r]) => ({ name, ...r })).sort((a, b) => b.stuck - a.stuck || b.open - a.open),
    total,
  }
}
