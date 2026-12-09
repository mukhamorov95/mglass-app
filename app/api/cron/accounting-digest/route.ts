import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { collectAudit } from '@/lib/accounting/collectAudit'
import { digest } from '@/lib/accounting/audit'
import { toDigest, reportItem } from '@/lib/ownerDigest'
import { notifyAccountants } from '@/lib/accounting/notifyAccountants'
import { appUrl } from '@/lib/appUrl'
import { mskDayKey } from '@/lib/time'
import { applyBatch } from '@/lib/accounting/batchPost'

export const maxDuration = 120

// Б14: утренняя сводка бухгалтерии — владельцу и бухгалтерам (роль accountant с
// привязанным Telegram): это их очередь, а не только контроль владельца. Молчит, когда
// всё чисто — ежедневное «всё хорошо» перестают читать через неделю.
//
// У9: прежде чем писать, агент сам разносит то, что закрыто правилами справочника, —
// тем же кодом, что и кнопка в кабинете. Не по догадке: нет правила — строка остаётся
// человеку. Что он разнёс, стоит первой строкой сводки вместе с «отменить пачку»:
// работа, сделанная молча, страшнее несделанной.

const AGENT = { id: null, name: 'Агент бухгалтерии' }
const RUB = (n: number) => Math.round(n).toLocaleString('ru-RU') + ' ₽'

async function postByRules(svc: ReturnType<typeof createServiceClient>): Promise<string | null> {
  const lines: string[] = []
  for (const unit of ['ip', 'ooo'] as const) {
    let res: Awaited<ReturnType<typeof applyBatch>>
    try { res = await applyBatch(svc, unit, AGENT) } catch (e) {
      lines.push(`${unit === 'ip' ? 'ИП' : 'ООО'}: разнести по правилам не вышло — ${e instanceof Error ? e.message : String(e)}`)
      continue
    }
    // «Разносить нечего» — обычное утро, а не сбой: молчим.
    if (!res.ok) {
      if (res.status !== 400) lines.push(`${unit === 'ip' ? 'ИП' : 'ООО'}: ${res.error}`)
      continue
    }
    if (res.done === 0 && res.failed.length === 0) continue
    const money = [res.amountIn ? `приход ${RUB(res.amountIn)}` : '', res.amountOut ? `расход ${RUB(res.amountOut)}` : '']
      .filter(Boolean).join(', ')
    lines.push(
      `${unit === 'ip' ? 'ИП' : 'ООО'}: разнёс по правилам ${res.done} строк${money ? ` (${money})` : ''}` +
      (res.failed.length ? `, не вышло ${res.failed.length}: ${res.failed[0].error}` : '') +
      '. Не согласны — «отменить пачку» на вкладке «Выписка».',
    )
  }
  return lines.length ? `🤖 ${lines.join('\n')}` : null
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  const auth = req.headers.get('authorization')
  if (!secret || auth !== `Bearer ${secret}`) return NextResponse.json({ error: 'forbidden' }, { status: 403 })

  const svc = createServiceClient()

  // Сначала работа, потом отчёт: иначе сводка посчитает то, что агент сейчас разнесёт.
  let posted: string | null = null
  try { posted = await postByRules(svc) } catch (e) {
    posted = `🤖 Разнесение по правилам упало: ${e instanceof Error ? e.message : String(e)}`
  }

  let findings: Awaited<ReturnType<typeof collectAudit>>
  try { findings = await collectAudit(svc, mskDayKey()) } catch (e) {
    return NextResponse.json({ error: `Проверка не собралась: ${e instanceof Error ? e.message : String(e)}` }, { status: 500 })
  }
  const audit = digest(findings)
  const text = [posted, audit].filter(Boolean).join('\n\n') || null
  let accountants: Awaited<ReturnType<typeof notifyAccountants>> | null = null
  let accountantsError: string | null = null
  if (text) {
    // Бухгалтерам — сразу (их рабочий список), владельцу — строкой в утренней сводке.
    await toDigest(svc, reportItem('accounting-digest', 'money', text)).catch(() => {})
    try {
      accountants = await notifyAccountants(svc, text, [[{ text: 'Открыть «Ждут действия»', url: appUrl('/accounting') }]])
    } catch (e) {
      accountantsError = e instanceof Error ? e.message : String(e)
      console.error('[accounting-digest]', accountantsError)
    }
  }

  return NextResponse.json({ ok: true, findings: findings.length, posted, sent: !!text, accountants, accountantsError })
}
