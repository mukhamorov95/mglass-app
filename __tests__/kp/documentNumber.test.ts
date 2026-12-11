import type { SupabaseClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'
import { documentNumber } from '@/lib/documents/documentNumber'

it('сохраняет номер менеджера и берёт автоматический номер только из счётчика', async () => {
  const rpc = vi.fn()
  const db = { rpc } as unknown as SupabaseClient
  expect(await documentNumber(db, 'next_cp_number', 'КП-1')).toBe('КП-1')
  expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValueOnce({ data: '0281-0' }).mockResolvedValueOnce({ error: { code: 'timeout' } })
  expect(await documentNumber(db, 'next_contract_number')).toBe('0281-0')
  expect(await documentNumber(db, 'next_cp_number')).toBeNull()
})
