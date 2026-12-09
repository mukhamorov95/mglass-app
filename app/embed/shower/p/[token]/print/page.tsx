import { notFound } from 'next/navigation'
import { loadProject } from '@/lib/configurator/projects'
import { ProjectSheet } from '@/components/configurator/ProjectSheet'

// Лист «Мой 3D-проект» для печати в PDF: монтажная схема, размеры, комплектация, две цены.
export const dynamic = 'force-dynamic'
export const metadata = { title: 'Схема душевой — M-Glass', robots: { index: false, follow: false } }

export default async function ProjectPrintPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const p = await loadProject(token)
  if (!p) notFound()
  return <ProjectSheet config={p.config} priceProduct={p.priceProduct} priceTurnkey={p.priceTurnkey} createdAt={p.createdAt} />
}
