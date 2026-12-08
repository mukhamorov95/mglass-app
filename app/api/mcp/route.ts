import { NextRequest, NextResponse } from 'next/server'
import { originOf, verifyAccessToken } from '@/lib/mcp/oauth'
import { handleBody } from '@/lib/mcp/server'

// Коннектор Claude (MCP, Streamable HTTP). Вход — только Bearer-токен OAuth
// владельца (lib/mcp/oauth.ts). Без токена — 401 с адресом метаданных, по нему
// Claude сам запускает вход.
export const dynamic = 'force-dynamic'
export const maxDuration = 60

function unauthorized(req: NextRequest) {
  const meta = `${originOf(req)}/.well-known/oauth-protected-resource`
  return NextResponse.json(
    { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Unauthorized' } },
    { status: 401, headers: { 'WWW-Authenticate': `Bearer resource_metadata="${meta}"` } },
  )
}

export async function POST(req: NextRequest) {
  const auth = req.headers.get('authorization') ?? ''
  const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
  const who = token ? await verifyAccessToken(token) : null
  if (!who) return unauthorized(req)

  const body = await req.json().catch(() => undefined)
  if (body === undefined) {
    return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 })
  }
  const res = await handleBody(body, who)
  if (res.status === 202) return new NextResponse(null, { status: 202 })
  return NextResponse.json(res.json, { status: res.status })
}

// Серверных потоков нет — GET/DELETE не поддерживаем (разрешено спецификацией).
export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
}
export async function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
}
