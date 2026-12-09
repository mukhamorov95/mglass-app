import { NextResponse } from 'next/server'
import { requireOwner } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'
import { HOW_TO_USE, SKILLS, smetchikProgress } from '@/lib/smeta/level'
import { loadSmetchikMetrics } from '@/lib/smeta/progressServer'

export const dynamic = 'force-dynamic'

// Уровень, навыки и «как вызвать» агента. Пока есть только у сметчика. Только владелец.
export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard
  const { key } = await params
  if (key !== 'smetchik') return NextResponse.json({ ok: false, error: 'Уровни пока есть только у сметчика' }, { status: 404 })
  const metrics = await loadSmetchikMetrics(createServiceClient())
  return NextResponse.json({ ok: true, metrics, progress: smetchikProgress(metrics), skills: SKILLS, howToUse: HOW_TO_USE })
}
