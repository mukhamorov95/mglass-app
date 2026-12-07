import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { getRole, isOwnerRole } from '@/lib/getRole'
import InboxClient from './InboxClient'

// «Входящие» Э1 розничной CRM. Пилот на владельце: клиенты ещё не закреплены за
// менеджерами, поэтому экран открыт только владельцу (admin, ceo). Менеджеры
// работают в amoCRM как прежде, этот экран у них не появляется.
export default async function InboxPage() {
  const role = await getRole()
  if (!isOwnerRole(role)) redirect('/crm')
  return (
    <Suspense fallback={null}>
      <InboxClient />
    </Suspense>
  )
}
