import { BTN, BTN_SM } from '@/lib/crm/ui'

// Серая плашка на месте будущих данных: экран не прыгает, когда они приходят.
export function Bar({ w = '100%', h = 10, className = '' }: { w?: number | string; h?: number; className?: string }) {
  return <span aria-hidden className={`block animate-pulse rounded bg-[#ecece8] ${className}`} style={{ width: w, height: h }} />
}

// Строки списка «имя · что · таймер» — форма строк «Сегодня» и «Входящих».
export function SkeletonRows({ n = 6, avatar = true }: { n?: number; avatar?: boolean }) {
  return (
    <div role="status" aria-label="Загружаю">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-[#efefeb] px-3.5 py-3 last:border-b-0">
          {avatar && <Bar w={20} h={16} />}
          <div className="min-w-0 flex-1 space-y-1.5">
            <Bar w={`${38 + ((i * 17) % 30)}%`} h={11} />
            <Bar w={`${55 + ((i * 23) % 35)}%`} h={9} />
          </div>
          <Bar w={46} h={16} />
        </div>
      ))}
    </div>
  )
}

// Ошибка загрузки одной строкой и способ повторить, не перезагружая страницу.
export function LoadFail({ title = 'Не загрузилось', reason, onRetry, className = '' }: { title?: string; reason: string; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-2 rounded-md bg-[#fdecea] px-3 py-2 text-[13px] text-[#b42318] ${className}`}>
      <span className="min-w-0 flex-1">{title}: {reason}</span>
      {onRetry && <button onClick={onRetry} className={`${BTN} ${BTN_SM} border-[#f4c9c4] text-[#b42318]`}>Повторить</button>}
    </div>
  )
}
