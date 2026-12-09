import { type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { M_MODELS } from '@/lib/configurator/arrangement'
import { clientPriceFrom } from '@/lib/configurator/pricing'
import type { QuoteRequest, QuoteResponse } from '@/lib/configurator/quoteContract'
import { serverQuote } from '@/lib/configurator/serverQuote'
import { withCors, corsPreflight } from '@/lib/configurator/cors'
import { canSeeKitCost } from '@/lib/configurator/costAccess'

// Серверный расчёт цены визуализатора: материалы по КОМПЛЕКТУ модели, цена — сметчиком
// от ИП (lib/configurator/serverQuote). Себестоимость и ставки не уходят в браузер:
// неавторизованному (публичный embed) — только сумма «от N ₽» и подсказки,
// авторизованному менеджеру/владельцу — полная разбивка.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as QuoteRequest | null
  if (!body?.model || !body.dims || !M_MODELS.some(m => m.code === body.model)) {
    return withCors({ error: 'model + dims обязательны' }, { status: 400 })
  }
  // Доставка в цену не входит ни на сайте, ни здесь: по умолчанию сметчик её добавлял,
  // и одна и та же душевая в конструкторе выходила на ~7 900 ₽ дороже таблицы mglass.pro.
  const base = { ...body, withDelivery: body.withDelivery === true }
  const { price, smeta, advice, clientTotal, complete, provenance } = await serverQuote(base)

  // Полная разбивка (себестоимость стекла и фурнитуры, маржа, налог, строки
  // комплекта) — только внутренним ролям. Раньше развилка стояла на «вошёл или
  // нет», и партнёр со своей сессией получал нашу себестоимость с того самого
  // маршрута, который написан, чтобы её не отдавать.
  const sb = await createClient()
  const { data: { user } } = await sb.auth.getUser()
  let full = false
  if (user) {
    const { data: prof } = await sb.from('users').select('role').eq('id', user.id).maybeSingle()
    full = canSeeKitCost(prof?.role as string | null | undefined)
  }
  if (full) return withCors({ full: true, price, smeta, advice, provenance } satisfies QuoteResponse)

  // Клиенту — две цены, как в таблице сайта: изделие (стекло, фурнитура, чертёж; ставит сам
  // по схеме) и под ключ (+ замер и монтаж по Москве и области). Один движок, одни умолчания.
  const product = await serverQuote({ ...base, withMeasure: false, withInstall: false })
  const turnkey = await serverQuote({ ...base, withMeasure: true, withInstall: true })
  const res: QuoteResponse = {
    full: false, total: product.clientTotal, clientFrom: clientPriceFrom(product.clientTotal),
    turnkey: turnkey.clientTotal, turnkeyFrom: clientPriceFrom(turnkey.clientTotal),
    complete: product.complete && turnkey.complete, advice, provenance,
  }
  return withCors(res)
}

export async function OPTIONS() { return corsPreflight() }
