import type { SupabaseClient } from '@supabase/supabase-js'
import { headObject, objectStorageEnabled, signedKeyUrl } from './objectStorage'

// Перенос файлов из Supabase Storage в Yandex Object Storage (решение владельца 09.12.2026).
// Путь в базе не меняется: файл `<бакет>/<путь>` в Supabase переезжает под ключом
// `<бакет>/<путь>` в Облако. Читатель сначала спрашивает Supabase (там лежит всё свежее,
// что ещё не перевёз крон storage-move), потом Облако.
export const MOVED_PREFIXES: { bucket: string; prefix: string }[] = [
  { bucket: 'b2b-attachments', prefix: 'order-drawings/' },
  { bucket: 'montage-media', prefix: '' },
]

export const movedKey = (bucket: string, path: string) => `${bucket}/${path}`

export type FileLink = { url: string; where: 'supabase' | 'yos' }

export async function signedFileLink(svc: SupabaseClient, bucket: string, path: string, ttlSec: number): Promise<FileLink | null> {
  const { data } = await svc.storage.from(bucket).createSignedUrl(path, ttlSec)
  if (data?.signedUrl) return { url: data.signedUrl, where: 'supabase' }
  if (!objectStorageEnabled()) return null
  const key = movedKey(bucket, path)
  if (!(await headObject(key))) return null
  return { url: await signedKeyUrl(key, ttlSec), where: 'yos' }
}

// Время записи файла в Облаке (для перевезённых). null — там его нет.
export async function movedFileTime(bucket: string, path: string): Promise<string | null> {
  if (!objectStorageEnabled()) return null
  return (await headObject(movedKey(bucket, path)))?.modified ?? null
}
