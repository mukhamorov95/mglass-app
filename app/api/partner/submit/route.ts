import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServerClient } from '@/lib/supabase-server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { reviewPartnerQuote, type ReviewItem } from '@/lib/ai-tools/reviewPartnerQuote'
import { notifyAdmins } from '@/lib/telegram'
import { pushNotification } from '@/lib/partnerNotify'
import { denyUnless, resolvePartnerMember } from '@/lib/partnerClient'
import { appUrl } from '@/lib/appUrl'
import { parseOrderNotes } from '@/lib/b2b/orderNotes'
import { previewWriteGuard } from '@/lib/partnerPreview'
import { canSubmitQuote, quoteLockReason, quoteState } from '@/lib/partner/quoteState'
import { notifyUser } from '@/lib/b2b/notifyManager'
import { pickManager, type Review } from '@/lib/b2b/partnerReview'

// Партнёр отправляет свой просчёт в заявку (на проверку менеджеру).
// Просчёт → status='pending_approval'. Только свой просчёт, только если не запущен.
// Заодно прогоняем AI-анализ логики (best-effort) — результат кладём в notes.ai_review
// для менеджера. Цену AI не трогает (её считает наш движок).

export async function POST(req: NextRequest) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })

  const svc = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const blocked = await previewWriteGuard(svc, user.id)
  if (blocked) return blocked
  const pm = await resolvePartnerMember<{ id: number; name: string }>(svc, user.id, 'id,name')
  if (!pm) return NextResponse.json({ error: 'Аккаунт не привязан' }, { status: 403 })
  const client = pm.client
  { const denied = denyUnless(pm.role, 'calc'); if (denied) return denied }

  const body = await req.json().catch(() => ({}))
  const quoteId = Number(body?.quoteId)
  if (!quoteId) return NextResponse.json({ error: 'Не указан просчёт' }, { status: 400 })

  const { data: order } = await svc.from('b2b_orders')
    .select('id,client_id,launched_at,notes,items,updated_at').eq('id', quoteId).maybeSingle()
  if (!order || order.client_id !== client.id) return NextResponse.json({ error: 'Просчёт не найден' }, { status: 404 })
  if (order.launched_at) return NextResponse.json({ error: 'Заказ уже в работе' }, { status: 400 })

  const notes = parseOrderNotes(order.notes)
  if (notes.status === 'pending_approval') return NextResponse.json({ ok: true, already: true })
  // В работу отправляется только черновик: согласованный, обсуждаемый и отклонённый
  // просчёт ведёт менеджер, а отправка перевела бы его обратно «на согласование».
  const qs = quoteState(typeof notes.status === 'string' ? notes.status : null)
  if (!canSubmitQuote(qs)) return NextResponse.json({ error: quoteLockReason(qs) }, { status: 409 })

  // AI-проверка логики просчёта — best-effort, не роняет отправку. Идёт секунды, поэтому
  // RPC сверяет версию заказа под блокировкой перед передачей менеджеру.
  let aiReview: unknown = undefined
  try {
    const rawItems = Array.isArray(order.items) ? (order.items as Record<string, unknown>[]) : []
    const reviewItems: ReviewItem[] = rawItems.map(it => ({
      material: String(it.materialName ?? ''), thickness: Number(it.thickness) || 0,
      width: Number(it.width) || 0, height: Number(it.height) || 0, quantity: Number(it.quantity) || 0,
      hasTempering: !!it.hasTempering, hasFacet: !!it.hasFacet, hasHoles: !!it.hasHoles, shape: String(it.shape ?? 'rect'),
    }))
    const review = await reviewPartnerQuote(reviewItems)
    if (review.summary || review.issues.length) aiReview = review
  } catch { /* AI недоступен — заявка всё равно уходит */ }

  const at = new Date().toISOString()

  // Ответственный менеджер — ему «проверить» в Telegram; время и кому — в notes.review.
  const { data: cl } = await svc.from('b2b_clients').select('manager_user_id').eq('id', client.id).maybeSingle()
  const { data: authors } = await svc.from('b2b_orders').select('created_by').eq('client_id', client.id)
    .neq('source', 'partner').not('created_by', 'is', null).order('id', { ascending: false }).limit(50)
  const managerId = pickManager((cl as { manager_user_id?: string | null } | null)?.manager_user_id, (authors ?? []).map(a => a.created_by as string | null))
  const { data: mgr } = managerId ? await svc.from('users').select('name').eq('id', managerId).maybeSingle() : { data: null }
  const review: Review = { requested_at: at, manager_id: managerId, manager_name: mgr?.name ?? null, telegram: false }
  const { data: transition, error } = await svc.rpc('partner_submit_quote', {
    p_order: quoteId, p_client: client.id, p_version: order.updated_at, p_review: review, p_ai_review: aiReview ?? null,
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (transition === 'already') return NextResponse.json({ ok: true, already: true })
  if (transition === 'missing') return NextResponse.json({ error: 'Просчёт не найден' }, { status: 404 })
  if (transition !== 'submitted') return NextResponse.json({ error: 'Просчёт изменился. Обновите карточку.' }, { status: 409 })

  const base0 = appUrl()
  const telegram = managerId && await notifyUser(managerId,
    `🧾 <b>Проверить заявку из кабинета</b>\n${client.name} отправил просчёт №${quoteId} в работу. Проверьте позиции и согласуйте или запустите.`,
    base0 ? [[{ text: 'Открыть просчёты', url: `${base0}/b2b-quotes` }]] : undefined).catch(() => false)
  if (telegram) {
    const ack = await svc.rpc('partner_review_notified', { p_order: quoteId, p_requested: at })
    if (ack.error) console.error('[partner-submit] notification acknowledgement', quoteId, ack.error.code)
  }

  // Аудит: партнёр отправил просчёт в работу (best-effort, не роняет ответ).
  await svc.from('security_events').insert({
    user_id: user.id, event: 'partner_quote_submitted',
    meta: { orderId: quoteId, clientId: client.id },
  }).then(() => {}, () => {})

  // Подтверждение партнёру в кабинет: заявка получена (best-effort).
  await pushNotification(svc, {
    clientId: client.id, orderId: quoteId, kind: 'submitted',
    title: `Заявка отправлена · №${quoteId}`,
    body: 'Менеджер проверит просчёт и запустит в работу. Статус появится здесь.',
    link: `/partner/order/${quoteId}`,
  }).catch(() => {})

  // Уведомление менеджерам/владельцу в Telegram (best-effort).
  const base = appUrl()
  await notifyAdmins(
    `🧾 <b>Новая заявка от партнёра</b>\n${client.name} отправил просчёт №${quoteId} в работу.` +
    (base ? `\n${base}/b2b-quotes` : ''),
  ).catch(() => {})

  return NextResponse.json({ ok: true })
}
