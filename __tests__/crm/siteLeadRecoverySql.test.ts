import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const migration = readFileSync(new URL('../../supabase/migrations/20261212093800_site_lead_recovery.sql', import.meta.url), 'utf8')
const db = new PGlite()
const manager = 'bf0eb05e-29a1-4f4a-aeb4-32ce7fec19fd'
const requestId = 'c1840b12-dd6c-451b-a95b-39270d174179'
const due = '2026-12-12T06:00:00.000Z'
const created = '2026-12-11T21:19:00.000Z'
const title = 'Перезвонить: клиент оставил номер на сайте'

async function save(phone: string, key: string | null = null) {
  return Number((await db.query<{ id: number }>(`
    insert into site_leads(name, phone, source, comment, created_at, crm_status, crm_due_at, crm_retry_at, callback_request_id)
    values ('Учебный клиент', $1, 'widget-pro', 'Только синтетические данные', $2, 'pending', $3, $2, $4) returning id`,
    [phone, created, due, key])).rows[0].id)
}
async function prepare(id: number, phone: string) {
  return (await db.query<{deal_id: number; task_id: number; created: boolean; ready: boolean}>(
    'select * from prepare_site_lead_crm($1,$2,$3,$4,$5,$6)',
    [id, phone, 'Получена новая заявка', 'Сайт', 'Просят перезвонить', title],
  )).rows[0]
}
async function owner(dealId: number) {
  await db.query('update deals set manager_id=$1 where id=$2', [manager, dealId])
}
async function finish(leadId: number) {
  return (await db.query<{ result: boolean }>('select finish_site_lead_crm($1) as result', [leadId])).rows[0].result
}
async function claim(leadId: number) {
  return (await db.query<{ result: string | null }>('select claim_site_callback($1) as result', [leadId])).rows[0].result
}

