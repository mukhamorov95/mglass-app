import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import Anthropic from '@anthropic-ai/sdk'
import { toDigest } from '@/lib/ownerDigest'
import { readMemory, writeMemory, writeLog, startRun, finishRun, failRun } from '@/lib/agentMemory'
import { launchedOrders } from '@/lib/liveOrders'
import { PROD_SINCE } from '@/lib/orderFlags'
import { internalAppUrl } from '@/lib/appUrl'
import { AI_MODELS } from '@/lib/aiModels'
import { numberWarning } from '@/lib/agents/numberCheck'
import { AGENT_BY_KEY } from '@/lib/agents/registry'

export const runtime = 'nodejs'
export const maxDuration = 60

function db() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

function getMoscowTodayStart(now = new Date()): Date {
  const moscowOffsetMs = 3 * 60 * 60 * 1000
  const moscowNow = new Date(now.getTime() + moscowOffsetMs)
  return new Date(
    Date.UTC(moscowNow.getUTCFullYear(), moscowNow.getUTCMonth(), moscowNow.getUTCDate())
    - moscowOffsetMs
  )
}

function parseB2bNotes(notes: unknown): Record<string, unknown> {
  if (!notes) return {}
  try {
    const obj = typeof notes === 'string' ? JSON.parse(notes) : notes
    return typeof obj === 'object' && obj !== null ? (obj as Record<string, unknown>) : {}
  } catch { return {} }
}

function parseB2bStatus(notes: unknown): string {
  return (parseB2bNotes(notes).status as string) ?? 'quote'
}

const GOAL_MONTHLY = 15_000_000
const GOAL_DAILY   = Math.round(GOAL_MONTHLY / 30) // 500 000

const CEO_SYSTEM = `Ты — CEO-агент M-Glass (зеркала, душевые, стеклянные перегородки). Твоя одна функция —
назвать главное узкое место дня и дать прогноз выхода на цель 15 млн ₽ в месяц. Факты дня
владелец уже получил утренним брифингом — не пересказывай их, а делай вывод.

Как читать B2B: воронка «просчёт → перенесено в заказ → оплата», цикл 2–7 дней. Если перенесено
больше нуля, а оплат ноль — это норма, не узкое место. Здоровье воронки оценивай по остатку
к оплате. Не пиши «воронка сломана», если есть просчёты или заказы, и не пиши «нет оплат»,
если оплаты есть.

Цифры бери только из данных сообщения: код сверит каждое число и пометит выдуманное.

Ответ — вызовом инструмента decide:
1. bottleneck — одно главное узкое место (конверсия, followup, B2B-pipeline, производство).
2. agent_task — какому агенту дать задачу: revenue (догонялка), production (цех), catalog
   (справочники) или none.
3. owner_question — один конкретный вопрос владельцу, если без его решения не сдвинуться, иначе null.
4. forecast_months — через сколько месяцев цель при текущем темпе.
5. done_today — что агенты сделали сегодня, по логам.
6. summary — 2–3 предложения для отчёта.`

type CeoDecision = {
  bottleneck: string
  focus_metric: string
  agent_task: { agent: string; instruction: string }
  owner_question: string | null
  forecast_months: number
  done_today: string[]
  summary: string
}

const CEO_DECIDE_TOOL = {
  name: 'decide',
  description: 'Решение CEO-агента на сегодня.',
  input_schema: {
    type: 'object' as const,
    properties: {
      bottleneck: { type: 'string' },
      focus_metric: { type: 'string' },
      agent_task: {
        type: 'object',
        properties: {
          agent: { type: 'string', enum: ['revenue', 'production', 'catalog', 'none'] },
          instruction: { type: 'string' },
        },
        required: ['agent', 'instruction'],
      },
      owner_question: { type: ['string', 'null'] },
      forecast_months: { type: 'number' },
      done_today: { type: 'array', items: { type: 'string' } },
      summary: { type: 'string' },
    },
    required: ['bottleneck', 'focus_metric', 'agent_task', 'owner_question', 'forecast_months', 'done_today', 'summary'],
  },
}

