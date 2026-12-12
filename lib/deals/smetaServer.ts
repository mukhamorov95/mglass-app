import { documentNumber } from '@/lib/documents/documentNumber'
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadSmetaRates } from '@/lib/smeta'
import { resolveFileUrl } from '@/lib/storage/objectStorage'
import { answerLesson, GAP_SOURCE_ANSWER, GAP_SOURCE_KP, kpCorrections, kpLesson, kpLessonPrefix, proposeSmetaRule } from '@/lib/smeta/knowledge'
import { briefMissing, kpContentFromSmeta, priceDealLines, SmetaInputError, type DealBrief, type SmetaLineInput } from './smetaHandoff'

// Серверная часть передачи сделки сметчику. Только сервис-клиент; кто что видит —
// решают роут /api/deals/[id]/smeta и коннектор Claude (там только admin/ceo).

const num = (v: unknown) => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)

export async function loadDealBrief(svc: SupabaseClient, dealId: number): Promise<DealBrief | null> {
  const { data: deal } = await svc.from('deals')
    .select('id, client_name, phone, address, product, stage, source, manager_id, price, created_at')
    .eq('id', dealId).maybeSingle()
  if (!deal) return null
  const d = deal as Record<string, unknown>
  const [mgr, measures, files, calcs, notes, site, kps, contracts] = await Promise.all([
    d.manager_id ? svc.from('users').select('name').eq('id', d.manager_id as string).maybeSingle() : Promise.resolve({ data: null }),
    svc.from('measure_requests').select('status, scheduled_at, scope, result_note, measurer_name, photos').eq('deal_id', dealId).order('created_at', { ascending: false }).limit(10),
    svc.from('deal_files').select('name, url, kind').eq('deal_id', dealId).order('created_at', { ascending: false }).limit(30),
    svc.from('calculations').select('id, product_type, final_price, input_data').eq('deal_id', dealId).order('created_at', { ascending: true }).limit(20),
    svc.from('deal_notes').select('text, author_name, created_at').eq('deal_id', dealId).order('created_at', { ascending: false }).limit(15),
    svc.from('site_leads').select('config').eq('deal_id', dealId).order('created_at', { ascending: false }).limit(5),
    svc.from('commercial_proposals').select('id, number, total').eq('deal_id', dealId).order('created_at', { ascending: false }),
    svc.from('contracts').select('id, number, total').eq('deal_id', dealId).order('created_at', { ascending: false }),
  ])
  type Row = Record<string, unknown>
  const rows = (r: { data: unknown }) => (Array.isArray(r.data) ? r.data as Row[] : [])
  return {
    deal: {
      id: dealId, client_name: (d.client_name as string) ?? null, phone: (d.phone as string) ?? null,
      address: (d.address as string) ?? null, product: (d.product as string) ?? null, stage: (d.stage as string) ?? null,
      source: (d.source as string) ?? null, manager: ((mgr.data as Row | null)?.name as string) ?? null,
      price: num(d.price), created_at: String(d.created_at),
    },
    measures: rows(measures).map(m => ({
      status: String(m.status), scheduled_at: (m.scheduled_at as string) ?? null, scope: (m.scope as string) ?? null,
      result_note: (m.result_note as string) ?? null, measurer: (m.measurer_name as string) ?? null,
      photos: Array.isArray(m.photos) ? (m.photos as string[]) : [],
    })),
    files: await Promise.all(rows(files).map(async f => ({ name: (f.name as string) ?? null, url: await resolveFileUrl(String(f.url)), kind: String(f.kind ?? '') }))),
    calculations: rows(calcs).map(c => ({
      id: Number(c.id), product_type: String(c.product_type), final_price: num(c.final_price),
      input: (c.input_data && typeof c.input_data === 'object') ? c.input_data as Record<string, unknown> : null,
    })),
    notes: rows(notes).map(n => ({ text: String(n.text), at: String(n.created_at), author: (n.author_name as string) ?? null })),
    site_configs: rows(site).map(s => s.config).filter((c): c is Record<string, unknown> => !!c && typeof c === 'object'),
    documents: {
      kps: rows(kps).map(k => ({ id: Number(k.id), number: String(k.number), total: num(k.total) })),
      contracts: rows(contracts).map(k => ({ id: Number(k.id), number: String(k.number), total: num(k.total) })),
    },
  }
}

