import { redirect } from 'next/navigation'
import { getRole, isOwnerRole } from '@/lib/getRole'

const CRM_ROLES = ['manager', 'commercial', 'cfo']
import { crmUserName } from '@/lib/crm/me'
import CrmShell from './CrmShell'

// Оболочка розничной CRM по утверждённому макету: своя шапка с вкладками
// Воронка · Сегодня · Входящие, без левого меню приложения, на телефоне — нижняя панель.
export default async function CrmSalesLayout({ children }: { children: React.ReactNode }) {
  const role = await getRole()
  if (!isOwnerRole(role) && !CRM_ROLES.includes(role ?? '')) redirect('/crm/leads')
  return <CrmShell userName={await crmUserName()}>{children}</CrmShell>
}
