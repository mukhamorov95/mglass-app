import type { SupabaseClient } from '@supabase/supabase-js'
import { notifyAdmins } from '@/lib/telegram'

// Утренняя сводка владельцу (решение 09.12.2026): одно сообщение в 09:05 МСК из четырёх
// блоков вместо 8–10 отдельных отчётов кронов, которые владелец не читал.
// Плановый отчёт крона — toDigest(): строка в owner_digest_items, сводка заберёт.
// Авария (данные пропали, сверка упала) — toDigest({ alarm: true }): уходит сразу И
// остаётся строкой в сводке, чтобы утром было видно, что ночью что-то горело.

export type DigestBlock = 'money' | 'sales' | 'shop' | 'decide'

export type DigestItem = {
  source: string
  block: DigestBlock
  title: string
  body?: string | null
  alarm?: boolean
}

export type DigestRow = DigestItem & { id: number; created_at: string }

export const BLOCK_TITLES: Record<DigestBlock, string> = {
  money: '💰 <b>Деньги</b>',
  sales: '📈 <b>Продажи</b>',
  shop: '🏭 <b>Цех</b>',
  decide: '⏳ <b>Ждёт решения</b>',
}
export const BLOCK_ORDER: DigestBlock[] = ['money', 'sales', 'shop', 'decide']

const ENTITIES: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&amp;': '&' }

// HTML Telegram → обычный текст: тег, обрезанный посередине, сломал бы всё сообщение,
// поэтому подробности в сводке идут текстом и заново экранируются.
export function plainText(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&(lt|gt|quot|amp);/g, m => ENTITIES[m])
}

export const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Первая непустая строка отчёта, без тегов и эмодзи-заголовка не трогаем — он и есть подпись.
export function titleOf(html: string): string {
  const first = plainText(html).split('\n').map(s => s.trim()).find(Boolean) ?? ''
  return first.length > 120 ? first.slice(0, 117) + '…' : first
}

// Отчёт «с проблемой» — по тем же значкам, которыми кроны помечают расхождения.
export function hasWarning(html: string): boolean {
  return /[⚠⛔🚨🔴🟠❌]/u.test(html)
}

export async function toDigest(sb: SupabaseClient, item: DigestItem): Promise<void> {
  if (item.alarm) await notifyAdmins(item.body ?? item.title).catch(() => {})
  const { error } = await sb.from('owner_digest_items').insert({
    source: item.source, block: item.block, title: item.title,
    body: item.body ?? null, alarm: item.alarm ?? false,
  })
  // Не записалось — лучше лишнее сообщение, чем тихо потерянный отчёт.
  if (error && !item.alarm) await notifyAdmins(item.body ?? item.title).catch(() => {})
}

export const WARN = '⚠️ '

// Отчёт крона целиком: заголовок — первая строка, тело — весь текст. Если в отчёте
// есть значок проблемы, заголовок получает «⚠️ » — по нему сводка ставит метку.
export function reportItem(source: string, block: DigestBlock, html: string, alarm = false): DigestItem {
  return { source, block, title: (hasWarning(html) ? WARN : '') + titleOf(html), body: html, alarm }
}

const DETAIL_MAX = 600

function details(body: string): string {
  const lines = plainText(body).split('\n').map(s => s.trimEnd())
  const rest = lines.slice(lines.findIndex(l => l.trim()) + 1).join('\n').trim()
  if (!rest) return ''
  const cut = rest.length > DETAIL_MAX ? rest.slice(0, DETAIL_MAX - 1) + '…' : rest
  return `<blockquote expandable>${escapeHtml(cut)}</blockquote>`
}

// Строки блоков сводки. От источника берём только последнюю запись: если сверка
// прошла дважды, владельцу нужен её последний результат, а не оба.
export function digestBlocks(rows: DigestRow[], withDetails = true): Record<DigestBlock, string[]> {
  const latest = new Map<string, DigestRow>()
  for (const r of [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at))) latest.set(r.source, r)
  const out: Record<DigestBlock, string[]> = { money: [], sales: [], shop: [], decide: [] }
  for (const r of latest.values()) {
    const mark = r.alarm ? '🚨 ' : r.title.startsWith(WARN) ? WARN : '• '
    const clean = escapeHtml(plainText(r.title).replace(/^[\p{Extended_Pictographic}️\s]+/u, ''))
    out[r.block].push(`${mark}${clean}${withDetails && r.body ? details(r.body) : ''}`)
  }
  return out
}

export const TG_LIMIT = 4096
