import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/supabase-service', () => ({ createServiceClient: () => ({}) }))
import { digestErrors, digestLines } from '@/lib/integrationErrors'
import { isTransientFetchError } from '@/lib/amocrm'
import { plainBody, failText } from '@/lib/avito/glasmenMessenger'

describe('сводка сбоев интеграций', () => {
  const rows = [
    { source: 'pbx-calls-sync', error: 'HTTP 500: OnlinePBX auth не удалась', at: '2026-12-07T14:40:00Z' },
    { source: 'pbx-calls-sync', error: 'HTTP 500: OnlinePBX auth не удалась', at: '2026-12-07T15:40:00Z' },
    { source: 'lead-distribution', error: 'HTTP 500: timeout', at: '2026-12-07T15:35:00Z' },
    { source: 'avito-glasmen-sync', error: 'ошибка API (500): <html>bad</html>', at: '2026-12-08T03:00:00Z' },
  ]
  const crons = [
    { job: 'pbx-calls-sync', last_ok_at: '2026-12-07T15:50:00Z', last_error_at: '2026-12-07T15:40:00Z' },
    { job: 'avito-glasmen-sync', last_ok_at: '2026-12-08T02:00:00Z', last_error_at: '2026-12-08T03:00:00Z' },
  ]

  it('группирует по источнику, сломанное сейчас — первым', () => {
    const d = digestErrors(rows, crons)
    expect(d.map(x => x.source)).toEqual(['avito-glasmen-sync', 'pbx-calls-sync', 'lead-distribution'])
    expect(d[0].stillFailing).toBe(true)
    expect(d[1]).toMatchObject({ count: 2, stillFailing: false, first: '2026-12-07T14:40:00Z', last: '2026-12-07T15:40:00Z' })
  })

  it('строки — по-русски, время по Москве, HTML из ошибки вырезан', () => {
    const text = digestLines(digestErrors(rows, crons)).join('\n')
    expect(text).toContain('сбоев 4')
    expect(text).toContain('Телефония (звонки АТС): 2 раз, 07.12, 17:40–18:40 · 🟢 сейчас работает')
    expect(text).toContain('🔴 сломано сейчас')
    expect(text).not.toContain('<html>')
  })

  it('нет сбоев — нет блока', () => {
    expect(digestLines(digestErrors([], crons))).toEqual([])
  })
})

describe('повторы сетевых сбоев', () => {
  it('таймаут AbortSignal и обрыв — повторяемые, прочее нет', () => {
    expect(isTransientFetchError(new DOMException('aborted', 'TimeoutError'))).toBe(true)
    expect(isTransientFetchError(new TypeError('fetch failed'))).toBe(true)
    expect(isTransientFetchError(new Error('AmoCRM GET → 401'))).toBe(false)
  })
})

describe('Авито: текст ошибки безопасен для Telegram', () => {
  it('HTML-страница превращается в текст', () => {
    expect(plainBody('<!doctype html><html><body><h1>502 Bad Gateway</h1></body></html>')).toBe('502 Bad Gateway')
    expect(failText({ kind: 'error', status: 500, body: '' })).toBe('ошибка API (500): пустой ответ')
  })
})
