import { NextResponse } from 'next/server'
import { requireCrmActor, guardContact } from '@/lib/crm/crmActor'
import { getSessionUser } from '@/lib/getRole'
import { createServiceClient } from '@/lib/supabase-service'
import { cleanNote } from '@/lib/crm/composer'
import { cleanNoteFiles } from '@/lib/crm/noteFiles'

// Примечание в карточке клиента: видят сотрудники с доступом к клиенту, клиенту не уходит.
// Пишется только наша база (kind='note', без направления) — ожидание ответа и «мяч» не меняет.
export async function POST(req: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Нужно войти' }, { status: 401 })

  const id = Number((await params).contactId)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Неверный клиент' }, { status: 400 })
  const hidden = await guardContact(actor, id)
  if (hidden) return hidden
  const body = (await req.json().catch(() => null)) as { text?: unknown; files?: unknown } | null
  const files = cleanNoteFiles(id, body?.files)
  if (!files) return NextResponse.json({ error: 'Неверные вложения' }, { status: 400 })
  const text = cleanNote(body?.text)
  if (!text && files.length === 0) return NextResponse.json({ error: 'Пустое или слишком длинное примечание' }, { status: 400 })

  const sb = createServiceClient()
  const { data: me } = await sb.from('users').select('name').eq('id', user.id).maybeSingle()
  const { data, error } = await sb.from('activities').insert({
    contact_id: id, kind: 'note', channel: null, direction: null, author_kind: 'manager',
    author_name: (me as { name: string | null } | null)?.name ?? user.email ?? 'Пользователь', author_user_id: user.id,
    text, meta: { from: 'crm_inbox' },
    attachments: files.length ? files.map(f => ({ path: f.path, name: f.name, kind: f.type === 'application/pdf' ? 'file' : 'image', type: f.type, size: f.size })) : null, source: 'app', external_id: `note:${id}:${crypto.randomUUID()}`,
    occurred_at: new Date().toISOString(),
  }).select('id')
  if (error || !data?.length) return NextResponse.json({ error: error?.message ?? 'Не записалось' }, { status: 500 })
  return NextResponse.json({ ok: true, id: data[0].id })
}
