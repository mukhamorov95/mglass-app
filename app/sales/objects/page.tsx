import ObjectsView, { type ObjectsParams } from '@/components/objects/ObjectsView'

// Объекты в приложении. Тот же экран открывается внутри CRM — /crm/objects.
export const dynamic = 'force-dynamic'

export default function ObjectsPage({ searchParams }: { searchParams: Promise<ObjectsParams> }) {
  return <ObjectsView searchParams={searchParams} basePath="/sales/objects" deny="/sales" />
}
