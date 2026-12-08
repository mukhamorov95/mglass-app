import { Suspense } from 'react'
import InboxClient from './InboxClient'

// «Входящие» Э1 розничной CRM. Пилот на владельце: клиенты ещё не закреплены за
// менеджерами, поэтому экран открыт только владельцу (admin, ceo). Менеджеры
// работают в amoCRM как прежде, этот экран у них не появляется.
export default function InboxPage() {
  return (
    <Suspense fallback={null}>
      <InboxClient />
    </Suspense>
  )
}
