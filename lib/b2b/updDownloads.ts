// Журнал скачиваний УПД (У4 docs/b2b/UPD_FLOW_ROUTE.md): кто и когда брал выданный документ.
//
// Пишется на выдаче документа сервером, а не по клику в браузере: клик — намерение, выдача —
// факт. Запись никогда не роняет сам документ: не записали — документ всё равно отдаём, иначе
// сбой журнала превратился бы в «УПД недоступен».

import type { SupabaseClient } from '@supabase/supabase-js'
import { missingSchema } from '@/lib/b2b/updRegistry'

export type DownloadSide = 'client' | 'us'
export type DownloadKind = 'open' | 'pdf' | 'print'

export type UpdDownload = {
  side: DownloadSide
  kind: DownloadKind
  user_name: string | null
  at: string
}

export type UpdDownloadSummary = {
  /** Последний раз, когда документ взял заказчик. null — клиент его ещё не видел. */
  client: UpdDownload | null
  /** Последний раз, когда документ брали мы. */
  us: UpdDownload | null
  clientCount: number
  usCount: number
}

export const EMPTY_SUMMARY: UpdDownloadSummary = { client: null, us: null, clientCount: 0, usCount: 0 }

/** Записать взятие документа. Ошибку глотаем: журнал не вправе сломать выдачу. */
export async function logUpdDownload(
  svc: SupabaseClient,
  row: { updId: number; orderId: number; side: DownloadSide; kind: DownloadKind; userId?: string | null; userName?: string | null },
): Promise<void> {
  try {
    await svc.from('upd_downloads').insert({
      upd_id: row.updId, b2b_order_id: row.orderId, side: row.side, kind: row.kind,
      user_id: row.userId ?? null, user_name: row.userName ?? null,
    })
  } catch { /* журнал не обязателен для выдачи документа */ }
}

/** Сводка по одному УПД. null — таблицы ещё нет (SQL не выполнен). */
export async function loadUpdDownloads(svc: SupabaseClient, updId: number): Promise<UpdDownloadSummary | null> {
  const { data, error } = await svc.from('upd_downloads')
    .select('side, kind, user_name, at').eq('upd_id', updId).order('at', { ascending: false }).limit(200)
  if (error) {
    if (missingSchema(error)) return null
    throw new Error(error.message)
  }
  return summarize((data ?? []) as UpdDownload[])
}

/**
 * Сводка по нескольким УПД сразу — для реестра бухгалтерии.
 * Пустая карта и «таблицы нет» — разные ответы: null означает «не знаем», а не «никто не брал».
 */
export async function loadUpdDownloadsMap(svc: SupabaseClient, updIds: number[]): Promise<Map<number, UpdDownloadSummary> | null> {
  const ids = [...new Set(updIds.filter(n => Number.isFinite(n)))]
  if (ids.length === 0) return new Map()
  const { data, error } = await svc.from('upd_downloads')
    .select('upd_id, side, kind, user_name, at').in('upd_id', ids).order('at', { ascending: false })
  if (error) {
    if (missingSchema(error)) return null
    throw new Error(error.message)
  }
  const byUpd = new Map<number, UpdDownload[]>()
  for (const r of (data ?? []) as (UpdDownload & { upd_id: number })[]) {
    const k = Number(r.upd_id)
    const list = byUpd.get(k) ?? []
    list.push({ side: r.side, kind: r.kind, user_name: r.user_name, at: r.at })
    byUpd.set(k, list)
  }
  const out = new Map<number, UpdDownloadSummary>()
  for (const id of ids) out.set(id, summarize(byUpd.get(id) ?? []))
  return out
}

/** Строки должны прийти от свежих к старым: первая встреченная сторона и есть последняя. */
export function summarize(rows: UpdDownload[]): UpdDownloadSummary {
  const sorted = [...rows].sort((a, b) => String(b.at).localeCompare(String(a.at)))
  let client: UpdDownload | null = null, us: UpdDownload | null = null
  let clientCount = 0, usCount = 0
  for (const r of sorted) {
    if (r.side === 'client') { clientCount++; if (!client) client = r }
    else if (r.side === 'us') { usCount++; if (!us) us = r }
  }
  return { client, us, clientCount, usCount }
}

/** Короткая подпись для экрана: «клиент взял 03.12», «клиент не брал». */
export function clientTookLabel(s: UpdDownloadSummary | null): string {
  if (!s) return 'неизвестно'
  if (!s.client) return 'клиент не брал'
  const d = new Date(s.client.at).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit' })
  return s.clientCount > 1 ? `клиент брал ${s.clientCount} раза, последний ${d}` : `клиент взял ${d}`
}

/**
 * Сколько дней документ лежит невзятым клиентом. null — брал, либо дата выдачи неизвестна.
 * По этому числу бухгалтерия решает, кому напомнить (рассылку не делаем — только список).
 */
export function daysUntaken(s: UpdDownloadSummary | null, issuedAt: string | null, now: Date = new Date()): number | null {
  if (!s || s.client || !issuedAt) return null
  const ms = now.getTime() - new Date(issuedAt).getTime()
  if (!Number.isFinite(ms) || ms < 0) return null
  return Math.floor(ms / 86400000)
}
