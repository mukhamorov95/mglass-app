import { describe, it, expect } from 'vitest'
import { extractAttachments, messageType, attachmentKind, hasDrawingLikeAttachment } from '@/lib/wazzup/attachments'

// Форма взята с прода (avito_messages_raw.raw_payload_json, 03.12.2026): вложение
// приходит как contentUri на самом сообщении, массива attachments в этих строках нет.
const photoMsg = {
  channelId: 'ch', chatId: 'c1', chatType: 'whatsapp', type: 'image',
  contentUri: 'https://store.wazzup24.com/files/abc123/plan.jpg?sig=xyz',
  dateTime: '2026-12-02T10:00:00Z', messageId: 'm1',
}

describe('вложения Wazzup', () => {
  it('файл с contentUri находится — именно этого и не хватало', () => {
    const att = extractAttachments(photoMsg)
    expect(att).toEqual([{ kind: 'photo', uri: photoMsg.contentUri, name: 'plan.jpg' }])
  })

  it('вид берётся из type сообщения', () => {
    expect(attachmentKind('image')).toBe('photo')
    expect(attachmentKind('voice')).toBe('audio')
    expect(attachmentKind('document')).toBe('file')
    expect(attachmentKind('text')).toBeNull()
    expect(attachmentKind(undefined)).toBeNull()
  })

  it('текстовое сообщение с вложением не теряет файл', () => {
    // «Вот чертёж» + файл: type остаётся text, но contentUri есть.
    const att = extractAttachments({ type: 'text', text: 'вот чертёж', contentUri: 'https://x/y/d.pdf' })
    expect(att).toEqual([{ kind: 'file', uri: 'https://x/y/d.pdf', name: 'd.pdf' }])
  })

  it('массив attachments тоже разбирается — форма из документации', () => {
    const att = extractAttachments({
      type: 'text',
      attachments: [{ type: 'document', contentUri: 'https://x/a.dxf', name: 'схема.dxf' }],
    })
    expect(att).toEqual([{ kind: 'file', uri: 'https://x/a.dxf', name: 'схема.dxf' }])
  })

  it('один и тот же адрес в обеих формах не задваивается', () => {
    const att = extractAttachments({
      type: 'image', contentUri: 'https://x/p.jpg',
      attachments: [{ type: 'image', contentUri: 'https://x/p.jpg' }],
    })
    expect(att).toHaveLength(1)
  })

  it('без вложений — пустой массив, а не null: «не было» и «не разобрали» не путаются', () => {
    expect(extractAttachments({ type: 'text', text: 'привет' })).toEqual([])
    expect(extractAttachments(null)).toEqual([])
    expect(extractAttachments({ type: 'image', contentUri: '   ' })).toEqual([])
  })

  it('имя без расширения из адреса не выдумывается', () => {
    const att = extractAttachments({ type: 'image', contentUri: 'https://store/files/abc123' })
    expect(att[0]).toEqual({ kind: 'photo', uri: 'https://store/files/abc123' })
  })

  it('вид сообщения: по вложению, потом по тексту, иначе unknown', () => {
    expect(messageType(photoMsg)).toBe('photo')
    expect(messageType({ type: 'text', contentUri: 'https://x/y.pdf' })).toBe('file')
    expect(messageType({ type: 'text', text: 'привет' })).toBe('text')
    expect(messageType({ type: 'text' })).toBe('unknown')
  })

  it('кандидат на разбор: фото и любой файл, но не голос и не видео', () => {
    // По расширению отбирать нельзя — адреса Wazzup приходят без него, поэтому файл
    // неизвестного вида идёт в разбор: что это, видно только после скачивания.
    expect(hasDrawingLikeAttachment(extractAttachments(photoMsg))).toBe(true)
    expect(hasDrawingLikeAttachment(extractAttachments({ type: 'document', contentUri: 'https://store/files/abc' }))).toBe(true)
    expect(hasDrawingLikeAttachment(extractAttachments({ type: 'voice', contentUri: 'https://x/v.ogg' }))).toBe(false)
    expect(hasDrawingLikeAttachment(extractAttachments({ type: 'video', contentUri: 'https://x/v.mp4' }))).toBe(false)
    expect(hasDrawingLikeAttachment([])).toBe(false)
  })
})
