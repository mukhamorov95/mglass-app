import { redirect } from 'next/navigation'
import { getRole, isOwnerRole } from '@/lib/getRole'
import TeamClient from './TeamClient'

// «Кто и с чего работает» — только владелец и РОП.
export default async function TeamPage() {
  const role = await getRole()
  if (!isOwnerRole(role) && role !== 'commercial') redirect('/crm/today')
  return <TeamClient />
}
