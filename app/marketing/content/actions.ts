'use server'

import { revalidatePath } from 'next/cache'
import { getRole } from '@/lib/getRole'
import { serviceAsMe } from '@/lib/serviceAs'
import { ownerCanDecide, type DraftStatus } from '@/lib/marketing/contentPipeline'

export type DecideState = { ok: boolean; message: string } | null

// «Да» владельца на публикацию статьи. Только admin/ceo и только после «можно» юриста.
// Сама выкладка — публикатор, по этому статусу и слову владельца.
export async function decideDraft(_: DecideState, f: FormData): Promise<DecideState> {
  const role = await getRole()
  if (role !== 'admin' && role !== 'ceo') return { ok: false, message: 'Решение по публикации — только у владельца' }
  const id = String(f.get('id') ?? '')
  const decision = String(f.get('decision') ?? '')
  const note = String(f.get('note') ?? '').trim().slice(0, 1000) || null
  if (!/^[0-9a-f-]{36}$/i.test(id) || !['approve', 'reject'].includes(decision)) return { ok: false, message: 'Неверный запрос' }

  const db = await serviceAsMe()
  const { data: d } = await db.from('content_drafts').select('status').eq('id', id).maybeSingle()
  if (!d) return { ok: false, message: 'Статья не найдена' }
  if (!ownerCanDecide(d.status as DraftStatus)) return { ok: false, message: 'Сначала проверка юриста' }

  const status = decision === 'approve' ? 'owner_ok' : 'rejected'
  const { error } = await db.from('content_drafts')
    .update({ status, owner_note: note, owner_at: new Date().toISOString() }).eq('id', id).eq('status', 'legal_ok')
  if (error) return { ok: false, message: `Не сохранено: ${error.message}` }
  revalidatePath('/marketing/content')
  return { ok: true, message: decision === 'approve' ? 'Одобрено. Публикатор выложит по вашему слову' : 'Отклонено' }
}
