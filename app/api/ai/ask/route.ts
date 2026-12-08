import { NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@/lib/supabase-server'
import { requireOwner } from '@/lib/apiAuth'
import { AI_MODELS } from '@/lib/aiModels'

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })

export async function POST(req: Request) {
  // Экрана, который его вызывает, нет — только владелец.
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { prompt, system } = await req.json() as { prompt: string; system?: string }

  const msg = await anthropic.messages.create({
    model: AI_MODELS.smart,
    max_tokens: 2048,
    system: system ?? 'Ты — эксперт по продажам компании MGlass (зеркала, лофт-перегородки, душевые). Отвечай кратко, по делу, на русском языке.',
    messages: [{ role: 'user', content: prompt }],
  })

  const text = msg.content[0].type === 'text' ? msg.content[0].text : ''
  return NextResponse.json({ text })
}
