import { NextRequest, NextResponse } from 'next/server'
import { originOf, protectedResourceMetadata } from '@/lib/mcp/oauth'

// /.well-known/oauth-protected-resource (RFC 9728) — rewrite из next.config.ts.
export const dynamic = 'force-dynamic'
export async function GET(req: NextRequest) {
  return NextResponse.json(protectedResourceMetadata(originOf(req)), { headers: { 'Access-Control-Allow-Origin': '*' } })
}