export async function GET(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const active = await startRun('ceo')
  if (!active) return NextResponse.json({ ok: true, skipped: true, reason: 'agent disabled' })

  try {
    const memory = await readMemory<{
      total_reports_sent: number
      last_focus: string
      last_bottleneck: string
      weekly_revenue: number
      days_above_goal: number
      pending_questions: string[]
    }>('ceo')

    const supabase  = db()
    const now       = new Date()
    const todayStart = getMoscowTodayStart(now)
    const today     = new Date(now); today.setHours(0, 0, 0, 0)
    const since24h  = new Date(now.getTime() - 24 * 60 * 60 * 1000)
    const since7d   = new Date(now.getTime() - 7  * 24 * 60 * 60 * 1000)

    // ── Метрики за 24ч ──────────────────────────────────────────────────────
    const [
      { data: calcs24 },
      { data: orders24 },
      { data: todayB2b,  error: b2bErrToday },
      { data: activeB2b, error: b2bErrActive },
      { data: launchedB2b, error: b2bErrLaunched },
      { data: inProd },
      { data: agentSettings },
      { data: logsToday },
      { data: calcs7d },
    ] = await Promise.all([
      supabase.from('calculations').select('id, product_type, final_price, client_phone, followup_sent_at').gte('created_at', since24h.toISOString()),
      supabase.from('orders').select('id, total_sale_price, status').gte('created_at', since24h.toISOString()),
      // B2B-записи, созданные сегодня по Москве — для просчётов
      supabase.from('b2b_orders')
        .select('id, total_after_discount, notes')
        .gte('created_at', todayStart.toISOString())
        .is('archived_at', null),
      // Все активные B2B-заказы — для paid today
      supabase.from('b2b_orders')
        .select('id, total_after_discount, notes')
        .is('archived_at', null),
      // Запущенные в работу заказы актуального периода — для остатка к оплате
      launchedOrders(supabase, 'id, total_after_discount, notes')
        .gte('created_at', PROD_SINCE),
      supabase.from('production_tasks').select('order_id').neq('status', 'done'),
      supabase.from('agent_settings').select('agent_key, enabled, is_running, last_action_text, last_run_at, memory, total_runs'),
      supabase.from('agent_logs').select('agent_key, level, message, ran_at').gte('ran_at', today.toISOString()).order('ran_at', { ascending: false }).limit(50),
      supabase.from('calculations').select('final_price, created_at').gte('created_at', since7d.toISOString()),
    ])

    if (b2bErrToday)  console.error('agent-ceo b2b today error:', b2bErrToday)
    if (b2bErrActive) console.error('agent-ceo b2b active error:', b2bErrActive)
    if (b2bErrLaunched) console.error('agent-ceo b2b launched error:', b2bErrLaunched)

    // ── Считаем KPI ──────────────────────────────────────────────────────────
    const calcCount    = calcs24?.length ?? 0
    const orderCount   = orders24?.length ?? 0
    const orderRevenue = orders24?.reduce((s, o) => s + (o.total_sale_price ?? 0), 0) ?? 0

    // B2B просчёты сегодня
    const b2bQuoteRows = (todayB2b ?? []).filter(o =>
      ['quote', 'sent', 'pending_approval'].includes(parseB2bStatus(o.notes))
    )
    const b2bCount          = b2bQuoteRows.length
    const b2bQuoteRevenue24 = b2bQuoteRows.reduce((s, o) => s + Number(o.total_after_discount ?? 0), 0)

    // Перенесено в B2B-заказы сегодня (по approved_at)
    const todayStartISO      = todayStart.toISOString()
    // Дата сегодня в Москве "YYYY-MM-DD" для сравнения с notes.stages.invoice_paid
    const todayMoscowDateStr = new Date(todayStart.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10)

    const todayOrderRows = (activeB2b ?? []).filter(o => {
      const n = parseB2bNotes(o.notes)
      if (!['agreed', 'confirmed'].includes(n.status as string)) return false
      const approvedAt = n.approved_at as string | undefined
      return !!approvedAt && approvedAt >= todayStartISO
    })
    const b2bLaunchedCount   = todayOrderRows.length
    const b2bLaunchedRevenue = todayOrderRows.reduce((s, o) => s + Number(o.total_after_discount ?? 0), 0)

    // Оплачено сегодня: два механизма
    // Механизм 1 (b2b-quotes): notes.payment_status='paid' + notes.paid_at (ISO)
    // Механизм 2 (b2b-orders): notes.stages.invoice_paid='YYYY-MM-DD'
    const paidTodayRows = (activeB2b ?? []).filter(o => {
      const n = parseB2bNotes(o.notes)
      if (!['confirmed', 'agreed'].includes(n.status as string)) return false
      const paidAt = n.paid_at as string | undefined
      if (n.payment_status === 'paid' && paidAt && paidAt >= todayStartISO) return true
      const stages = n.stages as Record<string, string | null | undefined> | undefined
      const invoicePaid = stages?.invoice_paid
      return !!invoicePaid && invoicePaid >= todayMoscowDateStr
    })
    const b2bPaidCount   = paidTodayRows.length
    const b2bPaidRevenue = paidTodayRows.reduce((s, o) => s + Number(o.total_after_discount ?? 0), 0)

    // Осталось к оплате: только запущенные в работу заказы актуального периода.
    // Без окна по дате сюда падал весь исторический хвост (2 532 заказа / 63 957 870 ₽,
    // из них 1 927 созданы в 2025 и раньше) — владельцу в Telegram уходило 64 млн
    // фиктивной дебиторки. Окно — то же PROD_SINCE, что и у производственного контура.
    type UnpaidRow = { id: number; total_after_discount: number | null; notes: unknown }
    const unpaidRows = ((launchedB2b ?? []) as unknown as UnpaidRow[]).filter(o => {
      const n = parseB2bNotes(o.notes)
      if (!['confirmed', 'agreed'].includes(n.status as string)) return false
      const isPaid = n.payment_status === 'paid'
        || Boolean((n.stages as Record<string, string | null | undefined> | undefined)?.invoice_paid)
      return !isPaid
    })
    const unpaidOrderCount = unpaidRows.length
    const unpaidAmount = unpaidRows.reduce((s, o) => {
      const n       = parseB2bNotes(o.notes)
      const total   = Number(o.total_after_discount ?? 0)
      const prepaid = n.payment_status === 'partial' ? Number(n.prepayment_amount ?? 0) : 0
      return s + Math.max(total - prepaid, 0)
    }, 0)

    // «Оплачено» = только подтверждённые оплаты (B2B paid) — та же методика, что была у слитого агента «Аналитик».
    // Созданные розничные заказы — это создание, не оплата; показываем отдельно.
    const totalRevenue = b2bPaidRevenue
    const convRate     = calcCount > 0 ? (orderCount / calcCount * 100).toFixed(1) : '0'
    const inProdCount  = new Set((inProd ?? []).map(r => (r as { order_id: number }).order_id)).size

    const pendingFollowup = calcs24?.filter(c => c.client_phone && !c.followup_sent_at).length ?? 0

    const since7dISO      = since7d.toISOString()
    const since7dMoscowStr = new Date(since7d.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10)
    // Темп — из ОПЛАТ за 7 дней (раньше считался из суммы КП и был системно завышен)
    const weekPaid = (activeB2b ?? []).reduce((sum, o) => {
      const n = parseB2bNotes(o.notes)
      if (!['confirmed', 'agreed'].includes(n.status as string)) return sum
      const paidAt = n.paid_at as string | undefined
      const invoicePaid = (n.stages as Record<string, string | null | undefined> | undefined)?.invoice_paid
      const paidThisWeek = (n.payment_status === 'paid' && paidAt && paidAt >= since7dISO)
        || (!!invoicePaid && invoicePaid >= since7dMoscowStr)
      return paidThisWeek ? sum + Number(o.total_after_discount ?? 0) : sum
    }, 0)
    const weekQuoted  = calcs7d?.reduce((s, c) => s + (c.final_price ?? 0), 0) ?? 0
    const monthlyPace = Math.round(weekPaid / 7 * 30)
    const pctOfGoal   = Math.round(totalRevenue / GOAL_DAILY * 100)

    // ── Статус агентов ───────────────────────────────────────────────────────
    const agents: Record<string, { enabled: boolean; last_action: string; runs: number }> = {}
    for (const a of agentSettings ?? []) {
      if (AGENT_BY_KEY[a.agent_key]?.kind !== 'background') continue // только живые фоновые агенты из реестра
      agents[a.agent_key] = {
        enabled:     a.enabled,
        last_action: a.last_action_text ?? 'не запускался',
        runs:        a.total_runs ?? 0,
      }
    }

    const recentLogs = (logsToday ?? []).slice(0, 10).map(l =>
      `[${l.agent_key}] ${l.level}: ${l.message}`
    ).join('\n')

    // ── AI-анализ ──────────────────────────────────────────────────────────
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })

    // Правила — в системном промпте (стабильны), данные дня — в сообщении.
    const analysisData = `МЕТРИКИ СЕГОДНЯ (00:00 Москвы → сейчас):
- Расчётов (B2C, 24ч): ${calcCount} | Заказов: ${orderCount} | Конверсия: ${convRate}%
- B2C заказов создано на сумму: ${orderRevenue.toLocaleString('ru-RU')} ₽ (создание, не оплата)
- B2B просчёты (pipeline): ${b2bCount} шт · ${b2bQuoteRevenue24.toLocaleString('ru-RU')} ₽
- B2B перенесено в заказы (конверсия): ${b2bLaunchedCount} шт · ${b2bLaunchedRevenue.toLocaleString('ru-RU')} ₽
- B2B оплачено сегодня: ${b2bPaidCount} заказов · ${b2bPaidRevenue.toLocaleString('ru-RU')} ₽
- B2B остаток к оплате (все активные): ${unpaidOrderCount} заказов · ${unpaidAmount.toLocaleString('ru-RU')} ₽
- ИТОГО оплачено (только подтверждённые оплаты B2B): ${totalRevenue.toLocaleString('ru-RU')} ₽ (цель: ${GOAL_DAILY.toLocaleString('ru-RU')} ₽/день = ${pctOfGoal}%)
- В цехе (заказы с открытыми этапами production_tasks): ${inProdCount}
- Ждут followup: ${pendingFollowup} клиентов
- Темп к месяцу из ОПЛАТ (7д): ~${monthlyPace.toLocaleString('ru-RU')} ₽/мес (цель: ${GOAL_MONTHLY.toLocaleString('ru-RU')} ₽); выставлено КП за 7д: ${weekQuoted.toLocaleString('ru-RU')} ₽

КОМАНДА:
${Object.entries(agents).map(([k, v]) => `- ${k}: ${v.enabled ? '🟢 активен' : '⚪ выкл'} | ${v.last_action}`).join('\n')}

ЛОГИ СЕГОДНЯ:
${recentLogs || 'нет активности'}

ПРЕДЫДУЩИЙ ФОКУС: ${memory.last_focus ?? 'нет'}
ПРЕДЫДУЩЕЕ УЗКОЕ МЕСТО: ${memory.last_bottleneck ?? 'нет'}`

    let decision = null as CeoDecision | null

    try {
      const resp = await anthropic.messages.create({
        model: AI_MODELS.fast, max_tokens: 800,
        system: CEO_SYSTEM,
        tools: [CEO_DECIDE_TOOL],
        // Ответ только через инструмент — схема вместо «верни JSON» и регулярки.
        tool_choice: { type: 'tool', name: 'decide' },
        messages: [{ role: 'user', content: analysisData }],
      })
      const tu = resp.content.find(b => b.type === 'tool_use')
      if (tu && tu.type === 'tool_use') decision = tu.input as CeoDecision
    } catch { /* анализ недоступен */ }

    // Цифры в тексте модели — только из данных; иначе предупреждаем владельца.
    const ceoNumberWarning = decision
      ? numberWarning([decision.bottleneck, decision.summary, decision.owner_question ?? ''].join(' '), analysisData)
      : null

    // ── Триггерим агента если нужно ─────────────────────────────────────────
    if (decision?.agent_task?.agent && decision.agent_task.agent !== 'none') {
      const targetAgent = decision.agent_task.agent
      const agentEnabled = agents[targetAgent]?.enabled
      if (agentEnabled) {
        const baseUrl = internalAppUrl() ?? 'http://localhost:3000'
        fetch(`${baseUrl}/api/cron/agent-${targetAgent}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${process.env.CRON_SECRET ?? ''}` },
        }).catch(() => {})
        await writeLog('ceo', 'info', `Делегировал ${targetAgent}: ${decision.agent_task.instruction}`)
      }
    }

    // ── В утреннюю сводку (решение владельца 09.12.2026) ─────────────────────
    // Отдельным сообщением больше не шлём: агент идёт в 08:30 МСК, сводка в 09:05 берёт
    // строку «узкое место» в блок «Продажи», а вопрос владельцу — в «Ждёт решения».
    // «Оплачено сегодня» в 08:30 почти всегда 0 ₽ — в строку сводки идёт неделя.
    {
      const paceEmoji = pctOfGoal >= 80 ? '🟢' : pctOfGoal >= 40 ? '🟡' : '🔴'
      const forecastStr = decision?.forecast_months
        ? decision.forecast_months <= 1 ? 'в этом месяце' : `через ~${decision.forecast_months} мес.`
        : 'нет данных'

      const doneList = (decision?.done_today ?? []).length > 0
        ? decision!.done_today.map(d => `  · ${d}`).join('\n')
        : '  · нет активности'

      const msg = [
        `👔 <b>AI CEO — Ежедневный брифинг</b>`,
        `<i>${now.toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', dateStyle: 'short', timeStyle: 'short' })}</i>`,
        ``,
        `🎯 <b>Фокус дня:</b> ${decision?.focus_metric ?? 'конверсия расчёт→заказ'}`,
        ``,
        `${paceEmoji} Оплачено: <b>${totalRevenue.toLocaleString('ru-RU')} ₽</b> / цель ${GOAL_DAILY.toLocaleString('ru-RU')} ₽ (${pctOfGoal}%) · B2C создано: ${orderRevenue.toLocaleString('ru-RU')} ₽`,
        `📈 Темп из оплат: <b>~${monthlyPace.toLocaleString('ru-RU')} ₽/мес</b> → 15М ${forecastStr}`,
        ``,
        `✅ <b>Сделано сегодня:</b>`,
        doneList,
        ``,
        `⚡ <b>Узкое место:</b> ${decision?.bottleneck ?? 'анализ недоступен'}`,
        decision?.agent_task?.agent && decision.agent_task.agent !== 'none'
          ? `🤖 Делегировал ${decision.agent_task.agent}: <i>${decision.agent_task.instruction}</i>`
          : '',
        decision?.owner_question
          ? `\n❓ <b>Нужно решение:</b>\n${decision.owner_question}`
          : '',
        ``,
        `📋 <i>${decision?.summary ?? ''}</i>`,
        ceoNumberWarning ?? '',
      ].filter(l => l !== '').join('\n')

      const rub = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
      await toDigest(supabase, {
        source: 'agent-ceo', block: 'sales', body: msg,
        title: `CEO: оплачено за 7 дней ${rub(weekPaid)} (темп ~${rub(monthlyPace)}/мес). Узкое место: ${decision?.bottleneck ?? 'анализ недоступен'}`,
      }).catch(() => {})
      if (decision?.owner_question) {
        await toDigest(supabase, { source: 'agent-ceo:question', block: 'decide', title: `CEO спрашивает: ${decision.owner_question}` }).catch(() => {})
      }
    }

    // ── Обновляем память ─────────────────────────────────────────────────────
    const daysAbove = totalRevenue >= GOAL_DAILY
      ? (memory.days_above_goal ?? 0) + 1
      : (memory.days_above_goal ?? 0)

    await writeMemory('ceo', {
      total_reports_sent:  (memory.total_reports_sent ?? 0) + 1,
      last_report_at:      now.toISOString(),
      last_focus:          decision?.focus_metric ?? memory.last_focus,
      last_bottleneck:     decision?.bottleneck   ?? memory.last_bottleneck,
      last_revenue:        totalRevenue,
      monthly_pace:        monthlyPace,
      days_above_goal:     daysAbove,
      pending_questions:   decision?.owner_question
        ? [...(memory.pending_questions ?? []).slice(-4), decision.owner_question]
        : (memory.pending_questions ?? []),
    })

    const statusLine = `${pctOfGoal >= 80 ? '🟢' : pctOfGoal >= 40 ? '🟡' : '🔴'} ${totalRevenue.toLocaleString('ru-RU')} ₽ · темп ${monthlyPace.toLocaleString('ru-RU')} ₽/мес`

    await writeLog('ceo', pctOfGoal >= 80 ? 'success' : 'warn',
      `${statusLine} · узкое: ${decision?.bottleneck ?? '—'}`,
      { totalRevenue, pctOfGoal, monthlyPace, bottleneck: decision?.bottleneck })

    await finishRun('ceo', `👔 ${statusLine}`)
    return NextResponse.json({ ok: true, totalRevenue, pctOfGoal, monthlyPace })

  } catch (err) {
    await failRun('ceo', String(err))
    return NextResponse.json({ ok: false, error: String(err) }, { status: 500 })
  }
}

export const POST = GET
