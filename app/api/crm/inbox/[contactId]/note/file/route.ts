import { NextResponse } from 'next/server'
import { requireCrmActor, guardContact } from '@/lib/crm/crmActor'
import { createServiceClient } from '@/lib/supabase-service'
import { MAX_FILE_BYTES, sniffMime } from '@/lib/partner/drawingFiles'
import { NOTE_BUCKET, notePath } from '@/lib/crm/noteFiles'

// Один файл к примечанию → закрытое хранилище. Возвращает путь; запись в ленту — POST …/note.
export async function POST(req: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const id = Number((await params).contactId)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Неверный клиент' }, { status: 400 })
  const hidden = await guardContact(actor, id)
  if (hidden) return hidden

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Нет файла' }, { status: 400 })
  if (file.size <= 0) return NextResponse.json({ error: 'Файл пустой' }, { status: 400 })
  if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: 'Файл больше 4 МБ — сохраните PDF с меньшим качеством' }, { status: 413 })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const mime = sniffMime(bytes.subarray(0, 16))
  if (!mime) return NextResponse.json({ error: 'Подходят фото (JPEG, PNG, WebP) и PDF' }, { status: 415 })

  const path = notePath(id, file.name, mime, crypto.randomUUID().slice(0, 8))
  const { error } = await createServiceClient().storage.from(NOTE_BUCKET).upload(path, bytes, { contentType: mime, upsert: false })
  if (error) return NextResponse.json({ error: `Не загрузилось: ${error.message}` }, { status: 500 })
  return NextResponse.json({ path, name: file.name.slice(0, 120), type: mime, size: file.size })
}
