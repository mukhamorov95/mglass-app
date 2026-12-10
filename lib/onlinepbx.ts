// OnlinePBX (облачная АТС) — телефония M-Glass. Домен и ключ только из env,
// секрет в коде не хранится. Две задачи:
//   1) click-to-call из CRM (нужен API-ключ) — onlinePbxCall();
//   2) приём событий звонков и ссылок на записи — вебхук /api/onlinepbx/webhook,
//      ему API-ключ НЕ нужен (АТС сама шлёт события модулем «HTTP-запрос»).
// HTTP API OnlinePBX: авторизация по auth_key → выдаёт key_id + key, дальше
// запросы подписываются HMAC-SHA1 (заголовок x-pbx-authentication). База:
// https://api.onlinepbx.ru/{domain}/...

import { createHash, createHmac } from 'crypto'

const DOMAIN = process.env.ONLINEPBX_DOMAIN            // напр. pbx12210.onpbx.ru
const AUTH_KEY = process.env.ONLINEPBX_API_KEY         // auth_key (секрет)
const DEFAULT_EXT = process.env.ONLINEPBX_DEFAULT_EXT  // внутр. номер по умолчанию (Семён = 100)

const API_BASE = 'https://api.onlinepbx.ru'

export function isOnlinePbxConfigured(): boolean {
  return !!(DOMAIN && AUTH_KEY)
}

export function onlinePbxDefaultExt(): string | null {
  return DEFAULT_EXT ?? null
}

// Нормализация РФ-номера → 7XXXXXXXXXX (для набора). Для сопоставления с лидом
// сравниваем по последним 10 цифрам (digits10) — устойчиво к +7/8/скобкам.
export function normalizePhone(raw: string): string {
  let d = (raw || '').replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('8')) d = '7' + d.slice(1)
  else if (d.length === 10) d = '7' + d
  return d
}

export function digits10(raw: string): string {
  return (raw || '').replace(/\D/g, '').slice(-10)
}

type Session = { keyId: string; key: string }
let cached: { s: Session; exp: number } | null = null

// АТС время от времени отвечает на auth «Internal error. Try later» (07.12 — час подряд) или
// рвёт соединение. Это сбой на их стороне, а не неверный ключ: повторяем до двух раз с паузой,
// и только потом сдаёмся. Неверный ключ («auth_key» в тексте) не повторяем — бесполезно.
async function auth(): Promise<Session> {
  if (cached && cached.exp > Date.now()) return cached.s
  for (let attempt = 0; ; attempt++) {
    try { return await authOnce() } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (attempt >= 2 || /auth_key|invalid key|wrong key/i.test(msg)) throw e
      await new Promise(r => setTimeout(r, 1500 * (attempt + 1)))
    }
  }
}

async function authOnce(base = API_BASE): Promise<Session> {
  const res = await fetch(`${base}/${DOMAIN}/auth.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ auth_key: AUTH_KEY! }),
    signal: AbortSignal.timeout(10_000),
  })
  const j = (await res.json().catch(() => null)) as
    { status?: string; data?: { key_id?: string; key?: string }; comment?: string } | null
  const keyId = j?.data?.key_id
  const key = j?.data?.key
  if (!keyId || !key) throw new Error('OnlinePBX auth не удалась: ' + (j?.comment || `HTTP ${res.status}`))
  const s = { keyId, key }
  if (base === API_BASE) cached = { s, exp: Date.now() + 10 * 60 * 1000 }   // ключ живёт ~сессию, кэшируем 10 мин
  return s
}

// Подпись запроса (как в оф. PHP-клиенте OnlinePBX, схема Amazon-REST):
// строка = METHOD\nContent-MD5\nContent-Type\nDate\nURL\n (с завершающим \n),
// HMAC-SHA1 в BASE64, заголовок x-pbx-authentication: key_id:signature.
function signHeader(s: Session, method: string, path: string, contentType: string, contentMd5: string, date: string): string {
  const stringToSign = `${method}\n${contentMd5}\n${contentType}\n${date}\n${path}\n`
  const signature = createHmac('sha1', s.key).update(stringToSign).digest('base64')
  return `${s.keyId}:${signature}`
}

async function apiPost(path: string, params: Record<string, string>, base = API_BASE): Promise<Record<string, unknown>> {
  const s = await auth()
  const body = new URLSearchParams(params).toString()
  const contentType = 'application/x-www-form-urlencoded'
  const contentMd5 = createHash('md5').update(body).digest('hex')
  const date = new Date().toUTCString().replace('GMT', '+0000')   // RFC-2822 как date('r')
  const fullPath = `/${DOMAIN}${path}`

  const doFetch = (authValue: string) => fetch(`${base}${fullPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': contentType,
      'Content-MD5': contentMd5,
      'Date': date,
      'x-pbx-authentication': authValue,
    },
    body,
  })

  // Первичная схема — подписанный запрос. Если АТС ответит ошибкой авторизации
  // (часть кабинетов принимает простую пару key_id:key) — один ретрай простым
  // заголовком. Финально сверяем на первом реальном звонке после выдачи ключа.
  let res = await doFetch(signHeader(s, 'POST', fullPath, contentType, contentMd5, date))
  let j = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (String(j?.status ?? '') !== '1' && /auth/i.test(String(j?.comment ?? ''))) {
    cached = null
    const s2 = await auth()
    res = await doFetch(`${s2.keyId}:${s2.key}`)
    j = (await res.json().catch(() => ({}))) as Record<string, unknown>
  }
  return j
}

