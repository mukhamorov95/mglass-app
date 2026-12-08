import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase-service', () => ({ createServiceClient: () => ({ from: () => ({ insert: async () => ({}) }) }) }))

import { authorizationServerMetadata, isAllowedRedirectUri, pkceOk, protectedResourceMetadata } from '@/lib/mcp/oauth'
import { handleBody } from '@/lib/mcp/server'
import { TOOLS } from '@/lib/mcp/tools'

const who = { userId: 'u1', clientId: 'c1', name: 'Владислав' }

describe('MCP OAuth', () => {
  it('пускает только колбэки Claude и localhost', () => {
    expect(isAllowedRedirectUri('https://claude.ai/api/mcp/auth_callback')).toBe(true)
    expect(isAllowedRedirectUri('https://claude.com/api/mcp/auth_callback')).toBe(true)
    expect(isAllowedRedirectUri('http://localhost:53682/callback')).toBe(true)
    expect(isAllowedRedirectUri('https://evil.com/api/mcp/auth_callback')).toBe(false)
    expect(isAllowedRedirectUri('https://claude.ai.evil.com/api/mcp/auth_callback')).toBe(false)
    expect(isAllowedRedirectUri('http://claude.ai/api/mcp/auth_callback')).toBe(false)
    expect(isAllowedRedirectUri('https://claude.ai/other')).toBe(false)
    expect(isAllowedRedirectUri('not a url')).toBe(false)
  })

  it('PKCE S256', () => {
    const verifier = 'a'.repeat(50)
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    expect(pkceOk(verifier, challenge)).toBe(true)
    expect(pkceOk('b'.repeat(50), challenge)).toBe(false)
    expect(pkceOk('short', challenge)).toBe(false)
  })

  it('метаданные указывают на /api/mcp и свои эндпоинты', () => {
    expect(protectedResourceMetadata('https://app.mglass.pro').resource).toBe('https://app.mglass.pro/api/mcp')
    const as = authorizationServerMetadata('https://app.mglass.pro')
    expect(as.code_challenge_methods_supported).toEqual(['S256'])
    expect(as.authorization_endpoint).toBe('https://app.mglass.pro/mcp/authorize')
  })
})

describe('MCP JSON-RPC', () => {
  it('initialize согласует версию', async () => {
    const r = await handleBody({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, who)
    expect((r.json as { result: { protocolVersion: string } }).result.protocolVersion).toBe('2025-06-18')
  })
  it('уведомления → 202 без тела', async () => {
    expect((await handleBody({ jsonrpc: '2.0', method: 'notifications/initialized' }, who)).status).toBe(202)
  })
  it('tools/list: ни одного разрушительного инструмента', async () => {
    const r = await handleBody({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, who)
    const tools = (r.json as { result: { tools: { name: string; annotations: { destructiveHint: boolean } }[] } }).result.tools
    expect(tools.length).toBe(TOOLS.length)
    expect(tools.every(t => t.annotations.destructiveHint === false)).toBe(true)
    expect(tools.some(t => /delete|remove/i.test(t.name))).toBe(false)
  })
  it('неизвестный метод → -32601', async () => {
    const r = await handleBody({ jsonrpc: '2.0', id: 3, method: 'foo/bar' }, who)
    expect((r.json as { error: { code: number } }).error.code).toBe(-32601)
  })
  it('ошибка ввода инструмента → isError, не падение', async () => {
    const r = await handleBody({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'mark_installation', arguments: { id: 'x', status: 'done' } } }, who)
    expect((r.json as { result: { isError: boolean } }).result.isError).toBe(true)
  })
})
