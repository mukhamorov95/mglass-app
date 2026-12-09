import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/telegram', () => ({ notifyAdmins: vi.fn() }))
import { digestBlocks, reportItem, titleOf, plainText, WARN, type DigestRow } from '@/lib/ownerDigest'

const row = (id: number, source: string, html: string, block: DigestRow['block'] = 'money', created_at = `2026-12-09T0${id}:00:00Z`): DigestRow =>
  ({ id, created_at, ...reportItem(source, block, html) })

describe('ownerDigest', () => {
  it('заголовок — первая строка без тегов', () => {
    expect(titleOf('<b>🧾 Сверка</b>\nдетали')).toBe('🧾 Сверка')
    expect(plainText('a &lt;b&gt; &amp; <i>c</i>')).toBe('a <b> & c')
  })

  it('отчёт с проблемой помечается ⚠️, чистый — точкой', () => {
    expect(reportItem('x', 'money', '🧾 Сверка\n⚠️ расходится').title.startsWith(WARN)).toBe(true)
    const b = digestBlocks([row(1, 'a', '🧾 Сверка\n✅ всё сошлось')], false)
    expect(b.money).toEqual(['• Сверка'])
  })

  it('от источника — только последний отчёт, по своим блокам', () => {
    const b = digestBlocks([
      row(2, 'sync', '🧾 Новая'), row(1, 'sync', '🧾 Старая'), row(3, 'shop', '🏭 Цех', 'shop'),
    ], false)
    expect(b.money).toEqual(['• Новая'])
    expect(b.shop).toEqual(['• Цех'])
    expect(b.sales).toEqual([])
  })

  it('подробности — текстом в раскрывающейся цитате, теги экранированы', () => {
    const [line] = digestBlocks([row(1, 's', '<b>Заголовок</b>\nклиент &lt;ООО&gt; — 5 ₽')]).money
    expect(line).toContain('<blockquote expandable>клиент &lt;ООО&gt; — 5 ₽</blockquote>')
  })

  it('авария помечается 🚨', () => {
    const r: DigestRow = { id: 1, created_at: '2026-12-09T01:00:00Z', ...reportItem('m', 'money', '🚨 Сверка денег', true) }
    expect(digestBlocks([r], false).money[0].startsWith('🚨 ')).toBe(true)
  })
})
