import { redirect } from 'next/navigation'
import { getRole, isOwnerRole } from '@/lib/getRole'
import { crmUserName } from '@/lib/crm/me'
import CrmShell from './CrmShell'

// Оболочка розничной CRM по утверждённому макету: своя шапка с вкладками
// Воронка · Сегодня · Входящие, без левого меню приложения, на телефоне — нижняя панель.
export default async function CrmSalesLayout({ children }: { children: React.ReactNode }) {
  const role = await getRole()
  if (!isOwnerRole(role)) redirect('/crm')
  return <CrmShell userName={await crmUserName()}>{children}</CrmShell>
}
