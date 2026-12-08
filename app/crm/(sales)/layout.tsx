import { redirect } from 'next/navigation'
import { canAccessRoute, getRole, isOwnerRole } from '@/lib/getRole'

const CRM_ROLES = ['manager', 'commercial', 'cfo']
import { crmUserName } from '@/lib/crm/me'
import CrmShell from './CrmShell'

// Оболочка розничной CRM в дизайне B+C (08.12): своё боковое меню Воронка · Сегодня · Входящие,
// без левого меню приложения; на телефоне — шапка и нижняя панель.
export default async function CrmSalesLayout({ children }: { children: React.ReactNode }) {
  const role = await getRole()
  if (!isOwnerRole(role) && !CRM_ROLES.includes(role ?? '')) redirect('/crm/leads')
  return <CrmShell userName={await crmUserName()} isOwner={isOwnerRole(role)} canObjects={canAccessRoute(role, '/sales/objects')} canTeam={isOwnerRole(role) || role === 'commercial'}>{children}</CrmShell>
}
