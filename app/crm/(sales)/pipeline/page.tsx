import { Suspense } from 'react'
import PipelineClient from './PipelineClient'

// Р1 розничной CRM: воронка «Продажи» как в amo, только чтение. Пилот на владельце —
// менеджеры работают в amo, экран у них не появляется.
export default function PipelinePage() {
  return (
    <Suspense fallback={null}>
      <PipelineClient />
    </Suspense>
  )
}
