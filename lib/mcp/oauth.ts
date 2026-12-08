// OAuth 2.1 для коннектора Claude (MCP). Сервер авторизации — само приложение:
// вход владельца через обычную сессию Supabase, PKCE S256 обязателен, токены
// непрозрачные, в базе только их sha256. Доступ — только владелец (admin/ceo),
// роль перепроверяется на каждом вызове MCP, так что смена роли гасит доступ сразу.

import { createHash, randomBytes } from 'node:crypto'
import { createServiceClient } from '@/lib/supabase-service'
import { isOwnerRole } from '@/lib/getRole'

export const ACCESS_TTL_SEC = 60 * 60              // 1 час
export const REFRESH_TTL_SEC = 90 * 24 * 60 * 60   // 90 дней, с ротацией
export const CODE_TTL_SEC = 10 * 60                // 10 минут, одноразовый

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url')

// Куда разрешено отдавать код: колбэки Claude (claude.ai / claude.com) и локальный
// колбэк Claude Code / Desktop. Чужой сайт код не получит, даже если сам
// зарегистрирует клиента.
export function isAllowedRedirectUri(uri: string): boolean {
  let u: URL
  try { u = new URL(uri) } catch { return false }
  if (u.hash || u.username || u.password) return false
  if (u.protocol === 'https:' && (u.hostname === 'claude.ai' || u.hostname === 'claude.com') && u.pathname === '/api/mcp/auth_callback') return true
  if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true
  return false
}

// PKCE S256: base64url(sha256(verifier)) === challenge.
export function pkceOk(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false
  return createHash('sha256').update(verifier).digest('base64url') === challenge
}

const db = () => createServiceClient()

export async function registerClient(p: { client_name?: unknown; redirect_uris?: unknown }) {
  const uris = Array.isArray(p.redirect_uris) ? p.redirect_uris.filter((u): u is string => typeof u === 'string') : []
  if (!uris.length) return { error: 'invalid_redirect_uri', error_description: 'redirect_uris обязателен' } as const
  const bad = uris.find(u => !isAllowedRedirectUri(u))
  if (bad) return { error: 'invalid_redirect_uri', error_description: `Адрес возврата не разрешён: ${bad}` } as const
  const client_id = `mcp_${randomToken(18)}`
  const client_name = typeof p.client_name === 'string' ? p.client_name.slice(0, 200) : null
  const { error } = await db().from('mcp_oauth_clients').insert({ client_id, client_name, redirect_uris: uris })
  if (error) throw new Error(error.message)
  return { client_id, client_name, redirect_uris: uris }
}

export async function getClient(clientId: string) {
  const { data } = await db().from('mcp_oauth_clients').select('client_id, client_name, redirect_uris').eq('client_id', clientId).maybeSingle()
  return data as { client_id: string; client_name: string | null; redirect_uris: string[] } | null
}

export type AuthorizeParams = {
  client_id: string
  redirect_uri: string
  code_challenge: string
  state: string | null
  resource: string | null
}

// Проверка параметров /authorize. Ошибка до проверки redirect_uri — показываем
// на странице, а не редиректим (иначе открытый редирект).
export async function validateAuthorize(sp: URLSearchParams | Record<string, string | undefined>): Promise<{ ok: true; params: AuthorizeParams; clientName: string | null } | { ok: false; error: string }> {
  const get = (k: string) => (sp instanceof URLSearchParams ? sp.get(k) : sp[k]) ?? null
  const client_id = get('client_id')
  const redirect_uri = get('redirect_uri')
  if (!client_id || !redirect_uri) return { ok: false, error: 'Нет client_id или redirect_uri' }
  if (get('response_type') !== 'code') return { ok: false, error: 'Поддерживается только response_type=code' }
  const client = await getClient(client_id)
  if (!client) return { ok: false, error: 'Неизвестный клиент — добавьте коннектор в Claude заново' }
  if (!client.redirect_uris.includes(redirect_uri) || !isAllowedRedirectUri(redirect_uri)) return { ok: false, error: 'Адрес возврата не совпадает с зарегистрированным' }
  const code_challenge = get('code_challenge')
  if (!code_challenge || get('code_challenge_method') !== 'S256') return { ok: false, error: 'Нужен PKCE (S256)' }
  return { ok: true, clientName: client.client_name, params: { client_id, redirect_uri, code_challenge, state: get('state'), resource: get('resource') } }
}

export async function issueCode(p: AuthorizeParams, userId: string): Promise<string> {
  const code = randomToken(32)
  const { error } = await db().from('mcp_oauth_codes').insert({
    code_hash: sha256(code), client_id: p.client_id, user_id: userId, redirect_uri: p.redirect_uri,
    code_challenge: p.code_challenge, resource: p.resource,
    expires_at: new Date(Date.now() + CODE_TTL_SEC * 1000).toISOString(),
  })
  if (error) throw new Error(error.message)
  return code
}

export async function isOwnerUser(userId: string): Promise<boolean> {
  const { data } = await db().from('users').select('role').eq('id', userId).maybeSingle()
  return isOwnerRole((data as { role?: string } | null)?.role)
}

