import { NextRequest, NextResponse } from 'next/server'
import { requireAnyPageAccess } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'
import { crmViewer } from '@/lib/crm/access'

// Карточка клиента для «Входящих»: контакт, его каналы и лента событий (последние 300).
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireAnyPageAccess(['/crm'])
  if (guard instanceof NextResponse) return guard
  const me = await crmViewer()
  if (!me) return NextResponse.json({ error: 'no user' }, { status: 401 })

  const id = Number((await ctx.params).id)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'bad id' }, { status: 400 })

  const sb = createServiceClient()
  const { data: contact, error } = await sb.from('contacts')
    .select('id,name,segment,owner_user_id,note,created_at,last_activity_at').eq('id', id).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const c = contact as { owner_user_id: string | null } | null
  // Чужой контакт для менеджера без расширенного доступа — как будто его нет.
  if (!c || (!me.canAll && c.owner_user_id !== me.userId)) return NextResponse.json({ error: 'not found' }, { status: 404 })

  const [channels, acts] = await Promise.all([
    sb.from('contact_channels').select('kind,value,label').eq('contact_id', id),
    sb.from('activities')
      .select('id,kind,channel,direction,author_kind,author_name,text,attachments,meta,occurred_at')
      .eq('contact_id', id).order('occurred_at', { ascending: false }).limit(300),
  ])
  if (channels.error || acts.error) {
    return NextResponse.json({ error: (channels.error ?? acts.error)!.message }, { status: 500 })
  }
  return NextResponse.json({ contact, channels: channels.data ?? [], activities: (acts.data ?? []).reverse() })
}
