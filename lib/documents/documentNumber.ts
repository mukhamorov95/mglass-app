import type { SupabaseClient } from '@supabase/supabase-js'

export async function documentNumber(db: SupabaseClient, counter: 'next_cp_number' | 'next_contract_number', supplied?: unknown): Promise<string | null> {
  if (typeof supplied === 'string' && supplied.trim()) return supplied.trim()
  const { data, error } = await db.rpc(counter)
  return !error && typeof data === 'string' && data.trim() ? data.trim() : null
}
