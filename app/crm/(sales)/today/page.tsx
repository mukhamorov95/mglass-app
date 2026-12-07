import { redirect } from 'next/navigation'
import { getRole, isOwnerRole } from '@/lib/getRole'
import { crmUserName } from '@/lib/crm/me'
import TodayClient from './TodayClient'

// CRM «Сегодня» по макету. Пилот на владельце, как «Входящие» и воронка: менеджеры
// работают в amo, экран у них появится вместе с переходом (уровень 20).
export default async function TodayPage() {
  const role = await getRole()
  if (!isOwnerRole(role)) redirect('/crm')
  return <TodayClient userName={await crmUserName()} />
}
