import { redirect } from 'next/navigation'
import { getRole, getSessionUser, isOwnerRole } from '@/lib/getRole'
import { createClient } from '@/lib/supabase-server'
import CrmShell from './CrmShell'

// Оболочка розничной CRM по утверждённому макету: своя шапка с вкладками
// Воронка · Сегодня · Входящие, без левого меню приложения, на телефоне — нижняя панель.
export default async function CrmSalesLayout({ children }: { children: React.ReactNode }) {
  const role = await getRole()
  if (!isOwnerRole(role)) redirect('/crm')
  const user = await getSessionUser()
  const sb = await createClient()
  const { data } = user ? await sb.from('users').select('name').eq('id', user.id).maybeSingle() : { data: null }
  const name = (data as { name: string | null } | null)?.name?.trim() || user?.email?.split('@')[0] || ''
  return <CrmShell userName={name}>{children}</CrmShell>
}
