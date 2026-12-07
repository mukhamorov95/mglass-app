import 'server-only'
import { cache } from 'react'
import { getSessionUser } from '@/lib/getRole'
import { createClient } from '@/lib/supabase-server'

/** Имя вошедшего для шапки CRM и приветствия «Сегодня»: users.name, иначе начало почты. */
export const crmUserName = cache(async (): Promise<string> => {
  const user = await getSessionUser()
  if (!user) return ''
  const sb = await createClient()
  const { data } = await sb.from('users').select('name').eq('id', user.id).maybeSingle()
  return (data as { name: string | null } | null)?.name?.trim() || user.email?.split('@')[0] || ''
})