export const ESTIMATE_COLS = 'id, deal_id, status, request_note, requested_by_name, missing, questions, lines, items, cost, price_target, price_min, margin_target, margin_min, rates_as_of, estimate_note, estimated_by, estimated_at, kp_id, created_at, updated_at, agent_fired_at, agent_run_at, agent_error'

// «Передать сметчику»: снимок пакета и проверка агента продаж. Повторная заявка,
// пока прежняя ждёт, не плодит дубль — обновляет пакет.
export async function requestSmeta(svc: SupabaseClient, dealId: number, who: { id: string | null; name: string | null }, note: string | null, requestKey: string | null = null) {
  const brief = await loadDealBrief(svc, dealId)
  if (!brief) throw new SmetaInputError('Сделка не найдена')
  const missing = briefMissing(brief, note)
  const { data, error } = await svc.rpc('enqueue_deal_estimate', {
    p_deal: dealId, p_key: requestKey, p_row: { brief, missing, request_note: note, requested_by: who.id, requested_by_name: who.name },
  }).select(ESTIMATE_COLS).single()
  if (error) throw new Error(error.message)
  return { estimate: data, missing, brief }
}

export type ItemMeta = Record<string, { desc?: string; dimensions?: string; qty?: number }>

// Смета сметчика по сделке: цена кодом от ИП, запись в заявку, по желанию — черновик КП.
export async function saveDealSmeta(svc: SupabaseClient, dealId: number, input: {
  lines: SmetaLineInput[]; meta?: ItemMeta; note?: string | null; makeKp?: boolean; by: string
  claim?: { id: number; at: string }
  kpManager?: { id: string | null; name: string | null }
}) {
  const { rates, missing: ratesMissing } = await loadSmetaRates(svc, 'ip')
  const smeta = priceDealLines(input.lines, rates, input.meta ?? {})
  const { estimate: _est, ...out } = smeta
  const missing = [...out.missing, ...ratesMissing.map(k => `ставка ${k} — заводская`)]

  const { data: deal } = await svc.from('deals').select('id, client_name, phone, address, manager_id').eq('id', dealId).maybeSingle()
  if (!deal) throw new SmetaInputError('Сделка не найдена')
  const d = deal as { client_name: string | null; phone: string | null; address: string | null; manager_id: string | null }

  // Заявка, которую закрываем: ждущая; если её нет — новая (смету можно дать и без заявки).
  const { data: open } = await svc.from('deal_estimates').select('id').eq('deal_id', dealId).in('status', ['requested', 'questions'])
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  let estimateId = input.claim?.id ?? (open as { id: number } | null)?.id ?? null
  if (!estimateId) {
    const brief = await loadDealBrief(svc, dealId)
    const ins = await svc.from('deal_estimates').insert({ deal_id: dealId, status: 'requested', brief: brief ?? {}, missing: brief ? briefMissing(brief) : [] }).select('id').single()
    if (ins.error) throw new Error(ins.error.message)
    estimateId = (ins.data as { id: number }).id
  }

  let proposal: Record<string, unknown> | null = null
  if (input.makeKp) {
    const number = await documentNumber(svc, 'next_cp_number')
    if (!number) throw new Error('Не удалось получить номер КП. Повторите сохранение.')
    const content = { ...kpContentFromSmeta(out, { name: d.client_name, phone: d.phone, address: d.address }), number }
    let mgrName = input.kpManager?.name ?? null
    const mgrId = input.kpManager?.id ?? d.manager_id
    if (!mgrName && mgrId) {
      const { data: u } = await svc.from('users').select('name').eq('id', mgrId).maybeSingle()
      mgrName = (u as { name: string | null } | null)?.name ?? null
    }
    proposal = {
      number, client_name: content.client_name || null, items: content.items,
      subtotal: out.priceTarget, total: out.priceTarget, content, photos: [],
      // КП ведёт менеджер сделки: он проверяет черновик и отправляет клиенту.
      manager_id: mgrId, manager_name: mgrName, status: 'draft', deal_id: dealId,
    }
  }

  const { data: saved, error } = await svc.rpc('finish_deal_estimate', {
    p_id: estimateId, p_deal: dealId, p_claim: input.claim?.at ?? null, p_kp: proposal,
    p_result: {
    lines: out.lines, items: out.items, cost: out.cost, price_target: out.priceTarget, price_min: out.priceMin,
    margin_target: out.targetPct, margin_min: out.minPct, rates_as_of: out.ratesAsOf,
    estimate_note: input.note ?? null, estimated_by: input.by, estimated_at: new Date().toISOString(),
    },
  }).select(ESTIMATE_COLS).single()
  if (error) throw new Error(error.message)
  // The intake "missing" list is not the final calculation. Only a complete result may be sent.
  if (!missing.length && saved?.estimated_at && saved?.price_target > 0) {
    const marked = await svc.from('avito_estimate_ready').upsert({
      estimate_id:saved.id, estimated_at:saved.estimated_at, amount:saved.price_target,
    })
    if (marked.error) console.error('[avito] sales confirmation failed',saved.id)
  }
  const kp = proposal ? { id: Number((saved as { kp_id: number }).kp_id), number: String(proposal.number) } : null
  return { estimate: saved, smeta: { ...out, missing }, kp }
}

