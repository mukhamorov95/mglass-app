import { NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { requireCrmActor, guardContact } from '@/lib/crm/crmActor'
import { getSessionUser } from '@/lib/getRole'
import { createServiceClient } from '@/lib/supabase-service'
import { buildTranscript, MAX_EVENTS, type FeedEvent } from '@/lib/crm/clientSummary'
import { summarizeClient, CLIENT_SUMMARY_MODEL } from '@/lib/ai-tools/crmClientSummary'

// ИИ-сводка по клиенту (шаг F). GET — сохранённая сводка, расчёты клиента и устарела ли она.
// POST — написать заново (платный вызов модели, только по нажатию). Только владелец, как и пилот.

async function contactId(params: Promise<{ contactId: string }>) {
  const id = Number((await params).contactId)
  return Number.isInteger(id) && id > 0 ? id : null
}

async function state(id: number) {
  const sb = createServiceClient()
  const [saved, last, calcs] = await Promise.all([
    sb.from('crm_contact_summaries').select('summary, based_on_at, events_used, created_at').eq('contact_id', id).maybeSingle(),
    sb.from('activities').select('occurred_at').eq('contact_id', id).order('occurred_at', { ascending: false }).limit(1).maybeSingle(),
    sb.rpc('crm_contact_calculations', { p_contact_id: id }),
  ])
  const lastAt = (last.data as { occurred_at: string } | null)?.occurred_at ?? null
  const s = saved.data as { summary: unknown; based_on_at: string | null; events_used: number; created_at: string } | null
  return {
    summary: s?.summary ?? null,
    createdAt: s?.created_at ?? null,
    eventsUsed: s?.events_used ?? null,
    stale: !!s && !!lastAt && (!s.based_on_at || lastAt > s.based_on_at),
    calculations: calcs.error ? [] : (calcs.data ?? []),
  }
}

export async function GET(_req: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const id = await contactId(params)
  if (!id) return NextResponse.json({ error: 'Неверный клиент' }, { status: 400 })
  const hidden = await guardContact(actor, id)
  if (hidden) return hidden
  return NextResponse.json(await state(id))
}

export async function POST(_req: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const user = await getSessionUser()
  const id = await contactId(params)
  if (!id) return NextResponse.json({ error: 'Неверный клиент' }, { status: 400 })
  const hidden = await guardContact(actor, id)
  if (hidden) return hidden
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'Нет ключа модели' }, { status: 503 })

  const sb = createServiceClient()
  const { data, error } = await sb.from('activities')
    .select('kind, channel, direction, author_kind, author_name, text, occurred_at, meta')
    .eq('contact_id', id)
    .order('occurred_at', { ascending: false })
    .limit(MAX_EVENTS)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const events = (data ?? []) as FeedEvent[]
  if (events.length === 0) return NextResponse.json({ error: 'У клиента нет переписки' }, { status: 400 })

  const { text, used } = buildTranscript(events)
  const res = await summarizeClient(new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }), text)
  if (!res.ok) {
    console.error('[crm summary]', id, res.error)
    return NextResponse.json({ error: res.fatal ? 'Модель недоступна: доступ к Anthropic API закрыт (баланс, ключ или проверка организации)' : 'Модель не ответила, попробуйте ещё раз' }, { status: 502 })
  }

  const { error: wErr } = await sb.from('crm_contact_summaries').upsert({
    contact_id: id, summary: res.summary, based_on_at: events[0].occurred_at, events_used: used,
    model: CLIENT_SUMMARY_MODEL, usage: res.usage, created_by: user?.id ?? null, created_at: new Date().toISOString(),
  }).select('contact_id')
  if (wErr) return NextResponse.json({ error: wErr.message }, { status: 500 })
  return NextResponse.json(await state(id))
}
