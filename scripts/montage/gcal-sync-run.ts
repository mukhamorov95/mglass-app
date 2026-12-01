// Разовый перенос выездов из выгрузки Google Календаря — тем же конвейером, что у крона
// (/api/cron/gcal-installations). Нужен, пока не задан GCAL_ICS_URL: выгрузка Calendar API
// (events.list, JSON) или файл .ics.
//
//   npx tsx scripts/montage/gcal-sync-run.ts <events.json|calendar.ics> [--dry]
//
// В выгрузке телефоны и адреса клиентов: файл держать вне репозитория.
// Ключи базы берутся из .env.local (ENV_FILE=<путь> — если файл другой).
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { syncInstallations, formatSyncReport, type SyncDb } from '../../lib/installations/gcalSync'
import { eventsFromIcs } from '../../lib/installations/ics'
import type { GcalEventLike } from '../../lib/installations/gcalCard'

const file = process.argv[2]
if (!file) { console.error('usage: gcal-sync-run.ts <events.json|calendar.ics> [--dry]'); process.exit(2) }
const dry = process.argv.includes('--dry')

const env = Object.fromEntries(
  readFileSync(process.env.ENV_FILE ?? '.env.local', 'utf8').split('\n')
    .filter(l => /^[A-Z_0-9]+=/.test(l))
    .map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
) as Record<string, string>

const raw = readFileSync(file, 'utf8')
const events: GcalEventLike[] = file.endsWith('.ics')
  ? eventsFromIcs(raw)
  : (JSON.parse(raw) as { events?: GcalEventLike[] }).events ?? []
if (!events.length) { console.error('в выгрузке нет событий'); process.exit(1) }

const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY) as unknown as SyncDb
const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10)

syncInstallations(db, events, { today, dry }).then(report => {
  console.log(formatSyncReport(report).replace(/<[^>]+>/g, ''))
  if (report.notCards.length) console.log('не карточки:\n  ' + report.notCards.join('\n  '))
}, (e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
})
