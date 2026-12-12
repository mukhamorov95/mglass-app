import { NextRequest, NextResponse } from 'next/server'
import { ImapFlow } from 'imapflow'
import { createServiceClient } from '@/lib/supabase-service'
import { withCronRun } from '@/lib/cronRuns'
import { inquiryAssignee } from '@/lib/b2b/inquiryNotify'
import { mailbox, parseInquiry } from '@/lib/b2b/yandexMail'

export const maxDuration = 120
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== 'Bearer ' + secret) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  return withCronRun('b2b-yandex', req, async () => {
    const pass = process.env.B2B_YANDEX_IMAP_PASSWORD
    if (!pass) return NextResponse.json({ configured: false })
    const db = createServiceClient()
    const client = new ImapFlow({
      host: 'imap.yandex.ru', port: 993, secure: true, auth: { user: mailbox, pass },
      logger: false, socketTimeout: 25000, disableAutoIdle: true,
    })
    client.on('error', () => client.close())
    let created = 0
    try {
      await client.connect()
      const box = await client.mailboxOpen('INBOX', { readOnly: true })
      const key = 'b2b_yandex_cursor_' + String(box.uidValidity)
      const state = await db.from('ai_settings').select('value').eq('key', key).maybeSingle()
      if (state.error) throw state.error
      // Start with the next incoming email, never import the entire mailbox.
      if (!state.data) {
        const init = await db.from('ai_settings').upsert({ key, value: String(box.uidNext) }, { onConflict: 'key', ignoreDuplicates: true })
        if (init.error) throw init.error
        return NextResponse.json({ initialized: true })
      }
      const start = Number(state.data.value)
      if (!Number.isSafeInteger(start) || start < 1) throw new Error('cursor')
      if (start >= box.uidNext) return NextResponse.json({ created })
      const ids = await client.search({ uid: start + ':' + (box.uidNext - 1) }, { uid: true })
      if (!ids) throw new Error('search')
      const assigned_to = await inquiryAssignee()
      for (const id of ids.slice(0, 30)) {
        const msg = await client.fetchOne(String(id), { source: { start: 0, maxLength: 2_000_000 } }, { uid: true })
        if (!msg || !msg.source) throw new Error('fetch')
        const item = await parseInquiry(msg.source, key + ':' + id)
        if (item) {
          const saved = await db.from('b2b_inquiries').upsert({ ...item, assigned_to },
            { onConflict: 'yandex_message_key', ignoreDuplicates: true }).select('id')
          if (saved.error) throw saved.error
          created += saved.data.length
        }
        const advance = await db.from('ai_settings').update({ value: String(id + 1) }).eq('key', key)
        if (advance.error) throw advance.error
      }
      return NextResponse.json({ created })
    } catch {
      return NextResponse.json({ error: 'Не удалось обработать входящие B2B', created }, { status: 502 })
    } finally { client.close() }
  })
}
