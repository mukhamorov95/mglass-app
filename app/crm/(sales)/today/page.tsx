import { crmUserName } from '@/lib/crm/me'
import TodayClient from './TodayClient'

// CRM «Сегодня» по макету. Доступ — общая оболочка (sales)/layout.tsx: владелец, РОП и менеджеры
// (менеджер видит своих клиентов).
export default async function TodayPage() {
  return <TodayClient userName={await crmUserName()} />
}
