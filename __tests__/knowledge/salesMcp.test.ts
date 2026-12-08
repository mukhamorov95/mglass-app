import { describe, it, expect } from 'vitest'
import { handleRpc, tokenOk, searchRows, SALES_TOOLS } from '@/lib/knowledge/salesMcp'

const rows = [
  { category: 'pricing', title: 'Скидки на деле', content: '6% в ответ на решение клиента' },
  { category: 'products', title: 'Герметичность душевой', content: 'Не бывает 100%, есть зазоры' },
]
function fakeDb() {
  const inserted: unknown[] = []
  const q = (data: unknown[]) => {
    const chain: Record<string, unknown> = {}
    for (const k of ['select', 'eq', 'order', 'limit']) chain[k] = () => chain
    chain.then = (res: (v: unknown) => unknown) => res({ data, error: null })
    return chain
  }
  return {
    inserted,
    from: (t: string) => ({
      ...q(t === 'ai_knowledge' ? rows : []),
      insert: async (r: unknown) => { inserted.push(r); return { error: null } },
    }),
  }
}

describe('коннектор базы продаж', () => {
  it('токен: короткий или неверный — нет', () => {
    expect(tokenOk('x', undefined)).toBe(false)
    expect(tokenOk('a'.repeat(30), 'short')).toBe(false)
    expect(tokenOk('a'.repeat(30), 'b'.repeat(30))).toBe(false)
    expect(tokenOk('a'.repeat(30), 'a'.repeat(30))).toBe(true)
  })
  it('initialize и список инструментов', async () => {
    const db = fakeDb() as never
    const init = await handleRpc(db, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }) as { result: { protocolVersion: string } }
    expect(init.result.protocolVersion).toBe('2025-03-26')
    const list = await handleRpc(db, { jsonrpc: '2.0', id: 2, method: 'tools/list' }) as { result: { tools: unknown[] } }
    expect(list.result.tools).toHaveLength(SALES_TOOLS.length)
    expect(await handleRpc(db, { jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull()
  })
  it('чтение базы', async () => {
    const r = await handleRpc(fakeDb() as never, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_sales_rules', arguments: {} } }) as { result: { content: { text: string }[] } }
    expect(r.result.content[0].text).toContain('Скидки на деле')
  })
  it('поиск по словам', () => {
    expect(searchRows(rows, 'скидка')[0].title).toBe('Скидки на деле')
    expect(searchRows(rows, 'герметичность')[0].title).toBe('Герметичность душевой')
  })
  it('предложение правила идёт в пробелы, без персональных данных, не в базу', async () => {
    const db = fakeDb()
    const r = await handleRpc(db as never, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'propose_sales_rule', arguments: { category: 'phrases', title: 'Приветствие', content: 'Звонить клиенту +7 999 123-45-67 после 10:00' } } }) as { result: { content: { text: string }[] } }
    expect(r.result.content[0].text).toContain('Владелец увидит')
    expect(db.inserted).toHaveLength(1)
    const row = db.inserted[0] as { question: string; source: string }
    expect(row.source).toBe('sales-project')
    expect(row.question).toContain('[тел]')
  })
  it('неизвестный метод — ошибка JSON-RPC', async () => {
    const r = await handleRpc(fakeDb() as never, { jsonrpc: '2.0', id: 5, method: 'resources/list' }) as { error: { code: number } }
    expect(r.error.code).toBe(-32601)
  })
})
