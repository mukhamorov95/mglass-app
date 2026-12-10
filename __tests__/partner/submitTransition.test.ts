import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

it('принимает только свежий черновик партнёра и сохраняет один переход при повторе', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table b2b_orders(id bigint primary key, client_id bigint, launched_at timestamptz, notes text, updated_at timestamptz);
      insert into b2b_orders values(1,2,null,'{"other":17}','2026-12-10');`)
    await db.exec(readFileSync('supabase/migrations/20261227_partner_submit_quote.sql', 'utf8'))
    const stamp = '2026-12-10T12:00:00Z'
    const submit = async (client: number, version: string) => (await db.query<{ result: string }>(
      'select partner_submit_quote(1,$1,$2,$3,null) result', [client, version, JSON.stringify({ requested_at: stamp, telegram: false })])).rows[0].result
    expect(await submit(9, '2026-12-10')).toBe('missing')
    expect(await submit(2, '2026-12-09')).toBe('locked')
    expect(await Promise.all([submit(2, '2026-12-10'), submit(2, '2026-12-10')])).toEqual(['submitted', 'already'])
    await db.exec("update b2b_orders set notes=jsonb_set(notes::jsonb,'{review,outcome}',to_jsonb('approved'::text))::text")
    await db.query('select partner_review_notified(1,$1)', [stamp])
    const n = (await db.query<{ n: { review: object; status_history: unknown[]; other: number } }>('select notes::jsonb as n from b2b_orders')).rows[0].n
    expect(n.status_history).toHaveLength(1)
    expect(n.other).toBe(17)
    expect(n.review).toMatchObject({ telegram: true, outcome: 'approved' })
    await db.exec('update b2b_orders set launched_at=now()')
    expect(await submit(2, stamp)).toBe('locked')
  } finally { await db.close() }
})
