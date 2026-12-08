import { NextRequest, NextResponse } from 'next/server'
import { registerClient } from '@/lib/mcp/oauth'

// Динамическая регистрация клиента (RFC 7591). Публичная по стандарту, но
// redirect_uris ограничены колбэками Claude — код никуда больше не уйдёт.
export const dynamic = 'force-dynamic'
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'invalid_client_metadata' }, { status: 400 })
  try {
    const r = await registerClient(body)
    if ('error' in r) return NextResponse.json(r, { status: 400 })
    return NextResponse.json({
      ...r,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    }, { status: 201 })
  } catch (e) {
    return NextResponse.json({ error: 'server_error', error_description: (e as Error).message }, { status: 500 })
  }
}
