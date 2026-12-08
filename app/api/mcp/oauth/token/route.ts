import { NextRequest, NextResponse } from 'next/server'
import { exchangeCode, refreshTokens } from '@/lib/mcp/oauth'

// Токен-эндпоинт: authorization_code (+PKCE) и refresh_token (с ротацией).
export const dynamic = 'force-dynamic'

async function readForm(req: NextRequest): Promise<Record<string, string>> {
  const ct = req.headers.get('content-type') ?? ''
  if (ct.includes('application/json')) {
    const j = await req.json().catch(() => ({})) as Record<string, unknown>
    return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, String(v ?? '')]))
  }
  const text = await req.text()
  return Object.fromEntries(new URLSearchParams(text))
}

const noStore = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }

export async function POST(req: NextRequest) {
  const f = await readForm(req)
  try {
    let r
    if (f.grant_type === 'authorization_code') {
      if (!f.code || !f.client_id || !f.redirect_uri || !f.code_verifier) {
        return NextResponse.json({ error: 'invalid_request', error_description: 'Нужны code, client_id, redirect_uri, code_verifier' }, { status: 400, headers: noStore })
      }
      r = await exchangeCode({ code: f.code, client_id: f.client_id, redirect_uri: f.redirect_uri, code_verifier: f.code_verifier })
    } else if (f.grant_type === 'refresh_token') {
      if (!f.refresh_token) return NextResponse.json({ error: 'invalid_request' }, { status: 400, headers: noStore })
      r = await refreshTokens({ refresh_token: f.refresh_token, client_id: f.client_id || null })
    } else {
      return NextResponse.json({ error: 'unsupported_grant_type' }, { status: 400, headers: noStore })
    }
    return NextResponse.json(r, { status: 'error' in r ? 400 : 200, headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: 'server_error', error_description: (e as Error).message }, { status: 500, headers: noStore })
  }
}