beforeAll(async () => {
  // Minimal fixture schema from b2c_deals, crm_app_deals_stage, crm_deal_tasks,
  // site_leads_config, with the live intake fields used by the existing handler.
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table users (id uuid primary key, name text, active boolean, pbx_ext text);
    create table contact_channels (contact_id bigint, kind text, value text);
    create table deals (id bigserial primary key, client_name text not null, phone text not null, phone_key text,
      title text, tags text[], source text, system_of_record text, segment text, contact_id bigint, stage text,
      stage_changed_at timestamptz, created_by_name text, manager_id uuid references users,
      archived_at timestamptz, lost_at timestamptz, won_at timestamptz, updated_at timestamptz default now());
    create table deal_tasks (id bigint generated always as identity primary key, deal_id bigint not null references deals on delete cascade,
      title text not null, kind text not null, due_at timestamptz not null, created_by_name text, assignee uuid,
      assignee_name text, done_at timestamptz);
    create table deal_notes (id bigserial primary key, deal_id bigint not null references deals, text text, author_name text);
    create table site_leads (id bigserial primary key, name text, phone text, source text, comment text,
      created_at timestamptz default now(), deal_id bigint references deals on delete set null);
    insert into site_leads (name,phone,source) values ('Старая заявка', '70000123456', 'widget-pro');
  `)
  await db.query('insert into users values ($1,$2,true,$3)', [manager, 'Учебный менеджер', '103'])
  await db.exec(migration)
}, 30_000)

afterAll(() => db.close())

describe('site lead recovery migration in disposable Postgres', () => {
  it('leaves old requests alone and grants the RPCs only to the backend', async () => {
    expect((await db.query('select crm_status from site_leads where id=1')).rows).toEqual([{ crm_status: null }])
    const grants = (await db.query(`select
      has_function_privilege('anon','claim_site_callback(bigint)','execute') as anon,
      has_function_privilege('authenticated','prepare_site_lead_crm(bigint,text,text,text,text,text)','execute') as manager,
      has_function_privilege('service_role','claim_site_callback(bigint)','execute') as svc`)).rows
    expect(grants).toEqual([{ anon: false, manager: false, svc: true }])
  })
  it('recovers once from failed link/task creation and never marks an unassigned task ready', async () => {
    const phone = '0000000101'
    const id = await save(phone, requestId)
    await expect(save(phone, requestId)).rejects.toMatchObject({code: '23505'})
    await db.exec("alter table deal_tasks add constraint test_write_failure check (false)")
    await expect(prepare(id, phone)).rejects.toMatchObject({code: '23514'})
    expect((await db.query('select deal_id, crm_status, crm_task_id from site_leads where id=$1', [id])).rows)
      .toEqual([{ deal_id: null, crm_status: 'pending', crm_task_id: null }])
    expect((await db.query('select id from deals where phone_key=$1', [phone])).rows).toHaveLength(0)
    await db.exec('alter table deal_tasks drop constraint test_write_failure')
    const first = await prepare(id, phone)
    expect(first).toMatchObject({created: true, ready: false})
    expect(await prepare(id, phone)).toMatchObject({deal_id: first.deal_id, task_id: first.task_id, created: false, ready: false})
    expect(await finish(id)).toBe(false)
    expect(await claim(id)).toBeNull()
    await owner(first.deal_id)
    await db.exec("alter table deal_tasks add constraint test_assignee_failure check (assignee is null)")
    await expect(finish(id)).rejects.toMatchObject({code:'23514'})
    await db.exec('alter table deal_tasks drop constraint test_assignee_failure')
    expect(await finish(id)).toBe(true)
    expect(await finish(id)).toBe(true)
    const tasks = await db.query<{ due_at: Date }>('select assignee, due_at from deal_tasks where deal_id=$1', [first.deal_id])
    expect(tasks.rows).toHaveLength(1)
    expect(tasks.rows[0]).toMatchObject({ assignee: manager, due_at: new Date(due) })
    expect((await db.query('select id from deal_notes where deal_id=$1', [first.deal_id])).rows).toHaveLength(1)
    expect(await claim(id)).toBe('103')
    expect(await claim(id)).toBeNull()
  })
  it('creates a native B2C quiz deal, records the comment, and appends repeats to that open native deal', async () => {
    const phone = '0000000103'
    // Neither an open amo deal nor a closed native deal is a valid match.
    await db.query(
      `insert into deals (client_name,phone,phone_key,system_of_record,won_at)
        values ('Учебный amo',$1,$1,'amo',null),('Учебный закрытый',$1,$1,'app',now())`, [phone],
    )
    const newQuiz = async () => (await db.query<{ id:number }>(
      `insert into site_leads(name,phone,source,comment,created_at,crm_status,crm_due_at,crm_retry_at)
        values ('Учебный клиент',$1,'site-pro','Изделие: душевая · Связаться: WhatsApp',$2,'pending',$3,$2) returning id`,
      [phone, created, due],
    )).rows[0].id
    const quiz = async (id: number) => (await db.query<{ deal_id: number; created: boolean }>(
      'select * from prepare_site_lead_crm($1,$2,$3,$4,$5,$6)',
      [id, phone, 'Получена новая заявка', 'Сайт mglass.pro · квиз', 'Заявка с mglass.pro', 'Связаться по заявке с сайта'],
    )).rows[0]
    const first = await quiz(await newQuiz())
    expect(first.created).toBe(true)
    const details = (await db.query(
      'select title, system_of_record, segment, created_by_name from deals where id=$1', [first.deal_id],
    )).rows
    expect(details).toEqual([{ title: 'Заявка с mglass.pro', system_of_record: 'app', segment: 'b2c', created_by_name: 'Сайт mglass.pro · квиз' }])
    const repeat = await quiz(await newQuiz())
    expect(repeat).toMatchObject({ deal_id: first.deal_id, created: false })
    const notes = (await db.query<{ text: string }>('select text from deal_notes where deal_id=$1 order by id', [first.deal_id])).rows
    expect(notes).toHaveLength(2)
    expect(notes[0].text).toContain('Связаться: WhatsApp')
    expect(notes[1].text).toMatch(/^Повторная заявка/)
    expect((await db.query('select title from deal_tasks where deal_id=$1', [first.deal_id])).rows)
      .toEqual([{ title: 'Связаться по заявке с сайта' }])
  })

  it('a callback with no customer name is still a native deal and has the explicit callback task', async () => {
    const phone = '0000000104'
    const id = await save(phone)
    await db.query("update site_leads set name='' where id=$1",[id])
    const result = await prepare(id, phone)
    expect((await db.query('select client_name,title,created_by_name from deals where id=$1', [result.deal_id])).rows)
      .toEqual([{ client_name:'', title:'Просят перезвонить', created_by_name:'Сайт' }])
    expect((await db.query('select title from deal_tasks where deal_id=$1', [result.deal_id])).rows)
      .toEqual([{ title }])
  })

  it('a distinct request can reuse the existing deal/task, but repair never reopens a completed call', async () => {
    const phone = '0000000102'
    const id = await save(phone)
    const a = await prepare(id, phone)
    const second = await save(phone)
    const b = await prepare(second, phone)
    expect(b).toMatchObject({deal_id: a.deal_id, task_id: a.task_id, created: false})
    await owner(a.deal_id)
    await db.query('update deal_tasks set done_at=now() where id=$1', [a.task_id])
    expect(await prepare(id, phone)).toMatchObject({deal_id: a.deal_id, task_id: a.task_id})
    expect(await finish(second)).toBe(true)
    expect((await db.query('select id from deal_tasks where deal_id=$1', [a.deal_id])).rows).toHaveLength(1)
    expect(await claim(second)).toBeNull()
  })
})
