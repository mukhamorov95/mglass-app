import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { writeBatch } from '@/lib/crm/project'
import type { ProjectedItem } from '@/lib/crm/sources'

// Память вместо базы: ровно те вызовы supabase-js, которые делает writeBatch.
function fakeDb() {
  const t = { contacts: [] as { id: number; name: string | null }[], contact_channels: [] as { contact_id: number; kind: string; value: string }[], activities: [] as Record<string, unknown>[] }
  let seq = 100
  const client = {
    from(table: keyof typeof t) {
      return {
        select: () => ({
          in: async (_col: string, vals: string[]) => ({ data: t.contact_channels.filter(c => vals.includes(c.value)), error: null }),
        }),
        insert: (rows: { name: string | null }[]) => ({
          select: async () => {
            const out = rows.map(r => ({ id: ++seq, name: r.name }))
            t.contacts.push(...out)
            return { data: out.map(o => ({ id: o.id })), error: null }
          },
        }),
        upsert: (rows: Record<string, unknown>[]) => {
          const added: Record<string, unknown>[] = []
          if (table === 'contact_channels') {
            for (const r of rows) if (!t.contact_channels.some(c => c.kind === r.kind && c.value === r.value)) { t.contact_channels.push(r as never); added.push(r) }
          } else {
            for (const r of rows) if (!t.activities.some(a => a.source === r.source && a.external_id === r.external_id)) { t.activities.push(r); added.push(r) }
          }
          const res = { data: added.map((_, i) => ({ id: i })), error: null }
          return Object.assign(Promise.resolve(res), { select: async () => res })
        },
      }
    },
  }
  return { t, sb: client as unknown as SupabaseClient }
}

const item = (channels: ProjectedItem['channels'], id: string, name: string | null = null): ProjectedItem => ({
  channels, name,
  activity: { kind: 'message', channel: channels[0].kind, direction: 'in', author_kind: 'client', author_name: null, text: id, attachments: null, meta: null, source: 'wazzup', external_id: id, occurred_at: '2026-12-01T00:00:00Z' },
})

describe('writeBatch', () => {
  it('заводит клиента один раз, дописывает каналы, повтор ничего не дублирует', async () => {
    const { t, sb } = fakeDb()
    const batch = [
      item([{ kind: 'whatsapp', value: '9151291277' }, { kind: 'phone', value: '9151291277' }], 'a', 'Анна'),
      item([{ kind: 'telegram', value: 'tg1' }], 'b'),
      item([{ kind: 'phone', value: '9151291277' }], 'c'),
    ]
    expect(await writeBatch(sb, batch)).toBe(3)
    expect(t.contacts).toHaveLength(2)
    expect(t.contact_channels).toHaveLength(3)
    const anna = t.contacts.find(c => c.name === 'Анна')!.id
    expect(t.activities.filter(a => a.contact_id === anna).map(a => a.external_id)).toEqual(['a', 'c'])

    // Тот же пакет ещё раз (курсор >=) — ни клиентов, ни событий не прибавилось.
    expect(await writeBatch(sb, batch)).toBe(0)
    expect(t.contacts).toHaveLength(2)
    expect(t.activities).toHaveLength(3)
  })
})
