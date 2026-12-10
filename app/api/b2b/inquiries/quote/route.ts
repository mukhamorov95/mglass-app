import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { canAccessRoute } from '@/lib/getRole'
import { estimateInquiry } from '@/lib/crm/ivanEstimator'
import { createServiceClient } from '@/lib/supabase-service'
import { quoteInquiry } from '@/lib/b2b/quoteInquiry'

export const dynamic = 'force-dynamic'

// Просчёт заявки по её переписке (этап С4, docs/b2b/SALES_AGENTS_ROUTE.md).
//
// Выбор артикула менеджером завершает ожидающий фоновый расчёт.
// Результат показывается менеджеру, он правит и решает сам.
//
// Гейт роли свой, как и у списка заявок: /api не наследует гейт экрана.

export async function POST(req: NextRequest) {
  const sb = await createClient()
  const { data: { user } } = await sb.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Нужно войти' }, { status: 401 })
  const { data: profile } = await sb.from('users').select('role').eq('id', user.id).maybeSingle()
  if (!canAccessRoute(profile?.role as string | undefined, '/b2b-crm/inquiries')) {
    return NextResponse.json({ error: 'Нет доступа к заявкам' }, { status: 403 })
  }

  const body = await req.json().catch(() => null) as { id?: number; selections?: Record<number, number> } | null
  const id = Number(body?.id)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Нужен id заявки' }, { status: 400 })

  // Заявку читаем под RLS вошедшего: чужую он и не увидит.
  const { data: inq, error } = await sb.from('b2b_inquiries')
    .select('id, request, b2b_client_id, ivan_revision').eq('id', id).maybeSingle()
  if (error) return NextResponse.json({ error: `Заявка не прочитана: ${error.message}` }, { status: 500 })
  if (!inq) return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 })

  try {
    const result = await quoteInquiry(sb, inq, body?.selections ?? {})
    if (result.result.kind === 'quote' && inq.ivan_revision && Object.keys(body?.selections ?? {}).length) {
      await estimateInquiry(createServiceClient(), id, body!.selections, inq.ivan_revision)
    }
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Не удалось рассчитать заявку' }, { status: 500 })
  }
}
