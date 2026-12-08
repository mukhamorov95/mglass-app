import { NextRequest, NextResponse } from 'next/server'
import { authorizationServerMetadata, originOf } from '@/lib/mcp/oauth'

// /.well-known/oauth-authorization-server (RFC 8414) — rewrite из next.config.ts.
export const dynamic = 'force-dynamic'
export async function GET(req: NextRequest) {
  return NextResponse.json(authorizationServerMetadata(originOf(req)), { headers: { 'Access-Control-Allow-Origin': '*' } })
}
