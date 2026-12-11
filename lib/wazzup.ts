const API = 'https://api.wazzup24.com/v3'
const KEY = process.env.WAZZUP_API_KEY!

function headers() {
  return { 'Authorization': `Bearer ${KEY}`, 'Content-Type': 'application/json' }
}

export async function sendMessage(channelId: string, chatId: string, chatType: string, text: string) {
  const res = await fetch(`${API}/message`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ channelId, chatId, chatType, text }),
  })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Wazzup send error ${res.status}: ${err}`)
  }
  return res.json()
}

export async function setWebhook(url: string) {
  const res = await fetch(`${API}/webhooks`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({ webhooksUri: url, subscriptions: ['messages'] }),
  })
  return res.json()
}

export async function getChannels() {
  const res = await fetch(`${API}/channels`, { headers: headers() })
  return res.json()
}

export function maxPhone(value: string) {
  if (!/^[+\d\s()-]+$/.test(value)) return ''
  const digits = value.replace(/\D/g, '')
  if (digits.length === 10 && !value.startsWith('+')) return '7' + digits
  if (/^8\d{10}$/.test(digits) && !value.startsWith('+')) return '7' + digits.slice(1)
  return /^[1-9]\d{10,14}$/.test(digits) ? digits : ''
}

export async function activeMaxChannel(): Promise<string> {
  const channels = await getChannels()
  const active = Array.isArray(channels) ? channels.filter(c => c.transport === 'max' && c.state === 'active' && c.channelId) : []
  if (active.length !== 1) throw new Error('Проверьте подключение канала MAX в Wazzup')
  return active[0].channelId
}

export async function submitMax(channelId: string, phone: string, text: string, crmMessageId: string) {
  return submitByPhone(channelId, 'max', phone, text, crmMessageId)
}

export async function submitByPhone(channelId: string, chatType: PersonalMessenger, phone: string, text: string, crmMessageId: string) {
  const recipient = chatType === 'whatsapp' ? { chatId: phone } : { phone }
  const res = await fetch(API + '/message', { method: 'POST', headers: headers(),
    body: JSON.stringify({ channelId, ...recipient, chatType, text, crmMessageId }) })
  if (!res.ok) throw new Error('Wazzup не подтвердил отправку')
  const data = await res.json()
  if (typeof data.messageId !== 'string' || !data.messageId) throw new Error('Нет номера сообщения')
  return data.messageId as string
}

export type PersonalMessenger = 'whatsapp' | 'telegram' | 'max'

export function personalSender(userId: string): string | null {
  const [ownerId, phone] = (process.env.CRM_PERSONAL_SENDER || '').trim().split(':')
  return ownerId === userId && /^\d{11}$/.test(phone) ? phone : null
}

export function personalChannels(rows: unknown, phone: string) {
  const result: Partial<Record<PersonalMessenger, string>> = {}
  if (!Array.isArray(rows)) return result
  for (const messenger of ['whatsapp', 'telegram', 'max'] as const) {
    const transport = messenger === 'telegram' ? 'tgapi' : messenger
    const matches = rows.filter(c => c.transport === transport && c.state === 'active' &&
      String(c.plainId) === phone && typeof c.channelId === 'string' && c.channelId)
    if (matches.length === 1) result[messenger] = matches[0].channelId
  }
  return result
}
