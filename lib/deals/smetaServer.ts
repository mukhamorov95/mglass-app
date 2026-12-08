import type { SupabaseClient } from '@supabase/supabase-js'
import { loadSmetaRates } from '@/lib/smeta'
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
    files: rows(files).map(f => ({ name: (f.name as string) ?? null, url: String(f.url), kind: String(f.kind ?? '') })),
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

export const ESTIMATE_COLS = 'id, deal_id, status, request_note, requested_by_name, missing, lines, items, cost, price_target, price_min, margin_target, margin_min, rates_as_of, estimate_note, estimated_by, estimated_at, kp_id, created_at, updated_at'

// «Передать сметчику»: снимок пакета и проверка агента продаж. Повторная заявка,
// пока прежняя ждёт, не плодит дубль — обновляет пакет.
export async function requestSmeta(svc: SupabaseClient, dealId: number, who: { id: string | null; name: string | null }, note: string | null) {
  const brief = await loadDealBrief(svc, dealId)
  if (!brief) throw new SmetaInputError('Сделка не найдена')
  const missing = briefMissing(brief)
  const { data: open } = await svc.from('deal_estimates').select('id').eq('deal_id', dealId).eq('status', 'requested').maybeSingle()
  const row = { brief, missing, request_note: note, requested_by: who.id, requested_by_name: who.name, updated_at: new Date().toISOString() }
  const q = open
    ? svc.from('deal_estimates').update(row).eq('id', (open as { id: number }).id)
    : svc.from('deal_estimates').insert({ deal_id: dealId, status: 'requested', ...row })
  const { data, error } = await q.select(ESTIMATE_COLS).single()
  if (error) throw new Error(error.message)
  return { estimate: data, missing, brief }
}

export type ItemMeta = Record<string, { desc?: string; dimensions?: string; qty?: number }>

// Смета сметчика по сделке: цена кодом от ИП, запись в заявку, по желанию — черновик КП.
export async function saveDealSmeta(svc: SupabaseClient, dealId: number, input: {
  lines: SmetaLineInput[]; meta?: ItemMeta; note?: string | null; makeKp?: boolean; by: string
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
  const { data: open } = await svc.from('deal_estimates').select('id').eq('deal_id', dealId).eq('status', 'requested')
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  let estimateId = (open as { id: number } | null)?.id ?? null
  if (!estimateId) {
    const brief = await loadDealBrief(svc, dealId)
    const ins = await svc.from('deal_estimates').insert({ deal_id: dealId, status: 'requested', brief: brief ?? {}, missing: brief ? briefMissing(brief) : [] }).select('id').single()
    if (ins.error) throw new Error(ins.error.message)
    estimateId = (ins.data as { id: number }).id
  }

  let kp: { id: number; number: string } | null = null
  if (input.makeKp) {
    const { data: numData, error: numErr } = await svc.rpc('next_cp_number')
    const number = (!numErr && typeof numData === 'string') ? numData : String(Date.now()).slice(-4) + '-0'
    const content = { ...kpContentFromSmeta(out, { name: d.client_name, phone: d.phone, address: d.address }), number }
    let mgrName = input.kpManager?.name ?? null
    const mgrId = input.kpManager?.id ?? d.manager_id
    if (!mgrName && mgrId) {
      const { data: u } = await svc.from('users').select('name').eq('id', mgrId).maybeSingle()
      mgrName = (u as { name: string | null } | null)?.name ?? null
    }
    const { data: kpRow, error: kpErr } = await svc.from('commercial_proposals').insert({
      number, client_name: content.client_name || null, items: content.items,
      subtotal: out.priceTarget, total: out.priceTarget, content, photos: [],
      // КП ведёт менеджер сделки: он проверяет черновик и отправляет клиенту.
      manager_id: mgrId, manager_name: mgrName, status: 'draft', deal_id: dealId,
    }).select('id, number').single()
    if (kpErr) throw new Error(`КП не создано: ${kpErr.message}`)
    kp = kpRow as { id: number; number: string }
  }

  const { data: saved, error } = await svc.from('deal_estimates').update({
    status: kp ? 'kp_draft' : 'estimated',
    lines: out.lines, items: out.items, cost: out.cost, price_target: out.priceTarget, price_min: out.priceMin,
    margin_target: out.targetPct, margin_min: out.minPct, rates_as_of: out.ratesAsOf,
    estimate_note: input.note ?? null, estimated_by: input.by, estimated_at: new Date().toISOString(),
    ...(kp ? { kp_id: kp.id } : {}), updated_at: new Date().toISOString(),
  }).eq('id', estimateId).select(ESTIMATE_COLS).single()
  if (error) throw new Error(error.message)
  return { estimate: saved, smeta: { ...out, missing }, kp }
}

// Очередь сметчика: заявки, которые ждут сметы.
export async function smetaQueue(svc: SupabaseClient, limit = 20) {
  const { data, error } = await svc.from('deal_estimates')
    .select('id, deal_id, request_note, requested_by_name, missing, created_at, updated_at, deals(client_name, address, product)')
    .eq('status', 'requested').order('created_at', { ascending: true }).limit(limit)
  if (error) throw new Error(error.message)
  return data ?? []
}
