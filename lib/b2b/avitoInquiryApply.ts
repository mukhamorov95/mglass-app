import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { avitoChatUrl, inquiryNotifyText, type AvitoEvent } from '@/lib/b2b/avitoInquiry'
import { glasmenChatInfo } from '@/lib/avito/glasmen'
import { notifyInquiryRecipients, inquiryAssignee } from '@/lib/b2b/inquiryNotify'
import { statusPatch, type Inquiry } from '@/lib/b2b/inquiries'
import { triageInquiry } from '@/lib/b2b/triageInquiry'

// Одно сообщение из чата GLASMEN → состояние заявки B2B. Общий путь для обоих входов:
// вебхука (app/api/avito/webhook/glasmen) и агента-опросчика (api/cron/avito-glasmen-sync).
// Раньше эта логика жила только в вебхуке; у опросчика была бы своя копия, и две копии
// неизбежно расходятся — поэтому она здесь одна.
//
// Дедуп общий: сообщение, обработанное вебхуком, опросчик не обработает второй раз, и
// наоборот. Ключ — avito_processed_messages.msg_id с префиксом кабинета.

const INQUIRY_COLS = 'id, source, contact_name, company, phone, chat_url, listing, request, status, answered_at, closed_at, lost_reason'
const CLOSED = new Set(['won', 'lost'])

export type ApplyResult =
  | { kind: 'duplicate' }
  | { kind: 'out'; marked: 'answered' | 'logged' | 'no-inquiry' }
  | { kind: 'reopened'; id: number }
  | { kind: 'touched'; id: number }
  | { kind: 'created'; id: number; tier: string | null }
  | { kind: 'raced' }
  | { kind: 'db-error'; message: string }

export type ApplyOpts = {
  /** false — применить молча (догон старой переписки не должен звонить в Telegram). */
  notify?: boolean
  /** Подсказки из списка чатов: когда они есть, лишнего запроса в API не делаем. */
  hint?: { contactName?: string | null; listing?: string | null }
}

export async function applyInquiryMessage(
  svc: SupabaseClient,
  ev: Extract<AvitoEvent, { kind: 'in' | 'out' }>,
  opts: ApplyOpts = {},
): Promise<ApplyResult> {
  const notify = opts.notify !== false
  const logged = await svc.from('glasmen_chat_messages').upsert({
    msg_id:ev.msgId, chat_id:ev.chatId, direction:ev.kind, body:ev.text || '[вложение]', sent_at:ev.at,
  }, {onConflict:'msg_id',ignoreDuplicates:true})
  if (logged.error) return {kind:'db-error',message:logged.error.message}

  const { data: fresh, error: dupErr } = await svc.from('avito_processed_messages')
    .upsert({ msg_id: `glasmen:${ev.msgId}` }, { onConflict: 'msg_id', ignoreDuplicates: true })
    .select('msg_id')
  if (dupErr) return { kind: 'db-error', message: `дедуп: ${dupErr.message}` }
  if (!fresh?.length) return { kind: 'duplicate' }

  const { data: found, error: findErr } = await svc.from('b2b_inquiries')
    .select(INQUIRY_COLS).eq('avito_chat_id', ev.chatId).maybeSingle()
  if (findErr) return { kind: 'db-error', message: `чтение заявки: ${findErr.message}` }
  const cur = found as unknown as Inquiry | null

  if (ev.kind === 'out') {
    // Мы ответили клиенту: первая реакция закрывает таймер 30 минут.
    if (!cur) return { kind: 'out', marked: 'no-inquiry' }
    const {data: welcome} = await svc.from('avito_sales_dispatch').select('body')
      .match({segment:'b2b',chat_id:ev.chatId,action:'welcome'}).maybeSingle()
    const answered = cur.status === 'new' && welcome?.body !== ev.text
    const patch = answered
      ? { ...statusPatch(cur, 'answered', ev.at, null), last_message_at: ev.at }
      : { last_message_at: ev.at }
    const { error } = await svc.from('b2b_inquiries').update(patch).eq('id', cur.id).select('id')
    if (error) return { kind: 'db-error', message: `отметка ответа: ${error.message}` }
    return { kind: 'out', marked: answered ? 'answered' : 'logged' }
  }

  if (cur) {
    // Клиент вернулся в закрытый чат — это новый разговор: в работу и уведомить.
    const reopen = CLOSED.has(cur.status)
    if (!reopen && ev.text?.trim()) {
      const appended = await svc.rpc('ivan_append_inquiry', { p_id: cur.id, p_text: ev.text, p_at: ev.at })
      if (appended.error) return { kind: 'db-error', message: appended.error.message }
      return { kind: 'touched', id: cur.id }
    }
    const patch = reopen
      ? { ...statusPatch(cur, 'new', ev.at, null), answered_at: null, last_message_at: ev.at }
      : { last_message_at: ev.at }
    const { error } = await svc.from('b2b_inquiries').update(patch).eq('id', cur.id).select('id')
    if (error) return { kind: 'db-error', message: `отметка сообщения: ${error.message}` }
    if (reopen && notify) {
      await notifyInquiryRecipients(inquiryNotifyText({ ...cur, request: ev.text || cur.request }, 'again'))
        .catch(e => console.error('[avito-glasmen] уведомление не ушло', e))
    }
    return reopen ? { kind: 'reopened', id: cur.id } : { kind: 'touched', id: cur.id }
  }

  const info = opts.hint?.contactName !== undefined || opts.hint?.listing !== undefined
    ? { contactName: opts.hint.contactName ?? null, listing: opts.hint.listing ?? null }
    : await glasmenChatInfo(ev.chatId)

  const { data: created, error: insErr } = await svc.from('b2b_inquiries').insert({
    source: 'avito',
    contact_name: info.contactName,
    chat_url: avitoChatUrl(ev.chatId),
    listing: info.listing,
    request: ev.text || null,
    avito_chat_id: ev.chatId,
    avito_item_id: ev.itemId,
    last_message_at: ev.at,
    created_by: null,
    assigned_to: await inquiryAssignee(),
  }).select(INQUIRY_COLS).single()
  if (insErr) {
    // Гонка двух первых сообщений одного чата: второе упирается в уникальный индекс.
    if (insErr.code === '23505') return { kind: 'raced' }
    return { kind: 'db-error', message: `создание заявки: ${insErr.message}` }
  }

  const inq = created as unknown as Inquiry
  // Светофор до уведомления: владелец должен из первого сообщения видеть «224 шт»,
  // а не открывать чат, чтобы это выяснить. Упавший разбор заявку не теряет.
  const marked = await triageInquiry(inq.id, ev.text).catch(e => {
    console.error('[avito-glasmen] светофор не отработал', inq.id, e instanceof Error ? e.message : e)
    return null
  })
  if (notify) {
    await notifyInquiryRecipients(inquiryNotifyText(inq, 'new', marked?.line ?? null))
      .catch(e => console.error('[avito-glasmen] уведомление не ушло', e))
  }
  return { kind: 'created', id: inq.id, tier: marked?.triage.tier ?? null }
}
