import TodayClient from './TodayClient'

// CRM «Сегодня» по макету. Доступ — общая оболочка (sales)/layout.tsx: владелец, РОП и менеджеры
// (менеджер видит своих клиентов).
export default function TodayPage() {
  return <TodayClient />
}
