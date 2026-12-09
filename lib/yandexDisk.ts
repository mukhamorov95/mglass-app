import 'server-only'

// Яндекс Диск с сервера: ссылка на скачивание и загрузка файла. Токен — YANDEX_DISK_TOKEN
// в переменных Vercel; без него функции возвращают null, и вызывающий честно говорит
// «нет токена Диска», а не падает. Тот же API, что scripts/montage/disk.mjs (с Mac).
const API = 'https://cloud-api.yandex.net/v1/disk'

export const diskToken = () => process.env.YANDEX_DISK_TOKEN?.trim() || null

async function call(url: string, token: string, init: RequestInit = {}) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { ...init, headers: { Authorization: `OAuth ${token}`, ...(init.headers ?? {}) } })
    if (res.status === 429 || res.status >= 500) {
      await new Promise(r => setTimeout(r, 800 * 2 ** attempt))
      continue
    }
    return res
  }
  throw new Error('Яндекс Диск не отвечает')
}

/** Временная ссылка на скачивание файла (живёт несколько часов). */
export async function diskDownloadHref(path: string): Promise<string | null> {
  const token = diskToken()
  if (!token) return null
  const res = await call(`${API}/resources/download?path=${encodeURIComponent(path)}`, token)
  if (!res.ok) throw new Error(`Диск: файл ${path} не отдан (${res.status})`)
  const json = await res.json() as { href?: string }
  return json.href ?? null
}

async function ensureFolder(token: string, folder: string) {
  const parts = folder.replace(/^disk:\/?/, '').split('/').filter(Boolean)
  let acc = 'disk:'
  for (const part of parts) {
    acc += '/' + part
    const res = await call(`${API}/resources?path=${encodeURIComponent(acc)}`, token, { method: 'PUT' })
    if (res.status !== 201 && res.status !== 409) throw new Error(`Диск: не создалась папка ${acc} (${res.status})`)
  }
}

/** Загрузить файл. Возвращает false, если токена нет. */
export async function diskUpload(path: string, body: Buffer): Promise<boolean> {
  const token = diskToken()
  if (!token) return false
  await ensureFolder(token, path.slice(0, path.lastIndexOf('/')))
  const res = await call(`${API}/resources/upload?path=${encodeURIComponent(path)}&overwrite=true`, token)
  const json = await res.json().catch(() => null) as { href?: string } | null
  if (!res.ok || !json?.href) throw new Error(`Диск: не выдана ссылка на загрузку (${res.status})`)
  const put = await fetch(json.href, { method: 'PUT', body: new Uint8Array(body) })
  if (put.status !== 201 && put.status !== 202) throw new Error(`Диск: файл не загрузился (${put.status})`)
  return true
}
