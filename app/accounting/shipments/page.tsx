import { redirect } from 'next/navigation'
import { getRole } from '@/lib/getRole'
import { UPD_ACCOUNTING_ROLES } from '@/lib/b2b/updRegistry'
import ShipmentsClient from './ShipmentsClient'

// Раздел бухгалтерии, но не для закупщика: layout бухгалтерии пускает его ради заявок на оплату,
// а здесь суммы продаж по всем клиентам.
export default async function AccountingShipmentsPage() {
  const role = await getRole()
  if (!role || !UPD_ACCOUNTING_ROLES.includes(role)) redirect('/accounting')
  return <ShipmentsClient />
}
