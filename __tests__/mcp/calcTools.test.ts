import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase-service', () => ({ createServiceClient: () => ({ from: () => ({ insert: async () => ({}) }) }) }))

import { handleBody } from '@/lib/mcp/server'
import { showerPanesSvg, svgToPng } from '@/lib/mcp/calcTools'
import { TOOLS } from '@/lib/mcp/tools'

const who = { userId: 'u1', clientId: 'c1', name: 'Владислав' }
type CallRes = { result: { isError: boolean; content: { type: string; text?: string; mimeType?: string }[] } }

describe('MCP: расчёты и эскизы', () => {
  it('инструменты расчёта — только чтение и стоят до действий', () => {
    const names = TOOLS.map(t => t.name)
    for (const n of ['shower_quote', 'quick_calc', 'draw_product']) expect(TOOLS.find(t => t.name === n)?.readOnly).toBe(true)
    expect(names.indexOf('draw_product')).toBeLessThan(names.indexOf('create_installation'))
  })

  it('эскиз душевой: стёкла с размерами', () => {
    const svg = showerPanesSvg('Душевая М2', [{ role: 'fixed', w: 400, h: 2000 }, { role: 'door', w: 600, h: 2000 }])
    expect(svg).toContain('400 мм')
    expect(svg).toContain('дверь')
  })

  it('SVG превращается в PNG', async () => {
    const png = await svgToPng(showerPanesSvg('t', [{ role: 'door', w: 600, h: 2000 }]))
    expect(png?.mimeType).toBe('image/png')
    expect(png!.data.length).toBeGreaterThan(100)
  })

  it('draw_product: зеркало и лофт отдают картинку', async () => {
    for (const args of [
      { product_type: 'shower', model: 'М2', width: 1200, height: 2000, door_width: 600 },
      { product_type: 'mirror', width: 800, height: 1000, has_lighting: true, button: 'sensor' },
      { product_type: 'loft', width: 2400, height: 2700, sections: 4, divisions: 2, system: 'sliding' },
    ]) {
      const r = await handleBody({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'draw_product', arguments: args } }, who)
      const res = (r.json as CallRes).result
      expect(res.isError).toBe(false)
      expect(res.content.some(c => c.type === 'image' && c.mimeType === 'image/png')).toBe(true)
    }
  })

  it('shower_quote: неизвестная модель — понятная ошибка', async () => {
    const r = await handleBody({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'shower_quote', arguments: { model: 'X', width: 900, height: 2000 } } }, who)
    const res = (r.json as CallRes).result
    expect(res.isError).toBe(true)
    expect(res.content[0].text).toContain('model')
  })
})
