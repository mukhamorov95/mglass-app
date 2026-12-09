import { notFound } from 'next/navigation'
import { ConfiguratorClient } from '@/components/configurator/ConfiguratorClient'
import { loadProject } from '@/lib/configurator/projects'

// «Мой 3D-проект» по ссылке: та же сборка в конструкторе, без входа. Доступ — только по токену.
export const dynamic = 'force-dynamic'
export const metadata = { title: 'Мой 3D-проект душевой — M-Glass', robots: { index: false, follow: false } }

export default async function ProjectPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const p = await loadProject(token)
  if (!p) notFound()
  return (
    <div>
      <div className="max-w-[1200px] mx-auto px-4 pt-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[16px] font-semibold text-[#111110]">Мой 3D-проект</p>
          <p className="text-[12px] text-[#6b6b66]">Сохранён {new Date(p.createdAt).toLocaleDateString('ru-RU')}. Можно менять размеры и комплектацию — цена пересчитается.</p>
        </div>
        <a href={`/embed/shower/p/${token}/print`} target="_blank" rel="noopener"
          className="min-h-[40px] inline-flex items-center px-4 rounded-lg border border-[#e4e4e0] bg-white text-[13px] font-medium text-[#111110] hover:border-[#111110]">
          Схема в PDF
        </a>
      </div>
      <ConfiguratorClient variant="embed" initial={p.config} />
    </div>
  )
}
