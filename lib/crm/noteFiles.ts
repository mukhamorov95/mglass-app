// Вложения к примечанию в карточке клиента: фото и PDF, закрытое хранилище crm-files.
// Тип — по первым байтам (sniffMime), лимит тела Vercel 4,5 МБ, фото браузер сжимает заранее.
import type { FileMime } from '@/lib/partner/drawingFiles'

export const NOTE_BUCKET = 'crm-files'
export const MAX_NOTE_FILES = 5
export type NoteFile = { path: string; name: string; type: FileMime; size: number }

const EXT: Record<FileMime, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

export function notePath(contactId: number, originalName: string, mime: FileMime, id: string): string {
  const base = originalName.replace(/\.[^.]*$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'file'
  return `notes/${contactId}/${id}_${base}.${EXT[mime]}`
}

/** Вложения из запроса: только файлы этого клиента, не больше MAX_NOTE_FILES, без лишних полей. */
export function cleanNoteFiles(contactId: number, raw: unknown): NoteFile[] | null {
  if (raw == null) return []
  if (!Array.isArray(raw) || raw.length > MAX_NOTE_FILES) return null
  const prefix = `notes/${contactId}/`
  const out: NoteFile[] = []
  for (const f of raw as Record<string, unknown>[]) {
    const path = typeof f?.path === 'string' ? f.path : ''
    const type = f?.type as FileMime
    if (!path.startsWith(prefix) || path.includes('..') || !(type in EXT)) return null
    out.push({ path, type, name: String(f.name ?? 'файл').slice(0, 120), size: Math.max(0, Number(f.size) || 0) })
  }
  return out
}
