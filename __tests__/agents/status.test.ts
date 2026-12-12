import { describe, it, expect } from 'vitest'
import { computeStatus, nextRuns, mskLabel, mskDayStart } from '@/lib/agents/status'
import { AGENT_BY_KEY } from '@/lib/agents/registry'

const now = new Date('2026-12-08T09:00:00Z') // 12:00 МСК, вторник

describe('статус агента', () => {
  it('выключенный фоновый — off', () => {
    const s = computeStatus(AGENT_BY_KEY.ceo, { settings: { enabled: false, last_run_at: '2026-12-08T08:00:00Z' } }, now)
    expect(s.state).toBe('off')
  })
  it('свежий запуск — ok', () => {
    const s = computeStatus(AGENT_BY_KEY.ceo, { settings: { enabled: true, last_run_at: '2026-12-08T08:00:00Z' } }, now)
    expect(s.state).toBe('ok')
  })
  it('давно молчит — stale', () => {
    const s = computeStatus(AGENT_BY_KEY.ceo, { settings: { enabled: true, last_run_at: '2026-12-05T08:00:00Z' } }, now)
    expect(s.state).toBe('stale')
  })
  it('ошибка крона свежее успеха — error', () => {
    const s = computeStatus(AGENT_BY_KEY['morning-briefing'], {
      cronRun: { last_ok_at: '2026-12-07T04:00:00Z', last_error_at: '2026-12-08T04:00:00Z', last_error: 'HTTP 500' },
    }, now)
    expect(s.state).toBe('error')
    expect(s.reason).toContain('HTTP 500')
  })
  it('успех после ошибки — ok', () => {
    const s = computeStatus(AGENT_BY_KEY['morning-briefing'], {
      cronRun: { last_ok_at: '2026-12-08T04:01:00Z', last_error_at: '2026-12-08T04:00:00Z', last_error: 'x' },
    }, now)
    expect(s.state).toBe('ok')
  })
  it('фоновый без отчётов — unknown, по вызову — idle', () => {
    expect(computeStatus(AGENT_BY_KEY.ivan, {}, now).state).toBe('unknown')
    expect(computeStatus(AGENT_BY_KEY['manager-assistant'], {}, now).state).toBe('idle')
  })
  it('Иван: ответ сегодня — ok', () => {
    const s = computeStatus(AGENT_BY_KEY.ivan, { ivan: { lastReplyAt: '2026-12-08T08:30:00Z', lastErrorAt: null, lastError: null } }, now)
    expect(s.state).toBe('ok')
  })
})

describe('расписание', () => {
  it('следующий запуск ежедневного крона', () => {
    const [n] = nextRuns(['0 8 * * *'], now)
    expect(n.toISOString()).toBe('2026-12-09T08:00:00.000Z')
    expect(mskLabel(n, now)).toBe('завтра 11:00')
  })
  it('будни и списки', () => {
    const runs = nextRuns(['0 15 * * 1-5'], new Date('2026-12-11T16:00:00Z'), 1) // пятница вечер
    expect(runs[0].toISOString()).toBe('2026-12-14T15:00:00.000Z') // понедельник
  })
  it('два расписания и шаг', () => {
    const runs = nextRuns(['0 6 * * *', '0 16 * * *'], now, 2)
    expect(runs.map(r => r.toISOString())).toEqual(['2026-12-08T16:00:00.000Z', '2026-12-09T06:00:00.000Z'])
    expect(nextRuns(['*/30 * * * *'], now, 1)[0].toISOString()).toBe('2026-12-08T09:30:00.000Z')
  })
  it('начало дня по Москве', () => {
    expect(mskDayStart(new Date('2026-12-08T22:30:00Z')).toISOString()).toBe('2026-12-08T21:00:00.000Z')
  })
})

describe('Иван и рубильник ботов', () => {
  it('рубильник выключен — статус «выключен», даже если были старые ответы', async () => {
    const { computeStatus } = await import('@/lib/agents/status')
    const { AGENT_BY_KEY } = await import('@/lib/agents/registry')
    const st = computeStatus(AGENT_BY_KEY.ivan, {
      settings: null, lastLog: null, cronRun: null,
      ivan: { lastReplyAt: '2026-11-14T10:00:00Z', lastErrorAt: null, lastError: null, enabled: false },
    }, new Date('2026-12-08T12:00:00Z'))
    expect(st.state).toBe('off')
  })
})

describe('Иван — отдельная отправка Авито', () => {
  const snapshot = { lastReplyAt:null, lastErrorAt:null, lastError:null, enabled:false }
  const sales = {channels:['b2b','b2c'], sent:0, review:0}
  it('показывает разрешённые каналы без фиктивной активности', () => {
    const s = computeStatus(AGENT_BY_KEY.ivan,{ivan:{...snapshot,sales}},new Date())
    expect(s.state).toBe('idle')
    expect(s.reason).toContain('GLASMEN, M-Glass')
  })
  it('отличает отправку от ошибки и отсутствия данных', () => {
    for (const [data,state] of [[null,'unknown'],[{...sales,sent:1},'ok'],[{...sales,review:1},'error'],[{...sales,channels:[]},'off']] as const)
      expect(computeStatus(AGENT_BY_KEY.ivan,{ivan:{...snapshot,sales:data && {...data,channels:[...data.channels]}}},new Date()).state).toBe(state)
  })
})
