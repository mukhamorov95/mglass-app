import type { AgentState } from '@/lib/agents/status'

export const STATE_STYLE: Record<AgentState, { label: string; badge: string }> = {
  ok:      { label: '● РАБОТАЕТ', badge: 'bg-emerald-100 text-emerald-700' },
  stale:   { label: '◐ МОЛЧИТ',   badge: 'bg-amber-100 text-amber-700' },
  error:   { label: '✕ ОШИБКА',   badge: 'bg-red-100 text-red-600' },
  off:     { label: '○ ВЫКЛЮЧЕН', badge: 'bg-gray-100 text-gray-500' },
  idle:    { label: '○ ЖДЁТ ВЫЗОВА', badge: 'bg-slate-100 text-slate-600' },
  unknown: { label: '? НЕТ ОТЧЁТОВ', badge: 'bg-amber-50 text-amber-700' },
}
