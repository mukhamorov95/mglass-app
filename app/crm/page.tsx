import { redirect } from 'next/navigation'
import { getRole, isOwnerRole } from '@/lib/getRole'

// /crm — вход в розничную CRM (воронка · Сегодня · Входящие). Прежняя воронка лидов Авито — /crm/leads.
const CRM_ROLES = ['manager', 'commercial', 'cfo']

export default async function CrmEntry() {
  const role = await getRole()
  redirect(isOwnerRole(role) || CRM_ROLES.includes(role ?? '') ? '/crm/pipeline' : '/crm/leads')
}
