import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { canAccessRoute } from '@/lib/getRole'
import { parseSpec } from '@/lib/b2b/parseSpec'
import { quote } from '@/lib/b2b/quoter'
import { loadB2BMaterials } from '@/lib/b2b/loadMaterials'
import { loadB2BRates } from '@/lib/b2b/rates'

export const dynamic = 'force-dynamic'

// Просчёт заявки по её переписке (этап С4, docs/b2b/SALES_AGENTS_ROUTE.md).
//
// Только читает: ни заявка, ни заказ здесь не меняются, клиенту ничего не уходит.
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

  const body = await req.json().catch(() => null) as { id?: number } | null
  const id = Number(body?.id)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Нужен id заявки' }, { status: 400 })

  // Заявку читаем под RLS вошедшего: чужую он и не увидит.
  const { data: inq, error } = await sb.from('b2b_inquiries')
    .select('id, request').eq('id', id).maybeSingle()
  if (error) return NextResponse.json({ error: `Заявка не прочитана: ${error.message}` }, { status: 500 })
  if (!inq) return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 })

  const text = String(inq.request ?? '')
  const parsed = parseSpec(text, id)

  let materials, rates
  try {
    const [m, r] = await Promise.all([loadB2BMaterials(sb), loadB2BRates(sb)])
    materials = m.materials
    rates = r.rates
  } catch (e) {
    // Справочник не прочитан — считать нечем. Молчаливый расчёт «от нуля» выглядел бы
    // правдой, поэтому отвечаем ошибкой, а не пустой сметой.
    return NextResponse.json({ error: `Справочник не прочитан: ${e instanceof Error ? e.message : e}` }, { status: 500 })
  }

  const result = quote(parsed.spec, { materials, rates })

  return NextResponse.json({
    spec: parsed.spec,
    doubts: parsed.doubts,
    nothingToParse: parsed.nothingToParse,
    result,
  })
}
