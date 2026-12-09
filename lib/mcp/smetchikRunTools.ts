// Запуск сметчика без человека (решение владельца 09.12.2026): запланированная задача
// «Сметчик» в Claude (подписка владельца) берёт заявку этим инструментом. Захват атомарный,
// поэтому запуск по кнопке и почасовая проверка не считают одну сделку дважды.

import { createServiceClient } from '@/lib/supabase-service'
import { ToolInputError } from './errors'
import type { ToolDef } from './tools'

export const TAKE_STALE_MIN = 20

export const SMETCHIK_RUN_TOOLS: ToolDef[] = [
  {
    name: 'smeta_take',
    title: 'Взять заявку сметчика',
    description: `Взять в работу заявку на смету, чтобы её не считали дважды. deal_id — конкретная сделка (из запуска по кнопке); без него — самая старая заявка из очереди. Возвращает { deal_id, estimate_id } или taken: null, если брать нечего (уже взята другим запуском, посчитана или ждёт ответа менеджера). Захват действует ${TAKE_STALE_MIN} минут. Дальше: deal_brief → deal_images → smeta_prices → smeta_ask (только чего нет в справочниках) или smeta_estimate (make_kp: true).`,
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
        const { data: got } = await db.from('deal_estimates')
          .update({ agent_run_at: new Date().toISOString(), agent_error: null })
          .eq('id', c.id).eq('status', 'requested').or(`agent_run_at.is.null,agent_run_at.lt.${cutoff}`)
          .select('id, deal_id')
        if ((got ?? []).length > 0) return { taken: { deal_id: c.deal_id, estimate_id: c.id } }
      }
      return { taken: null }
    },
  },
]
