import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { withCronRun } from '@/lib/cronRuns'
import { glasmenUserId, isGlasmenApiConfigured } from '@/lib/avito/glasmen'
import { listChats, chatMessages, failText } from '@/lib/avito/glasmenMessenger'
import { syncGlasmenChats } from '@/lib/avito/glasmenSync'
import { applyInquiryMessage } from '@/lib/b2b/avitoInquiryApply'
import { notifyAdmins } from '@/lib/telegram'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// Агент приёма заявок GLASMEN. Каждые 10 минут сам читает чаты кабинета через API Авито
// и заводит заявки B2B со светофором. Браузер не нужен, подтверждения владельца не нужны.
// Клиентам ничего не пишет — отправки в этом контуре нет.
//
// Отказ доступа (тариф без Messenger API, протухший ключ) не прячем: про него уходит
// одно сообщение владельцу в сутки, иначе «ноль новых заявок» выглядит как тишина
// на Авито, а не как сломанный доступ.

// Общая таблица ключ-значение (та же, где живёт выключатель бота): отдельная таблица
// под одну метку времени не нужна.
const SILENCE_KEY = 'avito_glasmen_sync_alert_at'
const ALERT_EVERY_MS = 20 * 60 * 60 * 1000

async function alertOncePerDay(svc: ReturnType<typeof createServiceClient>, text: string) {
  const { data } = await svc.from('ai_settings').select('value').eq('key', SILENCE_KEY).maybeSingle()
  const last = data?.value ? Date.parse(String(data.value)) : 0
  if (Number.isFinite(last) && Date.now() - last < ALERT_EVERY_MS) return
  await notifyAdmins(text).catch(e => console.error('[glasmen-sync] алерт не ушёл', e))
  await svc.from('ai_settings').upsert(
    { key: SILENCE_KEY, value: new Date().toISOString() }, { onConflict: 'key' })
}

export async function GET(req: NextRequest) {
  return withCronRun('avito-glasmen-sync', req, async () => {
    const secret = process.env.CRON_SECRET
    if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 })
    }
    const userId = glasmenUserId()
    if (!isGlasmenApiConfigured() || !userId) {
      // Не ошибка: ключи ещё не заведены. Крон отвечает честным «не настроен».
      return NextResponse.json({ ok: true, configured: false, hint: 'нет ключей GLASMEN' })
    }

    const svc = createServiceClient()
    const rep = await syncGlasmenChats({
      ownUserId: userId,
      listChats,
      chatMessages,
      knownChats: async ids => {
        const map = new Map<string, { id: number; lastAt: string | null }>()
        if (!ids.length) return map
        const { data, error } = await svc.from('b2b_inquiries')
          .select('id, avito_chat_id, last_message_at').in('avito_chat_id', ids)
        if (error) { console.error('[glasmen-sync] заявки не прочитаны', error.message); return map }
        for (const r of data ?? []) {
          if (r.avito_chat_id) map.set(r.avito_chat_id as string, {
            id: r.id as number, lastAt: (r.last_message_at as string | null) ?? null,
          })
        }
        return map
      },
      apply: (ev, opts) => applyInquiryMessage(svc, ev, opts),
    })

    if (!rep.ok && rep.fail) {
      const text = `⚠️ <b>Авито GLASMEN: заявки не читаются</b>\n${failText(rep.fail)}\nПока это так, новые заявки в приложение не попадают.`
      await alertOncePerDay(svc, text)
      return NextResponse.json({ ok: false, error: failText(rep.fail) }, { status: 200 })
    }

    return NextResponse.json({
      ok: true,
      chats: rep.chats, chatsWithNews: rep.chatsWithNews, ourOutreach: rep.ourOutreach,
      messages: rep.messages,
      created: rep.created, answered: rep.answered, reopened: rep.reopened,
      duplicates: rep.duplicates, errors: rep.errors,
    })
  })
}
