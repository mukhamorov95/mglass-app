import { describe, expect, it } from 'vitest'
import { buildTranscript, cleanSummary, stripMoney, MAX_EVENTS, type FeedEvent } from '@/lib/crm/clientSummary'

const ev = (o: Partial<FeedEvent>): FeedEvent => ({
  kind: 'message', channel: 'whatsapp', direction: 'in', author_kind: 'client', author_name: null,
  text: 'Здравствуйте', occurred_at: '2026-12-07T09:00:00Z', meta: null, ...o,
})

describe('сводка по клиенту', () => {
  it('лента: старые сверху, кто говорит и что со звонком', () => {
    const { text, used } = buildTranscript([
      ev({ kind: 'call', channel: 'phone', direction: 'in', text: null, occurred_at: '2026-12-07T10:00:00Z', meta: { talk_sec: 0 } }),
      ev({ text: 'Нужна душевая 90 на 90' }),
      ev({ direction: 'out', author_kind: 'bot', text: 'Спасибо, ответим', occurred_at: '2026-12-07T09:01:00Z' }),
      ev({ direction: 'out', author_kind: 'manager', author_name: 'Яна', text: 'Когда удобен замер?', occurred_at: '2026-12-07T11:00:00Z' }),
    ])
    expect(used).toBe(4)
    const lines = text.split('\n')
    expect(lines[0]).toContain('клиент: Нужна душевая 90 на 90')
    expect(lines[1]).toContain('бот: Спасибо')
    expect(lines[2]).toContain('пропущенный входящий звонок')
    expect(lines[3]).toContain('менеджер Яна: Когда удобен замер?')
  })

  it('видит только последние события', () => {
    const many = Array.from({ length: MAX_EVENTS + 20 }, (_, i) => ev({ text: `m${i}`, occurred_at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString() }))
    const { text, used } = buildTranscript(many)
    expect(used).toBe(MAX_EVENTS)
    expect(text).not.toContain('m0\n')
    expect(text).toContain(`m${MAX_EVENTS + 19}`)
  })

  it('суммы из текста модели вырезаются, размеры остаются', () => {
    expect(stripMoney('Ждёт КП на 85 000 ₽, душевая 90×90')).toBe('Ждёт КП на сумма — в расчёте, душевая 90×90')
    expect(stripMoney('бюджет 120 тыс. руб')).toContain('сумма — в расчёте')
    expect(stripMoney('стекло 8 мм, высота 2000')).toBe('стекло 8 мм, высота 2000')
  })

  it('пустой или битый ответ модели не показывается', () => {
    expect(cleanSummary(null)).toBeNull()
    expect(cleanSummary({ who: 'частный' })).toBeNull()
    expect(cleanSummary({ who: 'частный', wants: 'зеркало', stage: 'ждём размеры', next_step: 'спросить размеры', risks: ['давно молчит', 3] }))
      .toEqual({ who: 'частный', wants: 'зеркало', stage: 'ждём размеры', nextStep: 'спросить размеры', risks: ['давно молчит'] })
  })
})
