import { describe, expect, it } from 'vitest'
import { clientTookLabel, daysUntaken, summarize, EMPTY_SUMMARY, type UpdDownload } from '@/lib/b2b/updDownloads'

// У4 docs/b2b/UPD_FLOW_ROUTE.md: журнал взятия УПД. Главное требование — «клиент не брал» и
// «мы не знаем» не должны выглядеть одинаково: первое повод напомнить, второе — починить журнал.

const d = (side: 'client' | 'us', at: string, kind: UpdDownload['kind'] = 'pdf'): UpdDownload =>
  ({ side, kind, user_name: side === 'client' ? 'buyer@example.com' : 'we@mglass.ru', at })

describe('сводка взятий', () => {
  it('последнее взятие каждой стороны — отдельно', () => {
    const s = summarize([d('client', '2026-12-01T10:00:00Z'), d('us', '2026-12-02T10:00:00Z'), d('client', '2026-12-03T10:00:00Z')])
    expect(s.client?.at).toBe('2026-12-03T10:00:00Z')
    expect(s.us?.at).toBe('2026-12-02T10:00:00Z')
    expect(s.clientCount).toBe(2)
    expect(s.usCount).toBe(1)
  })

  it('порядок строк не важен — сводка сама сортирует по времени', () => {
    const asc = summarize([d('client', '2026-12-01T10:00:00Z'), d('client', '2026-12-05T10:00:00Z')])
    expect(asc.client?.at).toBe('2026-12-05T10:00:00Z')
  })

  it('наши открытия не засчитываются клиенту', () => {
    const s = summarize([d('us', '2026-12-03T10:00:00Z', 'open')])
    expect(s.client).toBeNull()
    expect(s.clientCount).toBe(0)
  })
})

describe('подпись на экране', () => {
  it('«неизвестно» (журнала нет) и «клиент не брал» — разные ответы', () => {
    expect(clientTookLabel(null)).toBe('неизвестно')
    expect(clientTookLabel(EMPTY_SUMMARY)).toBe('клиент не брал')
  })

  it('одно взятие — дата, несколько — число раз', () => {
    expect(clientTookLabel(summarize([d('client', '2026-12-03T10:00:00Z')]))).toBe('клиент взял 03.12')
    expect(clientTookLabel(summarize([d('client', '2026-12-01T10:00:00Z'), d('client', '2026-12-03T10:00:00Z')])))
      .toBe('клиент брал 2 раза, последний 03.12')
  })
})

describe('сколько дней лежит невзятым', () => {
  const now = new Date('2026-12-10T12:00:00Z')

  it('считается от выдачи, пока клиент не взял', () => {
    expect(daysUntaken(EMPTY_SUMMARY, '2026-12-03T12:00:00Z', now)).toBe(7)
  })

  it('взял — числа нет; журнала нет — числа нет; даты выдачи нет — числа нет', () => {
    expect(daysUntaken(summarize([d('client', '2026-12-04T10:00:00Z')]), '2026-12-03T12:00:00Z', now)).toBeNull()
    expect(daysUntaken(null, '2026-12-03T12:00:00Z', now)).toBeNull()
    expect(daysUntaken(EMPTY_SUMMARY, null, now)).toBeNull()
  })

  it('выдан сегодня — ноль дней, а не отрицательное число', () => {
    expect(daysUntaken(EMPTY_SUMMARY, '2026-12-10T09:00:00Z', now)).toBe(0)
    expect(daysUntaken(EMPTY_SUMMARY, '2026-12-11T09:00:00Z', now)).toBeNull()
  })
})
