import { createServiceClient } from '@/lib/supabase-service'
import { ToolInputError } from './errors'
import type { ToolDef } from './tools'

export const TAKE_STALE_MIN = 20

export const claimProperties = {
  estimate_id: { type: 'number' },
  claim_at: { type: 'string', description: 'Значение claim_at из smeta_take' },
}

export function readEstimateClaim(a: Record<string, unknown>) {
  if (a.estimate_id == null && a.claim_at == null) return undefined
  if (typeof a.estimate_id !== 'number' || !Number.isSafeInteger(a.estimate_id) || a.estimate_id < 1 ||
      typeof a.claim_at !== 'string' || !Number.isFinite(Date.parse(a.claim_at))) {
    throw new ToolInputError('Передайте estimate_id и claim_at из smeta_take')
  }
  return { id: a.estimate_id, at: a.claim_at }
}

export const SMETCHIK_RUN_TOOLS: ToolDef[] = [
  {
    name: 'smeta_take',
    title: 'Взять заявку сметчика',
    description: `Взять в работу заявку на смету, чтобы её не считали дважды. deal_id — конкретная сделка (из запуска по кнопке); без него — самая старая заявка из очереди. Возвращает { deal_id, estimate_id, claim_at } (передайте estimate_id и claim_at в smeta_ask или smeta_estimate) или taken: null, если брать нечего (уже взята другим запуском, посчитана или ждёт ответа менеджера). Захват действует ${TAKE_STALE_MIN} минут. Дальше: deal_brief → deal_images → smeta_prices → smeta_ask (только чего нет в справочниках) или smeta_estimate (make_kp: true).`,
    inputSchema: { type: 'object', properties: { deal_id: { type: 'number' } } },
    readOnly: false,
    async run(a) {
      const db = createServiceClient()
      const dealId = a.deal_id == null ? null : Number(a.deal_id)
      if (dealId != null && (!Number.isInteger(dealId) || dealId <= 0)) throw new ToolInputError('deal_id — номер сделки')
      const cutoff = new Date(Date.now() - TAKE_STALE_MIN * 60_000).toISOString()
      let pick = db.from('deal_estimates').select('id, deal_id').eq('status', 'requested')
        .or(`agent_run_at.is.null,agent_run_at.lt.${cutoff}`)
      if (dealId != null) pick = pick.eq('deal_id', dealId)
      const { data: cands, error } = await pick.order('created_at', { ascending: true }).limit(5)
      if (error) throw new Error(error.message)
      for (const c of (cands ?? []) as { id: number; deal_id: number }[]) {
        // Захват: обновится, только если заявку ещё никто не взял.
        const { data: got, error: claimError } = await db.from('deal_estimates')
          .update({ agent_run_at: new Date().toISOString(), agent_error: null })
          .eq('id', c.id).eq('status', 'requested').or(`agent_run_at.is.null,agent_run_at.lt.${cutoff}`)
          .select('id, agent_run_at')
        if (claimError) throw new Error(claimError.message)
        if (got?.[0]) return { taken: { deal_id: c.deal_id, estimate_id: c.id, claim_at: got[0].agent_run_at } }
      }
      return { taken: null }
    },
  },
]
