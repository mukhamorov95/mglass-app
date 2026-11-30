import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { requireOwner } from '@/lib/apiAuth'

export const dynamic = 'force-dynamic'

// Пороги уровня заявки (этап В5): с какого количества заявка «партия», с какого «крупное».
// Меняет только владелец — это коммерческое решение, а не настройка интерфейса. Читают
// пороги вместе со списком заявок (GET /api/b2b/inquiries), здесь только запись.

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v.trim()) : v
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 100_000 ? n : null
}

export async function PATCH(req: NextRequest) {
  const own = await requireOwner()
  if (own instanceof NextResponse) return own

  const body = await req.json().catch(() => null) as Record<string, unknown> | null
  const batchFrom = num(body?.batchFrom)
  const largeFrom = num(body?.largeFrom)
  if (batchFrom == null || largeFrom == null) {
    return NextResponse.json({ error: 'Пороги — целые числа от 1 до 100 000' }, { status: 400 })
  }
  if (largeFrom < batchFrom) {
    return NextResponse.json({ error: 'Порог крупного не может быть ниже порога партии' }, { status: 400 })
  }

  const sb = await createClient()
  const { data: { user } } = await sb.auth.getUser()
  // .select() обязателен: запрет RLS выглядит как ноль обновлённых строк, а не как ошибка.
  const { data, error } = await sb.from('b2b_inquiry_triage_settings').update({
    batch_from: batchFrom,
    large_from: largeFrom,
    is_starter: false,   // значения поставил владелец — пометка «стартовое» снимается
    updated_at: new Date().toISOString(),
    updated_by: user?.id ?? null,
  }).eq('id', true).select('batch_from, large_from, is_starter').maybeSingle()

  if (error) return NextResponse.json({ error: `Пороги не сохранены: ${error.message}` }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Пороги не сохранены: нет доступа' }, { status: 403 })

  return NextResponse.json({
    thresholds: { batchFrom: Number(data.batch_from), largeFrom: Number(data.large_from), isStarter: !!data.is_starter },
  })
}
