import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { createClient as createServerClient } from '@/lib/supabase-server'
import { vladDb, VLAD_PIN_COOKIE } from '@/lib/vlad/vladClient'
import { currentPin, encodePin, lifetime, matches, pinKey, reserveAttempt, ticket } from '@/lib/vlad/pin'

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })
const unavailable = () => fail('Сервис временно недоступен. Повторите позже.', 503)

export async function POST(req: NextRequest) {
  if (!req.headers.get('content-type')?.startsWith('application/json')) return fail('Ожидается JSON', 415)
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.email !== 'admin@mglass.ru') return fail('Доступ только владельцу', 403)
  const db = vladDb()
  if (!db) return unavailable()
  const body = await req.json().catch(() => null)
  const pin = body?.pin
  const reset = body?.action === 'reset'
  if (typeof pin !== 'string' || !pin || pin.length > 64) return fail('Введите ПИН', 400)
  if (reset && (!/^\d{6}$/.test(pin) || typeof body.password !== 'string' || !body.password)) {
    return fail('Введите пароль CRM и новый ПИН из 6 цифр', 400)
  }
  try {
    if (!await reserveAttempt(db, reset)) return fail('Слишком много попыток. Повторите через 5 минут.', 429)
    let stored = await currentPin(db)
    if (reset) {
      // Separate client so verification cannot replace the current CRM session.
      const verifier = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      })
      const { data, error } = await verifier.auth.signInWithPassword({ email: user.email, password: body.password })
      if (error) return error.status === 400 ? fail('Проверьте пароль CRM', 401) : unavailable()
      if (data.user?.id !== user.id || !data.session) return fail('Не удалось подтвердить владельца', 403)
      const assurance = await verifier.auth.mfa.getAuthenticatorAssuranceLevel()
      await verifier.auth.signOut({ scope: 'local' })
      if (assurance.error || assurance.data.nextLevel !== assurance.data.currentLevel) return fail('Требуется дополнительное подтверждение входа', 403)
      stored = await encodePin(pin)
      const saved = await db.from('vlad_settings').upsert({ key: pinKey, value: stored })
      if (saved.error) return unavailable()
    } else if (!await matches(pin, stored)) {
      return fail('Неверный ПИН', 401)
    }
    const res = NextResponse.json({ ok: true })
    res.cookies.set(VLAD_PIN_COOKIE, ticket(user.id, stored), { httpOnly: true, sameSite: 'lax', secure: true, maxAge: lifetime, path: '/' })
    return res
  } catch {
    return unavailable()
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true })
  res.cookies.set(VLAD_PIN_COOKIE, '', { httpOnly: true, maxAge: 0, path: '/' })
  return res
}
