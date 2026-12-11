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
  const res = await fetch(API + '/message', { method: 'POST', headers: headers(),
    body: JSON.stringify({ channelId, phone, chatType: 'max', text, crmMessageId }) })
  if (!res.ok) throw new Error('MAX не подтвердил отправку')
  const data = await res.json()
  if (typeof data.messageId !== 'string' || !data.messageId) throw new Error('Нет номера сообщения')
  return data.messageId as string
}
