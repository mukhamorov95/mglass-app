import { getSessionUser } from '@/lib/getRole'
import { createClient } from '@/lib/supabase-server'

// Кто смотрит CRM-контакты: владелец/CEO/коммерческий или менеджер с «видит все сделки»
// видят всех; остальные — только контакты, где они ответственные (owner_user_id).
export async function crmViewer(): Promise<{ userId: string; canAll: boolean } | null> {
  const user = await getSessionUser()
  if (!user) return null
  const sb = await createClient()
  const { data } = await sb.from('users').select('role,can_view_all_deals').eq('id', user.id).maybeSingle()
  const p = data as { role: string | null; can_view_all_deals: boolean | null } | null
  const canAll = ['admin', 'ceo', 'commercial'].includes(p?.role ?? '') || !!p?.can_view_all_deals
  return { userId: user.id, canAll }
}
