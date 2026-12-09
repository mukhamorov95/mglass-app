import { createClient } from '@/lib/supabase-server'

// Кто записывает операцию. Одно определение на весь контур: автор проводки, правила и
// пачки должен быть один и тот же человек, а не три разных способа его назвать.
export async function whoAmI(): Promise<{ id: string | null; name: string }> {
  const sb = await createClient()
  const { data: { user } } = await sb.auth.getUser()
  const { data: me } = await sb.from('users').select('name').eq('id', user?.id ?? '').maybeSingle()
  return {
    id: user?.id ?? null,
    name: (me as { name?: string } | null)?.name ?? user?.email ?? 'бухгалтерия',
  }
}