type TokenPair = { access_token: string; refresh_token: string; token_type: 'Bearer'; expires_in: number; scope: string }

async function mintTokens(clientId: string, userId: string): Promise<TokenPair> {
  const access = randomToken(32), refresh = randomToken(32)
  const now = Date.now()
  const { error } = await db().from('mcp_oauth_tokens').insert({
    access_hash: sha256(access), refresh_hash: sha256(refresh), client_id: clientId, user_id: userId,
    access_expires_at: new Date(now + ACCESS_TTL_SEC * 1000).toISOString(),
    refresh_expires_at: new Date(now + REFRESH_TTL_SEC * 1000).toISOString(),
  })
  if (error) throw new Error(error.message)
  return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: ACCESS_TTL_SEC, scope: 'mglass' }
}

export type TokenError = { error: string; error_description?: string }

export async function exchangeCode(p: { code: string; client_id: string; redirect_uri: string; code_verifier: string }): Promise<TokenPair | TokenError> {
  const hash = sha256(p.code)
  // Одноразовость: помечаем использованным атомарно, второй обмен того же кода не пройдёт.
  const { data, error } = await db().from('mcp_oauth_codes')
    .update({ used_at: new Date().toISOString() })
    .eq('code_hash', hash).is('used_at', null)
    .select('client_id, user_id, redirect_uri, code_challenge, expires_at').maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return { error: 'invalid_grant', error_description: 'Код не найден или уже использован' }
  const row = data as { client_id: string; user_id: string; redirect_uri: string; code_challenge: string; expires_at: string }
  if (new Date(row.expires_at).getTime() < Date.now()) return { error: 'invalid_grant', error_description: 'Код истёк' }
  if (row.client_id !== p.client_id || row.redirect_uri !== p.redirect_uri) return { error: 'invalid_grant', error_description: 'Код выдан другому клиенту' }
  if (!pkceOk(p.code_verifier, row.code_challenge)) return { error: 'invalid_grant', error_description: 'PKCE не сошёлся' }
  if (!(await isOwnerUser(row.user_id))) return { error: 'access_denied', error_description: 'Доступ только владельцу' }
  return mintTokens(row.client_id, row.user_id)
}

export async function refreshTokens(p: { refresh_token: string; client_id: string | null }): Promise<TokenPair | TokenError> {
  const hash = sha256(p.refresh_token)
  // Ротация: старая пара гасится тем же запросом, что находит её.
  const { data, error } = await db().from('mcp_oauth_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('refresh_hash', hash).is('revoked_at', null)
    .select('client_id, user_id, refresh_expires_at').maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return { error: 'invalid_grant', error_description: 'Refresh-токен недействителен' }
  const row = data as { client_id: string; user_id: string; refresh_expires_at: string | null }
  if (p.client_id && p.client_id !== row.client_id) return { error: 'invalid_grant', error_description: 'Токен другого клиента' }
  if (!row.refresh_expires_at || new Date(row.refresh_expires_at).getTime() < Date.now()) return { error: 'invalid_grant', error_description: 'Refresh-токен истёк' }
  if (!(await isOwnerUser(row.user_id))) return { error: 'access_denied', error_description: 'Доступ только владельцу' }
  return mintTokens(row.client_id, row.user_id)
}

export type McpPrincipal = { userId: string; clientId: string; name: string | null }

// Проверка Bearer-токена на каждом вызове MCP: жив, не отозван, человек всё ещё владелец.
export async function verifyAccessToken(token: string): Promise<McpPrincipal | null> {
  if (!token || token.length > 200) return null
  const { data } = await db().from('mcp_oauth_tokens')
    .select('id, client_id, user_id, access_expires_at, revoked_at')
    .eq('access_hash', sha256(token)).maybeSingle()
  const row = data as { id: number; client_id: string; user_id: string; access_expires_at: string; revoked_at: string | null } | null
  if (!row || row.revoked_at || new Date(row.access_expires_at).getTime() < Date.now()) return null
  const { data: u } = await db().from('users').select('role, name').eq('id', row.user_id).maybeSingle()
  const user = u as { role?: string; name?: string | null } | null
  if (!isOwnerRole(user?.role)) return null
  void db().from('mcp_oauth_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', row.id).then(() => {}, () => {})
  return { userId: row.user_id, clientId: row.client_id, name: user?.name ?? null }
}

// Адреса метаданных. Origin берём из запроса: Vercel отдаёт настоящий хост,
// а поддельный Host меняет ответ только тому, кто его подделал.
export function originOf(req: Request): string {
  const u = new URL(req.url)
  const proto = req.headers.get('x-forwarded-proto') ?? u.protocol.replace(':', '')
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? u.host
  return `${proto}://${host}`
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: `${origin}/api/mcp`,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    scopes_supported: ['mglass'],
    resource_name: 'M-Glass App',
  }
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/mcp/authorize`,
    token_endpoint: `${origin}/api/mcp/oauth/token`,
    registration_endpoint: `${origin}/api/mcp/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['mglass'],
  }
}