// Очередь сметчика: заявки, которые ждут сметы.
export async function smetaQueue(svc: SupabaseClient, limit = 20) {
  const { data, error } = await svc.from('deal_estimates')
    .select('id, deal_id, request_note, requested_by_name, missing, questions, created_at, updated_at, deals(client_name, address, product)')
    .eq('status', 'requested').order('created_at', { ascending: true }).limit(limit)
  if (error) throw new Error(error.message)
  return data ?? []
}

// ── Вопросы сметчика ─────────────────────────────────────────────────────────

export type SmetaQuestion = { q: string; answer: string | null; answered_by: string | null; answered_at: string | null }

// Сметчик не угадывает: неясный размер, стекло или крепление — вопрос менеджеру.
// Заявка уходит в «questions»; ответы менеджера возвращают её в очередь.
export async function askSmetaQuestions(svc: SupabaseClient, dealId: number, questions: string[], by: string, claim?: { id: number; at: string }) {
  const qs = questions.map(q => q.trim()).filter(Boolean).slice(0, 10)
  if (qs.length === 0) throw new SmetaInputError('Нет вопросов')
  const { data: open } = await svc.from('deal_estimates').select('id, questions').eq('deal_id', dealId).in('status', ['requested', 'questions'])
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  const prev = ((open as { questions?: SmetaQuestion[] } | null)?.questions ?? [])
  const next: SmetaQuestion[] = [...prev, ...qs.map(q => ({ q, answer: null, answered_by: null, answered_at: null }))]
  const patch = { status: 'questions', questions: next, estimated_by: by, updated_at: new Date().toISOString() }
  let q
  if (claim) {
    if (Date.parse(claim.at) < Date.now() - 20 * 60_000) throw new SmetaInputError('Захват истёк')
    q = svc.from('deal_estimates').update({ ...patch, agent_run_at: null }).eq('deal_id', dealId)
      .eq('id', claim.id).eq('status', 'requested').eq('agent_run_at', claim.at)
  } else if (open) q = svc.from('deal_estimates').update(patch).eq('id', (open as { id: number }).id).is('agent_run_at', null)
  else {
    const brief = await loadDealBrief(svc, dealId)
    if (!brief) throw new SmetaInputError('Сделка не найдена')
    q = svc.from('deal_estimates').insert({ deal_id: dealId, brief, missing: briefMissing(brief), ...patch })
  }
  const { data, error } = await q.select(ESTIMATE_COLS).single()
  if (error) throw new Error(error.message)
  return data
}

export function applyAnswers(questions: SmetaQuestion[], answers: Record<number, string>, who: string | null, now: string): SmetaQuestion[] {
  return questions.map((x, i) => {
    const a = typeof answers[i] === 'string' ? answers[i].trim() : ''
    return a ? { ...x, answer: a.slice(0, 2000), answered_by: who, answered_at: now } : x
  })
}

export async function answerSmetaQuestions(svc: SupabaseClient, dealId: number, answers: Record<number, string>, who: string | null) {
  const { data: open } = await svc.from('deal_estimates').select('id, questions, request_note, updated_at').eq('deal_id', dealId).eq('status', 'questions')
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (!open) throw new SmetaInputError('Вопросов от сметчика нет')
  const prev = (open as { questions?: SmetaQuestion[] }).questions ?? []
  const qs = applyAnswers(prev, answers, who, new Date().toISOString())
  const allAnswered = qs.every(x => x.answer)
  // Пакет обновляем: менеджер мог приложить фото или поправить адрес вместе с ответами.
  const brief = await loadDealBrief(svc, dealId)
  const { data, error } = await svc.from('deal_estimates').update({
    agent_run_at: null, agent_error: null, questions: qs, status: allAnswered ? 'requested' : 'questions',
    ...(brief ? { brief, missing: briefMissing(brief, (open as { request_note?: string | null }).request_note) } : {}), updated_at: new Date().toISOString(),
  }).eq('id', open.id).eq('status', 'questions').eq('updated_at', open.updated_at).select(ESTIMATE_COLS).single()
  if (error) throw new Error(error.message)
  // Автообучение: каждый новый ответ менеджера — предложение правила владельцу.
  const product = brief?.deal.product ?? null
  for (const [i, x] of qs.entries()) {
    if (x.answer && !prev[i]?.answer) await proposeSmetaRule(svc, answerLesson(x.q, x.answer, product), GAP_SOURCE_ANSWER)
  }
  return data
}

