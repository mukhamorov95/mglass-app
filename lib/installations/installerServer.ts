// Серверная часть кабинета монтажника: кто спрашивает и какие выезды ему видны.
// Монтажник видит только свои выезды (по имени в людях выезда), без денег.
// Владелец и логист видят кабинет любого монтажника — выбор по ?installerId.

import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { getSessionUser, getUserProfile, isOwnerRole } from '@/lib/getRole'
import { belongsTo, type InstallerLike, type Trip } from './installers'

export type InstallerRow = InstallerLike & {
  user_id: string | null
  phone: string | null
  photo_url: string | null
  active: boolean
  crew_id: number | null     // бригада справочника (Арген + Женя — одна бригада)
}

export type Actor =
  | { kind: 'installer'; userId: string; installer: InstallerRow }
  | { kind: 'office'; userId: string; owner: boolean }

const svc = () => createServiceClient()

// Офис = владелец и логист: планируют монтажи и смотрят кабинеты бригады.
export async function getInstallerActor(): Promise<Actor | NextResponse> {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Нужно войти' }, { status: 401 })
  const profile = await getUserProfile()
  const role = profile?.role
  if (role === 'installer') {
    const { data } = await svc().from('installers').select('*').eq('user_id', user.id).maybeSingle()
    if (!data || !data.active) {
      return NextResponse.json({ error: 'Учётка ещё не привязана к монтажнику — напишите в офис' }, { status: 403 })
    }
    return { kind: 'installer', userId: user.id, installer: data as InstallerRow }
  }
  if (isOwnerRole(role) || role === 'logist') return { kind: 'office', userId: user.id, owner: isOwnerRole(role) }
  return NextResponse.json({ error: 'Доступ запрещён' }, { status: 403 })
}

export async function listInstallers(): Promise<InstallerRow[]> {
  const { data, error } = await svc().from('installers').select('*').order('active', { ascending: false }).order('name')
  if (error) throw new Error(error.message)
  return (data ?? []) as InstallerRow[]
}

const TRIP_COLS = 'id, crew_id, order_no, order_nos, title, client_name, phone, address, entry_note, scheduled_date, time_from, time_to, contact_before, comment, status, kind, crew_members, result_note, closed_by, closed_at, fault_cause, fault_note, installation_crews(name)'

type RawTrip = Omit<Trip, 'crew_name'> & { installation_crews: { name: string } | { name: string }[] | null }

export function toTrip(r: RawTrip): Trip {
  const crew = Array.isArray(r.installation_crews) ? r.installation_crews[0] : r.installation_crews
  const { installation_crews: _c, ...rest } = r
  void _c
  return { ...rest, crew_name: crew?.name ?? null }
}

// Все выезды в окне дат (выездов сотни в квартал — фильтр по людям в коде).
export async function loadTrips(from: string, to: string): Promise<Trip[]> {
  const { data, error } = await svc()
    .from('installations')
    .select(TRIP_COLS)
    .gte('scheduled_date', from)
    .lte('scheduled_date', to)
    .order('scheduled_date')
  if (error) throw new Error(error.message)
  return ((data ?? []) as unknown as RawTrip[]).map(toTrip)
}

export async function loadTrip(id: number): Promise<Trip | null> {
  const { data, error } = await svc().from('installations').select(TRIP_COLS).eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? toTrip(data as unknown as RawTrip) : null
}

export const tripsOf = (trips: Trip[], inst: InstallerLike) => trips.filter(t => belongsTo(t, inst))

export async function updateTrip(id: number, patch: Record<string, unknown>, actorId: string) {
  const { error } = await createServiceClient({ actor: actorId }).from('installations').update(patch).eq('id', id)
  if (error) throw new Error(error.message)
}

export const installersTable = () => svc().from('installers')
export const listCrews = async () => {
  const { data } = await svc().from('installation_crews').select('id, name, active').order('name')
  return (data ?? []) as { id: number; name: string; active: boolean }[]
}
export const installerUsers = async () => {
  const { data } = await svc().from('users').select('id, name, email, active').eq('role', 'installer').order('name')
  return data ?? []
}
