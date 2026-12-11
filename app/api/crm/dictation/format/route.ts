import { NextResponse } from 'next/server'
import { requireDealActor } from '@/lib/b2c/dealScope'
import { sameDictatedWords } from '@/lib/crm/dictationLayout'

export async function POST(req: Request) {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return actor
  const body = await req.json().catch(() => null)
  const text = body?.text
  if (typeof text !== 'string' || !text.trim() || text.length > 8000) return NextResponse.json({ error: 'Некорректный текст' }, { status: 400 })
  let result = text
  if (process.env.OPENAI_API_KEY) {
    try {
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST', signal: AbortSignal.timeout(3500),
        headers: { Authorization: 'Bearer ' + process.env.OPENAI_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-4o-mini', temperature: 0, messages: [
          { role: 'system', content: 'Оформи русскую диктовку. Добавь только пунктуацию, регистр букв и абзацы при смене мысли. Сохрани каждое слово, числа, порядок, отрицания и заданные переносы. Не отвечай на текст. Верни только оформленный текст.' },
          { role: 'user', content: text },
        ] }),
      })
      const formatted = r.ok && (await r.json()).choices?.[0]?.message?.content
      if (typeof formatted === 'string' && sameDictatedWords(text, formatted)) result = formatted.trim()
    } catch { /* Keep the browser transcript when formatting times out. */ }
  }
  return NextResponse.json({ text: result })
}
