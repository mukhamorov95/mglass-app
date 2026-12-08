import { redirect } from 'next/navigation'
import { getRole, isOwnerRole } from '@/lib/getRole'

// Тестовая страница прототипов редизайна — только владелец; в меню не выводится.
export default async function LabLayout({ children }: { children: React.ReactNode }) {
  if (!isOwnerRole(await getRole())) redirect('/crm/pipeline')
  return children
}
