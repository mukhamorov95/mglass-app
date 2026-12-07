import { redirect } from 'next/navigation'
import { getRole, isOwnerRole } from '@/lib/getRole'
import TodayClient from './TodayClient'

// CRM 10.2 «Сегодня». Пилот на владельце, как «Входящие» и воронка: менеджеры
// работают в amo, экран у них появится вместе с переходом (уровень 20).
export default async function TodayPage() {
  const role = await getRole()
  if (!isOwnerRole(role)) redirect('/crm')
  return <TodayClient />
}
