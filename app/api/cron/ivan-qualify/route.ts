import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { runAvitoManager } from '@/lib/ai-tools/avitoManagerRuntime'
import { loadBotKnowledge, recordKnowledgeGap } from '@/lib/knowledge/aiKnowledge'
import { priceRangeForDialog } from '@/lib/avito/priceRange'
import { quickCalc } from '@/lib/quickCalc'
import { scoreLead } from '@/lib/avito/scoreLead'
import { isShadowMode } from '@/lib/avito/shadow'
import { missingCore, needsRun, qualificationFlags, NEW_DAYS, MAX_PER_RUN } from '@/lib/crm/ivanQualify'
import { markAgentRun } from '@/lib/agentMemory'
import { contactHistory, clientContext } from '@/lib/crm/ivanContext'

export const maxDuration = 300

// Иван квалифицирует новые обращения «Входящих» в тени (решение владельца 09.12.2026:
// «пусть ничего пока не уходит»). Только чтение переписки и запись в ivan_qualifications:
// из этого крона не уходит ни одного сообщения клиенту и ни одного запроса в amoCRM.
// Выключатель — тот же, что у тени на переписках: ai_settings.ivan_shadow.

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  const svc = createServiceClient()
  if (!(await isShadowMode(svc))) return NextResponse.json({ ok: true, shadow: false })

  const since = new Date(Date.now() - NEW_DAYS * 86_400_000).toISOString()
  const { data: recent, error } = await svc.from('activities')
    .select('contact_id, occurred_at').eq('kind', 'message').eq('direction', 'in').not('text', 'is', null)
    .gte('occurred_at', since).order('occurred_at', { ascending: false }).limit(1000)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const lastIn = new Map<number, string>()
  for (const r of (recent ?? []) as { contact_id: number; occurred_at: string }[]) if (!lastIn.has(r.contact_id)) lastIn.set(r.contact_id, r.occurred_at)

  // Новые — у кого нет ни одного события раньше окна. По одному запросу на клиента:
  // общий запрос по списку упирался в лимит строк (у одного клиента сотни событий),
  // и старые клиенты проходили как новые (первый прогон 09.12).
  const ids = [...lastIn.keys()]
  const old = new Set<number>()
  for (let i = 0; i < ids.length; i += 20) {
    const part = ids.slice(i, i + 20)
    const res = await Promise.all(part.map(id => svc.from('activities').select('id').eq('contact_id', id).lt('occurred_at', since).limit(1)))
    for (let j = 0; j < part.length; j++) {
      if (res[j].error) return NextResponse.json({ error: res[j].error!.message }, { status: 500 })
      if ((res[j].data ?? []).length) old.add(part[j])
    }
  }
  const fresh = ids.filter(id => !old.has(id))

  const { data: done, error: previousError } = fresh.length
    ? await svc.from('ivan_qualifications').select('contact_id, based_on_at').in('contact_id', fresh)
    : { data: [], error: null }
  if (previousError) return NextResponse.json({ error: previousError.message }, { status: 500 })
  const based = new Map(((done ?? []) as { contact_id: number; based_on_at: string }[]).map(d => [d.contact_id, d.based_on_at]))
  const queue = fresh.filter(id => needsRun(lastIn.get(id)!, based.get(id) ?? null)).slice(0, MAX_PER_RUN)

  const stat = { newContacts: fresh.length, queued: queue.length, done: 0, errors: 0 }
  let knowledge: string | null = null
  for (const id of queue) {
    try {
      const history = await contactHistory(svc, id, lastIn.get(id))
      if (!history.some(m => m.from === 'client')) continue
      knowledge ??= await loadBotKnowledge(svc)
      const context = await clientContext(svc, id)
      const range = await priceRangeForDialog(history, {}, false, quickCalc)
      const turn = await runAvitoManager(history, {}, { knowledge, priceRange: range, context, shadowQualification: true })
      const clientText = history.filter(m => m.from === 'client').map(m => m.text).join('\n')
      const flags = qualificationFlags(turn.flags, turn.extracted, clientText)
      const sc = scoreLead(flags)
      const { error: w } = await svc.from('ivan_qualifications').upsert({
        contact_id: id, based_on_at: lastIn.get(id)!, messages_used: history.length,
        product: turn.extracted.product ?? null, sizes: turn.extracted.sizes ?? null,
        city: turn.extracted.city ?? null, phone: turn.extracted.phone ?? null,
        flags, heat: sc.heat, readiness: sc.readiness, core_done: sc.coreDone, core_total: sc.coreTotal,
        reason: sc.reason, missing: missingCore(flags), draft: turn.reply,
        needs_human: turn.needs_human, disqualified: sc.disqualified,
        model_score: turn.score, score_reason: turn.score_reason, updated_at: new Date().toISOString(),
      }).select('contact_id')
      if (w) throw new Error(w.message)
      if (turn.knowledge_gap) await recordKnowledgeGap(svc, { question: turn.knowledge_gap, source: 'ivan-qualify' })
      stat.done++
    } catch (e) {
      console.error('[ivan-qualify]', id, (e as Error).message)
      stat.errors++
    }
  }

  if (stat.done || stat.errors) {
    await markAgentRun('ivan', stat.errors ? 'warn' : 'info',
      `Квалификация новых обращений: ${stat.done}${stat.errors ? `, ошибок ${stat.errors}` : ''}`, { name: 'Иван' })
  }
  return NextResponse.json({ ok: !stat.errors, ...stat }, { status: stat.errors ? 500 : 200 })
}
