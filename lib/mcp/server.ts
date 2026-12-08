// MCP по Streamable HTTP без сессий: каждый POST — один JSON-RPC запрос (или пачка),
// ответ — обычный JSON. Этого хватает claude.ai: стриминг и серверные уведомления
// коннектору не нужны. Каждый tools/call пишется в mcp_audit_log.

import { createServiceClient } from '@/lib/supabase-service'
import { TOOLS, TOOL_BY_NAME, ToolInputError } from './tools'
import type { McpPrincipal } from './oauth'

export const SUPPORTED_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
export const SERVER_INFO = { name: 'mglass-app', title: 'M-Glass App', version: '1.0.0' }

const INSTRUCTIONS = [
  'Коннектор к внутренней системе M-Glass (зеркала, душевые, перегородки): монтажи, замеры, заказы, рейтинги бригад и замерщиков, фоновые AI-агенты, очередь задач владельца.',
  'Начинай с get_overview. Даты — по Москве, формат YYYY-MM-DD.',
  'Действия (create_*, mark_installation, run_agent) меняют живые данные: перед ними коротко подтверди с владельцем, что именно создаёшь.',
  'Удаления нет. AmoCRM коннектор не трогает.',
].join(' ')

type JsonRpcReq = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }
type JsonRpcRes = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } }

const ok = (id: JsonRpcReq['id'], result: unknown): JsonRpcRes => ({ jsonrpc: '2.0', id: id ?? null, result })
const fail = (id: JsonRpcReq['id'], code: number, message: string): JsonRpcRes => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })

// Аргументы в журнале: длинные строки обрезаем, телефоны — как есть (журнал только для сервера).
function auditArgs(args: unknown): unknown {
  try {
    const s = JSON.stringify(args ?? {})
    return s.length > 4000 ? { truncated: s.slice(0, 4000) } : JSON.parse(s)
  } catch { return null }
}

async function audit(who: McpPrincipal, method: string, tool: string | null, args: unknown, okFlag: boolean, error: string | null, ms: number) {
  try {
    await createServiceClient().from('mcp_audit_log').insert({
      user_id: who.userId, client_id: who.clientId, method, tool, args: auditArgs(args), ok: okFlag, error, ms,
    })
  } catch { /* журнал не должен ронять вызов */ }
}

export async function handleOne(req: JsonRpcReq, who: McpPrincipal): Promise<JsonRpcRes | null> {
  if (!req || typeof req !== 'object' || typeof req.method !== 'string') return fail(req?.id, -32600, 'Invalid Request')
  const isNotification = req.id === undefined
  const { method, params } = req

  if (method.startsWith('notifications/')) return null
  switch (method) {
    case 'initialize': {
      const asked = typeof params?.protocolVersion === 'string' ? params.protocolVersion : ''
      const protocolVersion = SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0]
      await audit(who, method, null, { clientInfo: params?.clientInfo, protocolVersion: asked }, true, null, 0)
      return ok(req.id, { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS })
    }
    case 'ping':
      return ok(req.id, {})
    case 'tools/list':
      return ok(req.id, {
        tools: TOOLS.map(t => ({
          name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema,
          annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: false, idempotentHint: t.readOnly, openWorldHint: false },
        })),
      })
    case 'resources/list': return ok(req.id, { resources: [] })
    case 'prompts/list': return ok(req.id, { prompts: [] })
    case 'tools/call': {
      const name = typeof params?.name === 'string' ? params.name : ''
      const tool = TOOL_BY_NAME.get(name)
      if (!tool) return fail(req.id, -32602, `Unknown tool: ${name}`)
      const args = (params?.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<string, unknown>
      const t0 = Date.now()
      try {
        const raw = await tool.run(args, who)
        await audit(who, method, name, args, true, null, Date.now() - t0)
        // Картинки (эскизы) — отдельными блоками image, в JSON их не дублируем.
        const { _images, ...out } = (raw && typeof raw === 'object' ? raw : { result: raw }) as { _images?: { data: string; mimeType: string }[] } & Record<string, unknown>
        const content: unknown[] = [{ type: 'text', text: JSON.stringify(out, null, 1) }]
        for (const img of _images ?? []) content.push({ type: 'image', data: img.data, mimeType: img.mimeType })
        return ok(req.id, { content, structuredContent: out, isError: false })
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        await audit(who, method, name, args, false, msg, Date.now() - t0)
        const text = e instanceof ToolInputError ? msg : `Ошибка: ${msg}`
        return ok(req.id, { content: [{ type: 'text', text }], isError: true })
      }
    }
    default:
      return isNotification ? null : fail(req.id, -32601, `Method not found: ${method}`)
  }
}

export async function handleBody(body: unknown, who: McpPrincipal): Promise<{ status: number; json?: unknown }> {
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(r => handleOne(r as JsonRpcReq, who)))).filter(Boolean)
    return out.length ? { status: 200, json: out } : { status: 202 }
  }
  const res = await handleOne(body as JsonRpcReq, who)
  return res ? { status: 200, json: res } : { status: 202 }
}
