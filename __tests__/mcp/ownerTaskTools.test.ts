import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase-service', () => ({ createServiceClient: () => ({}) }))

import { finishPatch, finishText, OWNER_HANDOFF } from '@/lib/mcp/ownerTaskTools'
import { isWorkerAlive } from '@/lib/ownerTasks/worker'
import { TOOLS } from '@/lib/mcp/tools'

describe('исполнитель задач владельца на сервере', () => {
  it('инструменты исполнителя есть в коннекторе и помечены как действия', () => {
    for (const n of ['claim_owner_task', 'finish_owner_task']) expect(TOOLS.find(t => t.name === n)?.readOnly).toBe(false)
  })

  it('needs_owner оставляет задачу в работе у владельца — облачный исполнитель её не возьмёт снова', () => {
    const p = finishPatch('needs_owner', 'позвоните', '2026-12-08T00:00:00Z')
    expect(p).toMatchObject({ status: 'in_progress', claimed_by: OWNER_HANDOFF, result_note: 'позвоните' })
    expect(finishPatch('done', 'ok', 'x').status).toBe('done')
  })

  it('отчёт в Telegram экранирует HTML', () => {
    const t = finishText({ id: 7, title: 'a<b' }, 'done', 'PR <1>')
    expect(t).toContain('#7 выполнена')
    expect(t).toContain('a&lt;b')
    expect(t).toContain('PR &lt;1&gt;')
  })

  it('живость: объявленный срок, а у старых отметок — 5 минут', () => {
    const now = Date.parse('2026-12-08T12:00:00Z')
    expect(isWorkerAlive({ last_seen: '2026-12-08T11:00:00Z', alive_until: '2026-12-08T12:30:00Z' }, now)).toBe(true)
    expect(isWorkerAlive({ last_seen: '2026-12-08T11:58:00Z', alive_until: null }, now)).toBe(true)
    expect(isWorkerAlive({ last_seen: '2026-12-08T11:50:00Z', alive_until: null }, now)).toBe(false)
    expect(isWorkerAlive(null, now)).toBe(false)
  })
})
