import { NextRequest, NextResponse } from 'next/server'
import { requireAnyPageAccess } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'
import { crmViewer } from '@/lib/crm/access'
import { sortInbox, type InboxRow } from '@/lib/crm/inbox'

// «Входящие»: контакты с последним событием и таймером ожидания ответа.
// Читает представление crm_inbox сервисным ключом — только после своей проверки доступа.
export async function GET(req: NextRequest) {
  const guard = await requireAnyPageAccess(['/crm'])
  if (guard instanceof NextResponse) return guard
  const me = await crmViewer()
  if (!me) return NextResponse.json({ error: 'no user' }, { status: 401 })

  const sp = new URL(req.url).searchParams
  const onlyWaiting = sp.get('waiting') === '1'
  const segment = sp.get('segment') === 'b2b' ? 'b2b' : 'b2c'

  const sb = createServiceClient()
  let q = sb.from('crm_inbox').select('*').eq('segment', segment)
    .order('last_at', { ascending: false, nullsFirst: false }).limit(300)
  if (onlyWaiting) q = q.not('waiting_since', 'is', null)
  if (!me.canAll) q = q.eq('owner_user_id', me.userId)
  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ rows: sortInbox((data ?? []) as InboxRow[]), canAll: me.canAll })
}
