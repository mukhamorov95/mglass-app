import { describe, expect, it } from 'vitest'
import { cleanNoteFiles, notePath } from '@/lib/crm/noteFiles'

describe('notePath', () => {
  it('латиница, папка клиента, расширение по типу', () => {
    expect(notePath(56, 'Чертёж кухни.PDF', 'application/pdf', 'u1')).toBe('notes/56/u1_file.pdf')
    expect(notePath(56, 'IMG_0012.heic', 'image/jpeg', 'u2')).toBe('notes/56/u2_IMG_0012.jpg')
  })
})

describe('cleanNoteFiles', () => {
  const ok = { path: 'notes/56/u1_a.pdf', name: 'a.pdf', type: 'application/pdf', size: 10 }
  it('свой файл проходит', () => expect(cleanNoteFiles(56, [ok])).toEqual([ok]))
  it('нет вложений — пусто', () => expect(cleanNoteFiles(56, undefined)).toEqual([]))
  it('чужой клиент, выход из папки, чужой тип — отказ', () => {
    expect(cleanNoteFiles(57, [ok])).toBeNull()
    expect(cleanNoteFiles(56, [{ ...ok, path: 'notes/56/../57/x.pdf' }])).toBeNull()
    expect(cleanNoteFiles(56, [{ ...ok, type: 'text/html' }])).toBeNull()
  })
  it('больше пяти — отказ', () => expect(cleanNoteFiles(56, Array(6).fill(ok))).toBeNull())
})
