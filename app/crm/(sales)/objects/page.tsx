import ObjectsView, { type ObjectsParams } from '@/components/objects/ObjectsView'

// «Объекты» внутри CRM: тот же экран, что /sales/objects, но в оболочке CRM — из CRM не выкидывает.
// Права проверяет сам экран: владелец, CFO, отдел реализации — все объекты; менеджер — свои.
export const dynamic = 'force-dynamic'

export default function CrmObjectsPage({ searchParams }: { searchParams: Promise<ObjectsParams> }) {
  return <ObjectsView searchParams={searchParams} basePath="/crm/objects" deny="/crm/pipeline" />
}