// Click-to-call: АТС звонит внутреннему номеру (менеджеру), затем набирает
// клиента и соединяет. from — внутренний (ext), to — номер клиента.
export async function onlinePbxCall(phone: string, ext: string): Promise<{ ok: boolean; body: Record<string, unknown> }> {
  if (!isOnlinePbxConfigured()) throw new Error('OnlinePBX не настроен (нет ONLINEPBX_DOMAIN / ONLINEPBX_API_KEY)')
  const to = normalizePhone(phone)
  // The documented HTTP API uses the issued key pair directly. Submit a call only once.
  const base = 'https://api2.onlinepbx.ru'
  const session = await authOnce(base)
  // Once dispatch begins a lost response cannot prove that the PBX rejected the call.
  let response: Response
  let body: Record<string, unknown>
  try {
    response = await fetch(`${base}/${DOMAIN}/call/now.json`, {
      method: 'POST',
      headers: { 'x-pbx-authentication': `${session.keyId}:${session.key}` },
      body: new URLSearchParams({ from: ext, to }),
      signal: AbortSignal.timeout(10_000),
    })
    body = await response.json()
    if (response.status >= 500 || !['0','1'].includes(String(body?.status))) throw new Error('Unconfirmed response')
  } catch (cause) {
    const error = new Error('Статус звонка уточняется по журналу АТС', { cause })
    error.name = 'PbxDeliveryUnknown'
    throw error
  }
  return { ok: String(body.status) === '1', body }
}

// История звонков АТС (mongo_history). Не больше недели за запрос — берём по неделям.
// Часть кабинетов отдаёт историю только с api2 — пробуем его, если основной хост отказал.
export async function onlinePbxHistory(from: number, to: number): Promise<Record<string, unknown>[]> {
  if (!isOnlinePbxConfigured()) throw new Error('OnlinePBX не настроен (нет ONLINEPBX_DOMAIN / ONLINEPBX_API_KEY)')
  const out: Record<string, unknown>[] = []
  for (let a = from; a < to; a += 7 * 86400) {
    const params = { start_stamp_from: String(a), start_stamp_to: String(Math.min(a + 7 * 86400, to) - 1) }
    let j = await apiPost('/mongo_history/search.json', params)
    if (String(j?.status ?? '') !== '1') {
      const alt = await apiPost('/mongo_history/search.json', params, 'https://api2.onlinepbx.ru').catch(() => null)
      if (alt && String(alt.status ?? '') === '1') j = alt
    }
    if (String(j?.status ?? '') !== '1') throw new Error(`OnlinePBX история: ${String(j?.comment ?? JSON.stringify(j).slice(0, 200))}`)
    if (Array.isArray(j.data)) out.push(...(j.data as Record<string, unknown>[]))
  }
  return out
}
