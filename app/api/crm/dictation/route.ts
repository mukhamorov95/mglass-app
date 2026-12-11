import { NextResponse } from 'next/server'
import { requireDealActor } from '@/lib/b2c/dealScope'
import { transcribeRu } from '@/lib/transcribe'

export async function POST(req: Request) {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return actor
  const form = await req.formData().catch(() => null)
  const audio = form?.get('audio')
  if (!(audio instanceof File) || !audio.size || audio.size > 4_000_000 ||
      !/^audio\/(webm|mp4|ogg)(;|$)/i.test(audio.type)) {
    return NextResponse.json({ error: 'Нужна запись до 4 МБ' }, { status: 400 })
  }
  const format = audio.type.split(';')[0].split('/')[1].toLowerCase()
  const result = await transcribeRu(audio, 'dictation.' + (format === 'mp4' ? 'm4a' : format))
  if (!result.ok) return NextResponse.json({ error: result.message }, { status: result.status })
  return NextResponse.json({ text: result.text }, { headers: { 'Cache-Control': 'no-store' } })
}
