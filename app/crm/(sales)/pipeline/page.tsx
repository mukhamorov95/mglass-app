import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { getRole, isOwnerRole } from '@/lib/getRole'
import PipelineClient from './PipelineClient'

// Р1 розничной CRM: воронка «Продажи» как в amo, только чтение. Пилот на владельце —
// менеджеры работают в amo, экран у них не появляется.
export default async function PipelinePage() {
  const role = await getRole()
  if (!isOwnerRole(role)) redirect('/crm')
  return (
    <Suspense fallback={null}>
      <PipelineClient />
    </Suspense>
  )
}
