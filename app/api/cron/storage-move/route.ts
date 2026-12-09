import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { headObject, objectStorageEnabled, putObject } from '@/lib/storage/objectStorage'
import { movedKey } from '@/lib/storage/movedFiles'

// Перевозит чертежи заказов и кадры «Монтажей» из Supabase Storage в Yandex Object Storage
// (решение владельца 09.12.2026). Порядок для каждого файла: скачать → положить в Облако →
// сверить размер → убедиться, что файл в Supabase за это время не перезаписали → удалить.
// Новые файлы по-прежнему пишутся в Supabase и уезжают следующим проходом.
export const runtime = 'nodejs'
export const maxDuration = 300

const BATCH = 60
const BUDGET_MS = 240_000
const MIN_AGE = '10 minutes'   // не трогать файл, который только что загрузили или перезаписали

type Cand = { bucket_id: string; name: string; size: number | null; mimetype: string | null; updated_at: string }

export async function GET(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  if (!objectStorageEnabled()) return NextResponse.json({ error: 'Облако не настроено' }, { status: 500 })

  const sb = createServiceClient()
  const { data, error } = await sb.rpc('storage_move_candidates', { p_limit: BATCH, p_min_age: MIN_AGE })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const started = Date.now()
  let moved = 0, bytes = 0
  const failed: string[] = []
  for (const c of (data ?? []) as Cand[]) {
    if (Date.now() - started > BUDGET_MS) break
    const label = `${c.bucket_id}/${c.name}`
    try {
      const dl = await sb.storage.from(c.bucket_id).download(c.name)
      if (dl.error || !dl.data) throw new Error(dl.error?.message ?? 'не скачался')
      const buf = Buffer.from(await dl.data.arrayBuffer())
      const key = movedKey(c.bucket_id, c.name)
      await putObject(key, buf, c.mimetype || dl.data.type || 'application/octet-stream')
      const head = await headObject(key)
      if (!head || head.size !== buf.length || (c.size != null && c.size !== buf.length)) throw new Error('размер в Облаке не сошёлся')
      const { data: stamp } = await sb.rpc('storage_object_stamp', { p_bucket: c.bucket_id, p_name: c.name })
      if (stamp !== c.updated_at && Date.parse(String(stamp)) !== Date.parse(c.updated_at)) throw new Error('файл перезаписали во время переноса — следующим проходом')
      const rm = await sb.storage.from(c.bucket_id).remove([c.name])
      if (rm.error) throw new Error(`не удалён из Supabase: ${rm.error.message}`)
      moved++; bytes += buf.length
    } catch (e) {
      failed.push(`${label}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  if (failed.length) console.error('[storage-move]', failed.slice(0, 10))
  return NextResponse.json({ candidates: (data ?? []).length, moved, mb: +(bytes / 1e6).toFixed(1), failed: failed.length, sample: failed.slice(0, 5) })
}
