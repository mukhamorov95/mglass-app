import { NextRequest, NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/getRole'
import { isOwnerUser, issueCode, originOf, validateAuthorize } from '@/lib/mcp/oauth'

// Кнопка «Разрешить» со страницы /mcp/authorize. Только владелец с живой сессией,
// только с нашей же страницы (проверка Origin против CSRF).
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const origin = req.headers.get('origin')
  if (origin && origin !== originOf(req)) return NextResponse.json({ error: 'Чужой источник запроса' }, { status: 403 })
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Нужно войти' }, { status: 401 })
  if (!(await isOwnerUser(user.id))) return NextResponse.json({ error: 'Подключать Claude может только владелец' }, { status: 403 })

  const form = await req.formData()
  const sp = new URLSearchParams()
  for (const [k, v] of form.entries()) if (typeof v === 'string') sp.set(k, v)
  const v = await validateAuthorize(sp)
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 })

  const back = new URL(v.params.redirect_uri)
  if (sp.get('decision') !== 'allow') {
    back.searchParams.set('error', 'access_denied')
  } else {
    back.searchParams.set('code', await issueCode(v.params, user.id))
  }
  if (v.params.state) back.searchParams.set('state', v.params.state)
  back.searchParams.set('iss', originOf(req))
  return NextResponse.redirect(back.toString(), 303)
}
