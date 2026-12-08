import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { createServiceClient } from '@/lib/supabase-service'
import { appUrl } from '@/lib/appUrl'

export const dynamic = 'force-dynamic'

// Ссылка на КП для клиента. Выдаёт тот, кому виден сам КП: проверку «чей КП» делает RLS
// commercial_proposals — запрос идёт клиентом пользователя, чужая строка просто не вернётся.
// Токен ставится один раз: повторный вызов отдаёт ту же ссылку (она уже в PDF и у клиента).
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const kpId = Number(id)
  if (!Number.isFinite(kpId)) return NextResponse.json({ error: 'Некорректный id' }, { status: 400 })
  const sb = await createClient()
  const { data: { user } } = await sb.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Нужен вход' }, { status: 401 })
  const { data: kp } = await sb.from('commercial_proposals').select('id, public_token').eq('id', kpId).maybeSingle()
  if (!kp) return NextResponse.json({ error: 'КП не найдено' }, { status: 404 })

  let token = (kp as { public_token: string | null }).public_token
  if (!token) {
    token = randomBytes(16).toString('hex')
    const svc = createServiceClient()
    // Гонка двух вкладок: пишем только туда, где токена ещё нет, и перечитываем.
    await svc.from('commercial_proposals').update({ public_token: token }).eq('id', kpId).is('public_token', null)
    const { data: again } = await svc.from('commercial_proposals').select('public_token').eq('id', kpId).maybeSingle()
    token = (again as { public_token: string | null } | null)?.public_token ?? null
    if (!token) return NextResponse.json({ error: 'Не удалось создать ссылку' }, { status: 500 })
  }
  return NextResponse.json({ token, url: appUrl(`/p/kp/r/${token}`) })
}
