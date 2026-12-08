import { NextResponse } from 'next/server'
import { getRole, isOwnerRole } from '@/lib/getRole'
import { createServiceClient } from '@/lib/supabase-service'

// «Кто и с чего работает» (CRM 20.12): по сотруднику — дни и переходы в CRM, доля телефона,
// первый и последний заход за день. Источник — user_page_days (переход = открытие страницы).
// Видят только владелец и РОП: это данные о работе людей.
export const runtime = 'nodejs'

const TEAM_ROLES = ['manager', 'commercial']
const isCrm = (route: string) => route.startsWith('/crm') || route.startsWith('/deal')

type Day = { user_id: string; day: string; route: string; device: string; hits: number; first_seen: string; last_seen: string }

export type UsageDay = { day: string; crm: number; app: number; phone: number; first: string | null; last: string | null }
export type UsagePerson = {
  id: string; name: string; role: string
  crmDays: number; appDays: number; crm: number; app: number; phone: number
  crmPhone: number; days: UsageDay[]
}

export async function GET(req: Request) {
  const role = await getRole()
  if (!isOwnerRole(role) && role !== 'commercial') return NextResponse.json({ error: 'Только для руководителя' }, { status: 403 })
  const days = Math.min(Math.max(Number(new URL(req.url).searchParams.get('days')) || 14, 1), 60)
  const from = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10)

  const sb = createServiceClient()
  const { data: users, error: uErr } = await sb.from('users').select('id, name, email, role').in('role', TEAM_ROLES)
  if (uErr) return NextResponse.json({ error: uErr.message }, { status: 500 })
  const team = (users ?? []) as { id: string; name: string | null; email: string | null; role: string }[]
  const { data, error } = team.length
    ? await sb.from('user_page_days').select('user_id, day, route, device, hits, first_seen, last_seen')
      .in('user_id', team.map(u => u.id)).gte('day', from).limit(20000)
    : { data: [], error: null }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const rows = (data ?? []) as Day[]

  const people: UsagePerson[] = team.map(u => {
    const mine = rows.filter(r => r.user_id === u.id)
    const byDay = new Map<string, UsageDay>()
    for (const r of mine) {
      const d = byDay.get(r.day) ?? { day: r.day, crm: 0, app: 0, phone: 0, first: null, last: null }
      d.app += r.hits
      if (isCrm(r.route)) d.crm += r.hits
      if (r.device !== 'desktop') d.phone += r.hits
      if (!d.first || r.first_seen < d.first) d.first = r.first_seen
      if (!d.last || r.last_seen > d.last) d.last = r.last_seen
      byDay.set(r.day, d)
    }
    const list = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day))
    return {
      id: u.id,
      name: u.name?.trim() || u.email || u.id.slice(0, 8),
      role: u.role,
      crmDays: list.filter(d => d.crm > 0).length,
      appDays: list.length,
      crm: mine.filter(r => isCrm(r.route)).reduce((a, r) => a + r.hits, 0),
      app: mine.reduce((a, r) => a + r.hits, 0),
      phone: mine.filter(r => r.device !== 'desktop').reduce((a, r) => a + r.hits, 0),
      crmPhone: mine.filter(r => isCrm(r.route) && r.device !== 'desktop').reduce((a, r) => a + r.hits, 0),
      days: list,
    }
  }).sort((a, b) => b.crm - a.crm || b.app - a.app)

  return NextResponse.json({ from, days, people }, { headers: { 'Cache-Control': 'no-store' } })
}
