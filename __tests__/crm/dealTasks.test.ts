import { describe, expect, it } from 'vitest'
import { dueState, fmtDue, nextTask, parseMoscowDateTimeInput, parseTask, quickDue, toMoscowDateTimeInput } from '@/lib/crm/dealTasks'

const NOW = Date.parse('2026-12-07T09:00:00+03:00')

describe('parseTask', () => {
  it('берёт подпись вида дела, если заголовок пуст', () => {
    const r = parseTask({ kind: 'measure', due_at: '2026-12-08T10:00:00+03:00' }, NOW)
    expect(r).toEqual({ ok: true, task: { title: 'Замер', kind: 'measure', due_at: '2026-12-08T07:00:00.000Z', assignee: null } })
  })
  it('неизвестный вид — звонок', () => {
    const r = parseTask({ kind: 'hack', title: 'x', due_at: '2026-12-08T10:00:00Z' }, NOW)
    expect(r.ok && r.task.kind).toBe('call')
  })
  it('без даты, далеко в прошлом и дальше года — ошибка', () => {
    expect(parseTask({}, NOW).ok).toBe(false)
    expect(parseTask({ due_at: '2026-11-20T10:00:00Z' }, NOW).ok).toBe(false)
    expect(parseTask({ due_at: '2028-01-10T10:00:00Z' }, NOW).ok).toBe(false)
  })
})

describe('nextTask и dueState', () => {
  const t = (due_at: string, done_at: string | null = null) => ({ due_at, done_at })
  it('ближайшая невыполненная', () => {
    const tasks = [t('2026-12-09T07:00:00Z'), t('2026-12-06T07:00:00Z', '2026-12-06T08:00:00Z'), t('2026-12-08T07:00:00Z')]
    expect(nextTask(tasks)?.due_at).toBe('2026-12-08T07:00:00Z')
    expect(nextTask([t('2026-12-06T07:00:00Z', 'x')])).toBeNull()
  })
  it('состояние по московскому дню', () => {
    expect(dueState(null, NOW)).toBe('none')
    expect(dueState('2026-12-07T05:00:00Z', NOW)).toBe('late')
    expect(dueState('2026-12-07T20:30:00Z', NOW)).toBe('today')
    expect(dueState('2026-12-07T21:30:00Z', NOW)).toBe('future')
  })
})

describe('quickDue', () => {
  it('утром есть «Сегодня 17:00», вечером нет', () => {
    const morning = quickDue(NOW).map(q => q.label)
    expect(morning).toEqual(['Через час', 'Сегодня 17:00', 'Завтра 10:00', 'Через 3 дня', 'Через неделю'])
    const evening = quickDue(Date.parse('2026-12-07T16:45:00+03:00')).map(q => q.label)
    expect(evening).not.toContain('Сегодня 17:00')
  })
  it('завтра 10:00 по Москве', () => {
    expect(quickDue(NOW).find(q => q.label === 'Завтра 10:00')?.at).toBe('2026-12-08T07:00:00.000Z')
  })
})

describe('fmtDue', () => {
  it('сегодня / завтра / дата', () => {
    expect(fmtDue('2026-12-07T12:00:00Z', NOW)).toBe('сегодня 15:00')
    expect(fmtDue('2026-12-08T07:00:00Z', NOW)).toBe('завтра 10:00')
    expect(fmtDue('2026-12-12T07:00:00Z', NOW)).toMatch(/^12\.12 10:00$/)
  })
})

describe('точный перенос в московском времени', () => {
  it('показывает местную дату при пересечении полуночи и пишет время в UTC', () => {
    const input = toMoscowDateTimeInput('2026-12-07T22:25:00.000Z')
    expect(input).toBe('2026-12-08T01:25')
    expect(parseMoscowDateTimeInput(input, NOW)).toEqual({ ok: true, at: '2026-12-07T22:25:00.000Z' })
  })

  it('не принимает пустую, невозможную или выходящую за допустимый диапазон дату', () => {
    for (const input of ['', '2026-12-08', '2026-02-30T12:30', '2026-12-08T24:00', '2028-01-10T10:00']) {
      expect(parseMoscowDateTimeInput(input, NOW).ok, input).toBe(false)
    }
  })
})
