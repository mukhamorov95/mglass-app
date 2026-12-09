import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { isTicket } from '@/lib/marketing/photoJobs'
import { diskDownloadHref, diskToken } from '@/lib/yandexDisk'
import { signedFileLink } from '@/lib/storage/movedFiles'

// Исходник кадра для фоторедактора по билету из photo_editor_take() (миграция
// 20261221_content_pipeline). Логина нет: доступ даёт одноразовый билет, а выдать билет
// может только тот, кто пишет в базу. Ответ — временная ссылка (10 минут хранилища или
// несколько часов Диска) и что видно в кадре по разбору; данных клиента в ответе нет.
export const runtime = 'nodejs'

/** Корень архива «Монтажей» на Диске: disk_path в montage_media — относительно него. */
const MONTAGE_ROOT = process.env.MONTAGE_DISK_ROOT || 'disk:/Монтажи M-Glass'

export async function GET(req: Request) {
  const ticket = new URL(req.url).searchParams.get('ticket')
  if (!isTicket(ticket)) return NextResponse.json({ error: 'нет билета' }, { status: 400 })

  const sb = createServiceClient()
  const { data: job } = await sb.from('photo_edit_jobs')
    .select('id, status, ticket_expires_at, media_id').eq('ticket', ticket).maybeSingle()
  if (!job || job.status !== 'taken' || new Date(job.ticket_expires_at) < new Date()) {
    return NextResponse.json({ error: 'билет не найден, использован или просрочен' }, { status: 403 })
  }

  const { data: m } = await sb.from('montage_media')
    .select('storage_path, disk_path, width, height, classification').eq('id', job.media_id).maybeSingle()
  if (!m) return NextResponse.json({ error: 'кадра нет' }, { status: 404 })

  const c = (m.classification ?? {}) as Record<string, unknown>
  const info = { product: c.product ?? null, seen: c.note ?? null, width: m.width, height: m.height }

  if (m.storage_path) {
    const link = await signedFileLink(sb, 'montage-media', m.storage_path, 600)
    if (!link) return NextResponse.json({ error: 'хранилище: файла нет ни в Supabase, ни в Облаке' }, { status: 502 })
    return NextResponse.json({ url: link.url, ...info })
  }
  if (!diskToken()) {
    return NextResponse.json({ error: 'кадр только на Яндекс Диске, а YANDEX_DISK_TOKEN на сервере не задан', ...info }, { status: 409 })
  }
  try {
    const href = await diskDownloadHref(`${MONTAGE_ROOT}/${m.disk_path}`)
    if (!href) return NextResponse.json({ error: 'Диск не дал ссылку' }, { status: 502 })
    return NextResponse.json({ url: href, ...info })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 })
  }
}
