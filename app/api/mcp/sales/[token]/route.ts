import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { handleRpc, tokenOk } from '@/lib/knowledge/salesMcp'

// Коннектор базы продаж для claude.ai (MCP, Streamable HTTP, без сессий).
// Адрес: https://<домен>/api/mcp/sales/<SALES_MCP_TOKEN>. Токен — в переменной
// окружения; без неё коннектор выключен.

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!tokenOk(token, process.env.SALES_MCP_TOKEN)) return new NextResponse('Not found', { status: 404 })

  const body = await req.json().catch(() => null) as unknown
  if (!body) return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 })
  const db = createServiceClient({ actor: 'sales-mcp' })
  const batch = Array.isArray(body) ? body : [body]
  const out = (await Promise.all(batch.map(m => handleRpc(db, m as never)))).filter(Boolean)
  if (!out.length) return new NextResponse(null, { status: 202 })
  return NextResponse.json(Array.isArray(body) ? out : out[0])
}

// Поток событий сервер→клиент не нужен: инструменты отвечают сразу.
export async function GET() {
  return new NextResponse('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } })
}

export async function DELETE() {
  return new NextResponse(null, { status: 405 })
}
