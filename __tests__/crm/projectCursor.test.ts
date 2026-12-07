import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { SOURCES, projectSource } from '@/lib/crm/project'

// Память вместо базы: цепочки supabase-js, которые делают projectSource и writeBatch.
type Row = Record<string, unknown>

function fakeDb(pbx: Row[]) {
  const t: Record<string, Row[]> = { pbx_calls: pbx, crm_projector_state: [], contacts: [], contact_channels: [], activities: [] }
  let seq = 0

  function query(table: string) {
    let rows = [...t[table]]
    let lim = Infinity
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => { rows = rows.filter(r => Date.parse(String(r[c])) === Date.parse(String(v)) || r[c] === v); return q },
      gte: (c: string, v: string) => { rows = rows.filter(r => Date.parse(String(r[c])) >= Date.parse(v)); return q },
      in: (c: string, vs: unknown[]) => { rows = rows.filter(r => vs.includes(r[c])); return q },
      order: () => q,
      limit: (n: number) => { lim = n; return q },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (ok: (v: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: rows.slice(0, lim), error: null }).then(ok),
    }
    return q
  }

  const client = {
    from(table: string) {
      return {
        select: () => query(table),
        insert: (rows: Row[]) => ({
          select: async () => {
            const out = rows.map(r => ({ ...r, id: ++seq }))
            t[table].push(...out)
            return { data: out.map(o => ({ id: o.id })), error: null }
          },
        }),
        upsert: (rows: Row | Row[]) => {
          const list = Array.isArray(rows) ? rows : [rows]
          const added: Row[] = []
          for (const r of list) {
            if (table === 'crm_projector_state') {
              const i = t[table].findIndex(s => s.source === r.source)
              if (i >= 0) t[table][i] = { ...t[table][i], ...r }; else t[table].push(r)
              continue
            }
            const dup = table === 'activities'
              ? t[table].some(a => a.source === r.source && a.external_id === r.external_id)
              : t[table].some(c => c.kind === r.kind && c.value === r.value)
            if (!dup) { t[table].push(r); added.push(r) }
          }
          const res = { data: added.map((_, i) => ({ id: i })), error: null }
          return Object.assign(Promise.resolve(res), { select: async () => res })
        },
      }
    },
  }
  return { t, sb: client as unknown as SupabaseClient }
}

const pbxSrc = SOURCES.find(s => s.name === 'pbx')!
const call = (i: number, fetched: string) => ({
  uuid: `u${i}`, started_at: '2026-10-01T10:00:00Z', direction: 'in', client_phone: `79${String(100000000 + i)}`,
  ext: '101', talk_sec: 10, duration_sec: 20, answered: true, fetched_at: fetched,
})

describe('курсор crm-project', () => {
  it('пачка целиком из одной миллисекунды дочитывается вся, а не перепрыгивается', async () => {
    const T = '2026-10-13T17:10:27.969909+00:00'
    const rows = [...Array.from({ length: 639 }, (_, i) => call(i, T)), call(1000, '2026-10-14T08:00:00+00:00')]
    const { t, sb } = fakeDb(rows)

    await projectSource(sb, pbxSrc, 500)
    await projectSource(sb, pbxSrc, 500)

    expect(t.activities).toHaveLength(640)
  })

  it('обычная пачка: курсор встаёт на время последней строки', async () => {
    const rows = Array.from({ length: 3 }, (_, i) => call(i, `2026-10-13T10:00:0${i}+00:00`))
    const { t, sb } = fakeDb(rows)
    const rep = await projectSource(sb, pbxSrc, 2)
    expect(rep.read).toBe(2)
    expect(rep.cursor).toBe('2026-10-13T10:00:01+00:00')
    await projectSource(sb, pbxSrc, 2)
    expect(t.activities).toHaveLength(3)
  })
})