// Автообучение: менеджер поправил черновик КП, который собрал сметчик. Разница
// (позиция убрана/добавлена, сумма сдвинулась >3%) уходит владельцу предложением
// правила. Повторные сохранения того же КП заменяют прежнее предложение.
export async function learnFromKpEdit(svc: SupabaseClient, kpId: number, editedItems: unknown[], kpNumber: string | null) {
  try {
    const { data: est } = await svc.from('deal_estimates').select('items, brief').eq('kp_id', kpId)
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (!est) return
    const e = est as { items: unknown[] | null; brief: Partial<DealBrief> | null }
    const changes = kpCorrections((e.items ?? []) as never[], editedItems as never[])
    const kpNo = kpNumber ?? String(kpId)
    if (!changes.length) {
      await svc.from('ai_knowledge_gaps').delete().eq('status', 'open').eq('source', GAP_SOURCE_KP).like('question', `${kpLessonPrefix(kpNo)}%`)
      return
    }
    await proposeSmetaRule(svc, kpLesson(kpNo, e.brief?.deal?.product ?? null, changes), GAP_SOURCE_KP, { replacePrefix: kpLessonPrefix(kpNo) })
  } catch { /* обучение не должно ломать сохранение КП */ }
}

// ── Картинки сделки для сметчика ─────────────────────────────────────────────

// Фото и чертежи сделки (файлы + фото замеров) картинками для модели: сжатые до
// 1600 px JPEG, чтобы влезть в лимит ответа. PDF не рендерим — отдаём ссылку.
export async function dealImages(svc: SupabaseClient, dealId: number, opts: { fileId?: number | null; limit?: number } = {}) {
  const brief = await loadDealBrief(svc, dealId)
  if (!brief) throw new SmetaInputError('Сделка не найдена')
  let q = svc.from('deal_files').select('id, name, url, kind, created_at').eq('deal_id', dealId).order('created_at', { ascending: false })
  if (opts.fileId) q = q.eq('id', opts.fileId)
  const { data: files } = await q.limit(20)
  const list: { source: string; name: string | null; url: string }[] = [
    ...await Promise.all(((files ?? []) as { id: number; name: string | null; url: string }[]).map(async f => ({ source: `file:${f.id}`, name: f.name, url: await resolveFileUrl(f.url) }))),
    ...(opts.fileId ? [] : brief.measures.flatMap((m, i) => m.photos.map((u, j) => ({ source: `measure:${i}:${j}`, name: `замер ${m.scheduled_at?.slice(0, 10) ?? ''}`, url: u })))),
  ]
  const limit = Math.max(1, Math.min(opts.limit ?? 4, 6))
  const sharp = (await import('sharp')).default
  const images: { data: string; mimeType: string }[] = []
  const shown: { source: string; name: string | null; url: string }[] = []
  const skipped: { source: string; name: string | null; url: string; why: string }[] = []
  for (const f of list) {
    if (images.length >= limit) { skipped.push({ ...f, why: 'лимит картинок за вызов — запросите по file_id' }); continue }
    if (/\.pdf($|\?)/i.test(f.url)) { skipped.push({ ...f, why: 'PDF — откройте по ссылке или через /design-scan' }); continue }
    try {
      const res = await fetch(f.url, { signal: AbortSignal.timeout(15_000) })
      if (!res.ok) { skipped.push({ ...f, why: `не скачался (${res.status})` }); continue }
      const buf = Buffer.from(await res.arrayBuffer())
      const out = await sharp(buf).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()
      images.push({ data: out.toString('base64'), mimeType: 'image/jpeg' })
      shown.push(f)
    } catch (e) { skipped.push({ ...f, why: `не открылся: ${(e as Error).message}` }) }
  }
  return { shown, skipped, images }
}
