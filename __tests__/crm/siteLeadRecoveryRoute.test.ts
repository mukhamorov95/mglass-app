import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const fake = vi.hoisted(() => ({ svc: vi.fn(), call: vi.fn(), assign: vi.fn(), notify: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase-service', () => ({ createServiceClient: fake.svc }))
vi.mock('@/lib/onlinepbx', () => ({ isOnlinePbxConfigured: () => true, onlinePbxCall: fake.call, onlinePbxDefaultExt: () => '100' }))
vi.mock('@/lib/crm/siteDealOwner', () => ({ assignSiteDeal: fake.assign }))
vi.mock('@/lib/crm/dealTasksSync', () => ({ syncNextContact: vi.fn() }))
vi.mock('@/lib/telegram', () => ({ sendMessage: fake.notify }))
import { POST } from '@/app/api/configurator/lead/route'

const KEY = 'c1840b12-dd6c-451b-a95b-39270d174179'
const MONDAY = '2026-12-14'
let ipCounter = 0

interface IntakeRow {
  id: number
  phone: string
  source: string
  crm_status: string
  crm_due_at: string
  deal_id?: number
  callback_claimed_at?: string
  callback_request_id?: string
  callback_result?: string
}

function database(options: { storage?: boolean; taskFailure?: boolean; ready?: boolean; extension?: string | null } = {}) {
  const calls: string[] = []
  const notes: { text: string }[] = []
  const rows: IntakeRow[] = []
  const rpc = vi.fn(async (name: string, args: {p_id: number}) => {
    calls.push(name)
    const row = rows.find(x => x.id === args.p_id)!
    if (name === 'prepare_site_lead_crm') {
      if (options.taskFailure) return { error: { code: '23514' } }
      row.deal_id = 42
      return { data: { deal_id: 42, created: true, ready: false } }
    }
    if (name === 'finish_site_lead_crm') {
      if (options.ready === false) return { data: false }
      row.crm_status = 'ready'
      return { data: true }
    }
    if (name === 'claim_site_callback') {
      if (row.callback_claimed_at || options.extension === null) return { data: null }
      row.callback_claimed_at = new Date().toISOString()
      return { data: options.extension ?? '103' }
    }
    throw Error('Unexpected RPC ' + name)
  })
  const svc = {
    rpc: (name: string, args: {p_id: number}) => {
      const result = rpc(name, args)
      return Object.assign(result, { single: () => result })
    },
    from: (table: string) => {
      if (table === 'site_leads') return {
        insert: (row: IntakeRow) => ({
          select: () => ({
            single: async () => {
              if (options.storage === false) return { error: { code: '22000' } }
              if (row.callback_request_id && rows.some(r => r.callback_request_id === row.callback_request_id)) return { error: { code: '23505' } }
              row.id = rows.length + 1
              rows.push(row)
              return { data: { id: row.id } }
            },
          }),
        }),
        select: () => ({ eq: (_: string, key: string) => ({ maybeSingle: async () => ({ data: rows.find(r => r.callback_request_id === key) }) }) }),
        update: (patch: Partial<IntakeRow>) => ({ eq: async (_: string, id: number) => { Object.assign(rows.find(r => r.id === id)!, patch); return {} } }),
      }
      if (table === 'deal_notes') return { insert: async (row: { text: string }) => { notes.push(row); return {} } }
      const tableData = table === 'site_callback_settings' ? { enabled: true, call_first: '100', hours: { '1': ['09:00','18:00'] } }
        : table === 'deals' ? { manager_id: 'owner' }
          : table === 'users' ? { pbx_ext: options.extension === undefined ? '103' : options.extension } : null
      if (!tableData) throw Error('Unexpected table ' + table)
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: tableData }) }
      return q
    },
  }
  fake.svc.mockReturnValue(svc)
  return { rows, rpc, calls, notes }
}

function submit(body: Record<string, unknown> = {}) {
  return POST(new Request('http://localhost/api/configurator/lead', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': 'test-' + ++ipCounter },
    body: JSON.stringify({ source: 'widget-pro', phone: '+7 000 000-01-00', callback_request_id: KEY, ...body }),
  }) as NextRequest)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(MONDAY + 'T10:00:00+03:00'))
  vi.stubEnv('TELEGRAM_BOT_TOKEN', '')
  fake.call.mockReset().mockResolvedValue({ ok: true, body: { data: { uuid: 'test-uuid' } } })
  fake.assign.mockReset().mockResolvedValue(undefined)
  fake.notify.mockReset()
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

describe('POST /api/configurator/lead: durable callback and CRM handoff', () => {
  it('does not contact PBX on storage or atomic CRM failure', async () => {
    database({ storage: false })
    expect((await submit()).status).toBe(503)
    const db = database({ taskFailure: true })
    const ok = await submit()
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({ ok: true, crm_pending: true })
    expect(db.rows[0].crm_status).toBe('pending')
    expect(db.calls).toEqual(['prepare_site_lead_crm'])
    expect(fake.call).not.toHaveBeenCalled()
  })

  it('does not call on unassigned, owner extension missing, or legacy request without ID', async () => {
    database({ ready: false })
    expect(await (await submit()).json()).toMatchObject({ ok: true, crm_pending: true })
    const noExt = database({ extension: null })
    expect(await (await submit()).json()).toEqual({ ok: true })
    expect(noExt.rows[0].callback_claimed_at).toBeUndefined()
    const legacy = database()
    expect(await (await submit({ callback_request_id: undefined })).json()).toEqual({ ok: true })
    expect(legacy.calls).toEqual(['prepare_site_lead_crm','finish_site_lead_crm'])
    expect(fake.call).not.toHaveBeenCalled()
  })

  it('stores the promised time from Moscow business hours, with no call', async () => {
    vi.setSystemTime(new Date(MONDAY + 'T00:19:00+03:00'))
    const db = database()
    expect(await (await submit()).json()).toMatchObject({ ok: true, callback: { status: 'closed', label: 'сегодня с 09:00' } })
    expect(db.rows[0].crm_due_at).toBe(MONDAY + 'T06:00:00.000Z')
    expect(db.notes[0].text).toContain('сегодня с 09:00')
    expect(fake.call).not.toHaveBeenCalled()
  })

  it('after uncertain provider response, replay returns accepted without calling again', async () => {
    const db = database()
    fake.call.mockRejectedValueOnce(Object.assign(new Error('timeout'), { name: 'PbxDeliveryUnknown' }))
    const first = await submit()
    const replay = await submit({phone:'8 (000) 000-01-00'})
    expect(await first.json()).toMatchObject({ ok: true, callback: { status: 'pending' } })
    expect(await replay.json()).toMatchObject({ ok: true, callback: { status: 'pending' } })
    expect((await submit({phone:'8 (000) 000-03-00'})).status).toBe(409)
    expect(db.rows).toHaveLength(1)
    expect(db.calls).toEqual(['prepare_site_lead_crm','finish_site_lead_crm','claim_site_callback'])
    expect(fake.call).toHaveBeenCalledExactlyOnceWith('+7 000 000-01-00', '103')
  })
})
