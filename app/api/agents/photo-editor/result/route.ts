import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { diskPathFor, MAX_RESULT_BYTES, parsePhotoResult, PHOTO_BUCKET, storagePathFor } from '@/lib/marketing/photoJobs'
import { diskUpload } from '@/lib/yandexDisk'

// Приём обработанного кадра от фоторедактора по билету. Кадр ложится в хранилище
// marketing-photos (папка обработанных в приложении) и копией на Яндекс Диск в
// «Маркетинг/Фото для сайтов — обработанные/<сайт>/», если на сервере есть токен Диска.
// Отбракованный кадр (verdict reject) больше в очередь не попадает.
export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST(req: Request) {
  const parsed = parsePhotoResult(await req.json().catch(() => null))
  if (typeof parsed === 'string') return NextResponse.json({ error: parsed }, { status: 400 })

  const sb = createServiceClient()
  const { data: job } = await sb.from('photo_edit_jobs')
    .select('id, status, ticket_expires_at, media_id, product').eq('ticket', parsed.ticket).maybeSingle()
  if (!job || job.status !== 'taken' || new Date(job.ticket_expires_at) < new Date()) {
    return NextResponse.json({ error: 'билет не найден, использован или просрочен' }, { status: 403 })
  }
  const now = new Date().toISOString()

  if (parsed.verdict === 'reject') {
    await sb.from('photo_edit_jobs').update({ status: 'rejected', note: parsed.note, done_at: now }).eq('id', job.id)
    return NextResponse.json({ ok: true, status: 'rejected' })
  }

  const { data: m } = await sb.from('montage_media').select('tg_message_id').eq('id', job.media_id).maybeSingle()
  const tgId = m?.tg_message_id ?? job.id.slice(0, 8)

  const img = await fetch(parsed.image_url, { redirect: 'follow' }).catch(() => null)
  const type = img?.headers.get('content-type') ?? ''
  if (!img?.ok || !type.startsWith('image/')) {
    return NextResponse.json({ error: `кадр по ссылке не скачался (${img?.status ?? 'нет ответа'}, ${type || 'без типа'})` }, { status: 502 })
  }
  const buf = Buffer.from(await img.arrayBuffer())
  if (buf.length > MAX_RESULT_BYTES) return NextResponse.json({ error: 'кадр больше 25 МБ' }, { status: 413 })

  const path = storagePathFor(job.product, tgId)
  const up = await sb.storage.from(PHOTO_BUCKET).upload(path, buf, { contentType: type, upsert: true })
  if (up.error) return NextResponse.json({ error: `хранилище: ${up.error.message}` }, { status: 502 })

  let diskPath: string | null = null
  let diskNote: string | null = null
  try {
    const dp = diskPathFor(job.product, tgId)
    if (await diskUpload(dp, buf)) diskPath = dp
    else diskNote = 'на Диск не скопирован: нет YANDEX_DISK_TOKEN на сервере'
  } catch (e) {
    diskNote = `на Диск не скопирован: ${e instanceof Error ? e.message : String(e)}`
  }

  await sb.from('photo_edit_jobs').update({
    status: 'done', caption: parsed.caption, alt: parsed.alt, removed: parsed.removed || null,
    diff_pct: parsed.diff_pct, result_path: path, disk_path: diskPath, note: diskNote, done_at: now,
  }).eq('id', job.id)

  return NextResponse.json({ ok: true, status: 'done', result_path: path, disk_path: diskPath, note: diskNote })
}
