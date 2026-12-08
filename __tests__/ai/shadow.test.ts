import { describe, it, expect } from 'vitest'
import { shadowHistory } from '@/lib/avito/shadow'

describe('shadowHistory', () => {
  it('реплики менеджера и бота — наша сторона, остальное — клиент', () => {
    expect(shadowHistory(['КЛИЕНТ: Здравствуйте', 'МЕНЕДЖЕР: Добрый день!', 'БОТ: Подскажите размеры', 'КЛИЕНТ: 90х190'])).toEqual([
      { from: 'client', text: 'Здравствуйте' },
      { from: 'manager', text: 'Добрый день!' },
      { from: 'manager', text: 'Подскажите размеры' },
      { from: 'client', text: '90х190' },
    ])
  })
})

import { clientTurns } from '@/lib/avito/shadow'

describe('clientTurns', () => {
  const t = (m: number) => new Date(Date.UTC(2026, 11, 8, 10, m)).toISOString()
  const now = Date.UTC(2026, 11, 8, 11, 0)

  it('пачка клиента с ответом менеджера — ход с этим ответом', () => {
    const turns = clientTurns([
      { at: t(0), dir: 'in', text: 'Здравствуйте' },
      { at: t(1), dir: 'in', text: 'душевая 90х190' },
      { at: t(3), dir: 'out', text: 'Добрый день! Какое стекло?' },
    ], now)
    expect(turns).toHaveLength(1)
    expect(turns[0]).toMatchObject({ at: t(1), text: 'Здравствуйте\nдушевая 90х190', managerReply: 'Добрый день! Какое стекло?' })
    expect(turns[0].history.at(-1)).toEqual({ from: 'client', text: 'душевая 90х190' })
  })

  it('клиент ещё пишет — хода нет; замолчал — ход без ответа', () => {
    const msgs = [{ at: t(58), dir: 'in' as const, text: 'а цена?' }]
    expect(clientTurns(msgs, now)).toHaveLength(0)
    expect(clientTurns(msgs, now + 10 * 60_000)[0]).toMatchObject({ text: 'а цена?', managerReply: null })
  })

  it('черновик видит только диалог до хода, не ответ менеджера', () => {
    const turns = clientTurns([
      { at: t(0), dir: 'in', text: 'зеркало 60х80' },
      { at: t(2), dir: 'out', text: 'С подсветкой?' },
      { at: t(5), dir: 'in', text: 'да' },
      { at: t(6), dir: 'out', text: 'Посчитаю' },
    ], now)
    expect(turns).toHaveLength(2)
    expect(turns[1].history).toEqual([
      { from: 'client', text: 'зеркало 60х80' }, { from: 'manager', text: 'С подсветкой?' }, { from: 'client', text: 'да' },
    ])
  })
})
