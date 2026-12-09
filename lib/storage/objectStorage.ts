import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

// Файлы приложения в Yandex Object Storage (решение владельца 09.12.2026). Только сервер: ключи из env.
// Бакет закрытый: в базе хранится не публичная ссылка, а ключ вида `yos:<путь>`,
// а наружу отдаётся подписанная ссылка на 6 часов (карточка сделки бывает открыта полдня) —
// только тому, кто прошёл проверку доступа.
const PREFIX = 'yos:'
const TTL_SEC = 6 * 60 * 60

function cfg() {
  const keyId = process.env.YC_S3_KEY_ID
  const secret = process.env.YC_S3_SECRET
  const bucket = process.env.YC_S3_BUCKET
  if (!keyId || !secret || !bucket) return null
  return { keyId, secret, bucket }
}

let client: S3Client | null = null
function s3() {
  const c = cfg()
  if (!c) throw new Error('Yandex Object Storage не настроен (YC_S3_KEY_ID / YC_S3_SECRET / YC_S3_BUCKET)')
  client ??= new S3Client({
    region: 'ru-central1',
    endpoint: 'https://storage.yandexcloud.net',
    credentials: { accessKeyId: c.keyId, secretAccessKey: c.secret },
  })
  return { client, bucket: c.bucket }
}

export const objectStorageEnabled = () => cfg() !== null
export const isObjectStorageRef = (url: string | null | undefined) => !!url && url.startsWith(PREFIX)

export async function putObject(key: string, body: Buffer, contentType: string): Promise<string> {
  const { client, bucket } = s3()
  await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }))
  return PREFIX + key
}

// Ссылка, которую можно открыть в браузере: для `yos:` — подписанная на 6 часов, остальное как есть.
export async function resolveFileUrl(url: string): Promise<string> {
  if (!isObjectStorageRef(url)) return url
  const { client, bucket } = s3()
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: url.slice(PREFIX.length) }), { expiresIn: TTL_SEC })
}

export async function deleteObject(url: string): Promise<void> {
  if (!isObjectStorageRef(url)) return
  const { client, bucket } = s3()
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: url.slice(PREFIX.length) }))
}

// Есть ли объект и какой он: размер и время записи. null — объекта нет.
export async function headObject(key: string): Promise<{ size: number; modified: string | null } | null> {
  const { client, bucket } = s3()
  try {
    const r = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
    return { size: Number(r.ContentLength ?? 0), modified: r.LastModified ? r.LastModified.toISOString() : null }
  } catch (e) {
    const code = (e as { name?: string; $metadata?: { httpStatusCode?: number } })
    if (code.name === 'NotFound' || code.$metadata?.httpStatusCode === 404) return null
    throw e
  }
}

export async function signedKeyUrl(key: string, ttlSec: number): Promise<string> {
  const { client, bucket } = s3()
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: ttlSec })
}
