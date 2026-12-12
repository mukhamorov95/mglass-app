import { describe, expect, it } from 'vitest'
import { MAX_NATIVE_INTAKE_ROWS, nativeIntakeBounds, nativeIntakeRoutes, summarizeNativeIntake } from '@/lib/marketing/nativeIntake'

describe('Заявки M-Glass App на маркетинговой воронке', () => {
  it('считает записи и дедуплицирует сделки между формой и виджетом, не включает другой домен или неизвестный канал', () => {
    expect(summarizeNativeIntake('pro', [
      { source: 'site-pro', deal_id: '31', deal: { system_of_record: 'app' } },
      { source: 'widget-pro', deal_id: 31, deal: { system_of_record: 'app' } },
      { source: 'widget-pro', deal_id: null, deal: null },
      { source: 'site-pro', deal_id: 32, deal: { system_of_record: 'amo' } },
      { source: 'site-pro', deal_id: 33, deal: null },
      { source: 'widget-zerkala', deal_id: 45, deal: { system_of_record: 'app' } },
      { source: 'envybox', deal_id: 60, deal: { system_of_record: 'app' } },
    ])).toEqual({
      kind: 'ready',
      counts: {
        total: { requests: 5, nativeDeals: 1, unlinked: 1, otherLinks: 2 },
        routes: [
          { code: 'site-pro', label: 'Формы и квиз', requests: 3, nativeDeals: 1, unlinked: 0, otherLinks: 2 },
          { code: 'widget-pro', label: 'Обратный звонок', requests: 2, nativeDeals: 1, unlinked: 1, otherLinks: 0 },
        ],
      },
    })
  })

  it('пустая успешная выборка даёт ноль, неизвестный сайт и переполненная выборка — нет', () => {
    const row = { source: 'site-pro', deal_id: null, deal: null }
    expect(summarizeNativeIntake('pro', [])).toMatchObject({ kind: 'ready', counts: { total: { requests: 0, nativeDeals: 0, unlinked: 0 } } })
    expect(summarizeNativeIntake('pro', Array(MAX_NATIVE_INTAKE_ROWS + 1).fill(row))).toEqual({ kind: 'limit' })
    expect(nativeIntakeRoutes('constructor')).toEqual([])
    expect(summarizeNativeIntake('other', [])).toEqual({ kind: 'not-mapped' })
  })

  it('берёт полные московские дни и исключает полночь после последнего дня', () => {
    expect(nativeIntakeBounds('2026-12-01', '2026-12-31')).toEqual({
      start: '2026-12-01T00:00:00+03:00', end: '2027-01-01T00:00:00+03:00',
    })
  })
})
