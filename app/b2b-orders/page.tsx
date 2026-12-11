'use client'

import { useEffect, useRef, useState, useMemo } from 'react'
import { createClient } from '@/lib/supabase-browser'
import { toast, responseError, NETWORK_ERROR } from '@/lib/toast'
import { confirmDialog, promptDialog } from '@/lib/dialog'
import Link from 'next/link'
import { computeProductionSummary, type MatLight } from '@/lib/productionSummary'
import { runCuttingOptimizer, DEFAULT_CUTTING_SETTINGS, type PieceGroup } from '@/lib/cuttingOptimizer'
import { type DetailStages, PRODUCTION_STAGES, calcOrderProgress } from '@/lib/productionStages'
import { materialLabelShort, materialWithKind } from '@/lib/materialLabel'
import { finalTotalOf } from '@/lib/b2b/priceOverride'
import { buildProductionMessage, productionMessageSummary } from '@/lib/b2b/productionMessage'
import { attachOrderDrawing } from '@/lib/b2b/orderDrawingFile'
import { duplicateOrder } from '@/lib/b2b/duplicateOrder'
import { buildClientTimeline } from '@/lib/b2b/clientTimeline'
import { remainderStatus } from '@/lib/b2b/orderPayments'
import { maxFormattedNumber, nextOrderNumber } from '@/lib/b2b/orderNumber'
import { payStatusFromPayments, type OrderPayStatus } from '@/lib/b2b/orderPayStatus'
import { ownCostRemakeOf, ownCostRemakeLabel } from '@/lib/b2b/ownCostRemake'
import type { PaidBy } from '@/lib/b2b/paidBy'
import { writeFailure } from '@/lib/rlsWrite'
import { matchScore } from '@/lib/search/translitMatch'
import ClientPicker from '@/components/ClientPicker'
import { updCardState, type UpdStatus } from '@/lib/b2b/updStatus'
import { loadPointClientIds, pointsFirst } from '@/lib/b2b/points'
import { DAY_PRESETS, clientKeyer, clientOptions, dayPresetRange, summarizeOrders } from '@/lib/b2b/ordersFilter'
import { mskDayKey } from '@/lib/time'
import { daysInWork, daysInWorkLabel, oldestFirst } from '@/lib/b2b/inWorkOrders'
import OrderLookup from '@/components/OrderLookup'
import PointBadge from '@/components/PointBadge'
import { SkeletonTable } from '@/components/ui/Skeleton'
import { filterFacets, filterToSearch, matchesFilter, readFilterFromUrl, type QuoteFilter } from '@/lib/b2b/quoteFilters'
import { sourceLabel } from '@/lib/types'

const STAGES = [
  { key: 'invoice_sent',     label: 'Счёт' },
  { key: 'invoice_paid',     label: 'Оплачен' },
  { key: 'added_to_group',   label: 'В группу' },
  { key: 'printed',          label: 'Распечатан' },
  { key: 'material_ordered', label: 'Материал' },
  { key: 'cut',              label: 'Нарезан' },
  { key: 'edge_processed',   label: 'Кромка' },
  { key: 'drilled',          label: 'Просверлен' },
  { key: 'tempering',        label: 'Закалка' },
  { key: 'packaged',         label: 'Упакован' },
  { key: 'shipped',          label: 'Отгружен' },
] as const

type StageKey = typeof STAGES[number]['key']

const STAGE_FILTERS = [
  { key: 'all',         label: 'Все заказы',   desc: '' },
  { key: 'all_active',  label: 'Все активные', desc: '' },
  { key: 'cut',         label: 'Нарезка',      prev: 'printed'          as StageKey, curr: 'cut'           as StageKey },
  { key: 'edge',        label: 'Кромка',        prev: 'cut'              as StageKey, curr: 'edge_processed' as StageKey },
  { key: 'drill',       label: 'Сверловка',    prev: 'edge_processed'   as StageKey, curr: 'drilled'        as StageKey },
  { key: 'tempering',   label: 'Закалка',      prev: 'drilled'          as StageKey, curr: 'tempering'      as StageKey },
  { key: 'packaging',   label: 'Упаковка',     prev: 'tempering'        as StageKey, curr: 'packaged'       as StageKey },
  { key: 'packed',      label: 'Упакованы',    prev: 'packaged'         as StageKey, curr: 'shipped'        as StageKey },
  { key: 'shipped',     label: 'Отгружены',    prev: 'shipped'          as StageKey, curr: null },
] as const

type MaterialStatus =
  | 'not_checked'
  | 'need_to_buy'
  | 'ordered'
  | 'invoice_received'
  | 'paid'
  | 'shipped'
  | 'received'
  | 'ready'   // ставит цех («Материал есть» во вкладке Материал / Моих задачах)
  | 'needed'  // ставит цех («Нет материала» → заявка в закупку)

const MATERIAL_STATUS_META: Record<MaterialStatus, { label: string; badge: string }> = {
  not_checked:      { label: 'Не проверен',     badge: 'bg-[#f0f0ec] text-[#9a9a95] border-[#e4e4e0]' },
  need_to_buy:      { label: 'Нужно купить',     badge: 'bg-red-50 text-red-700 border-red-200' },
  ordered:          { label: 'Заказан',          badge: 'bg-blue-50 text-blue-700 border-blue-200' },
  invoice_received: { label: 'Счёт получен',     badge: 'bg-amber-50 text-amber-700 border-amber-200' },
  paid:             { label: 'Оплачен',          badge: 'bg-teal-50 text-teal-700 border-teal-200' },
  shipped:          { label: 'В пути / забрать', badge: 'bg-purple-50 text-purple-700 border-purple-200' },
  received:         { label: 'Принят',           badge: 'bg-green-50 text-green-700 border-green-200' },
  ready:            { label: 'Материал есть (цех)',        badge: 'bg-green-50 text-green-700 border-green-200' },
  needed:           { label: 'Нет материала — в закупке (цех)', badge: 'bg-red-50 text-red-700 border-red-200' },
}

const MATERIAL_STATUS_TRIGGERS_ORDERED = new Set<MaterialStatus>([
  'ordered', 'invoice_received', 'paid', 'shipped', 'received',
])

type SheetVariantMin = {
  id: number
  material_id: number
  sheet_width: number
  sheet_height: number
  supplier_id: string | null
  supplier_material_name: string | null
  is_default: boolean
  active: boolean
}

type MatFull = MatLight & {
  id: number
  category?: string | null
  supplier_id?: number | null
  supplier_material_name?: string | null
}

type MatReqGroup = {
  materialKey: string
  materialName: string
  category: string
  thickness: number
  sheetWidth: number | null
  sheetHeight: number | null
  wastePercent: number
  areaM2: number
  weightKg: number
  itemCount: number
  orderNums: string[]
  orderIds: number[]
  unmatched: boolean
  costPrice: number | null
  requiredAreaWithWaste: number
  sheetAreaM2: number | null
  sheetsCount: number | null
  estimatedCost: number | null
  sheetVariantId: number | null
  sheetFormatSource: 'variant_default' | 'variant_first_active' | 'material_fallback'
  supplierId: string | null
  supplierMaterialName: string | null
}

// Отметки, которые с 30.06 никто не ставит (их писала только эта карточка; цех отмечает
// в своём приложении). Показываем, только если уже стоят на заказе, — чтобы их можно было снять.
const LEGACY_STAGES: readonly StageKey[] = ['invoice_sent', 'added_to_group', 'printed', 'material_ordered']

function visibleStages(stages: Partial<Record<StageKey, string | null>> | undefined) {
  return STAGES.filter(s => !LEGACY_STAGES.includes(s.key) || !!stages?.[s.key])
}

type DeadlineControl = {
  reason?: string
  next_action?: string
  responsible?: string
  next_check_date?: string
  updated_at?: string
}

type BulkAction = {
  type: 'bulk_mark_shipped'
  scope: 'production_day_month'
  month_key: string
  order_id: number
  previous_stages: Partial<Record<StageKey, string | null>>
  created_at: string
  created_by: string
}

type NotesData = {
  status?: string
  quote_date?: string
  launched_at?: string
  production_days?: number
  deadline_date?: string
  user_notes?: string
  stages?: Partial<Record<StageKey, string | null>>
  detail_stages?: DetailStages
  material_status?: MaterialStatus
  material_status_updated_at?: string
  material_status_updated_by?: string
  deadline_control?: DeadlineControl
  drawing_url?: string
  bulk_actions?: BulkAction[]
  payment_status?: string
  // этап «Оплачен» поставили деньги: bank — перевод из выписки, advance — списание с аванса
  payment_source?: string | null
  prepayment_amount?: number
}

type Order = {
  quoteFiles: { id: string; file_name: string }[]
  id: number
  client_id: number | null
  client_name: string
  custom_number: string | null
  client_order_number: string | null
  discount_percent: number
  margin_percent: number
  items: unknown[]
  total_area: number
  total_weight: number
  total_cost_net: number
  total_cost_vat?: number | null
  total_sale_inc_vat: number
  total_after_discount: number
  notes: string | null
  created_at: string
  parsedNotes: NotesData
  // Column-level authorship — backed by 20260630_b2b_orders_authorship.sql.
  // Optional/nullable so the UI keeps working against pre-migration rows.
  created_by_name?:     string | null
  source?:              string | null   // 'partner' — посчитал клиент в своём кабинете
  launched_at?:         string | null
  launched_by_name?:    string | null
  launched_by_user_id?: string | null
  converted_by_name?:   string | null
  updated_by_name?:     string | null
  updated_at?:          string | null
}

// Effective launch date: prefer the new column, fall back to JSON notes.
// Returns null when neither has it — caller decides if it should treat the
// order as "not yet launched" or use a fallback like created_at for display.
function effectiveLaunchDate(o: Order): string | null {
  if (o.launched_at) return o.launched_at
  if (o.parsedNotes.launched_at) return o.parsedNotes.launched_at
  return null
}

// "Who launched" name with fallback chain.
function getLaunchedByName(o: Order): string | null {
  return o.launched_by_name ?? null
}

// "Who calculated" name with notes fallback for legacy rows.
function getCreatedByName(o: Order): string | null {
  if (o.created_by_name) return o.created_by_name
  const mn = o.parsedNotes && (o.parsedNotes as Record<string, unknown>).manager_name
  return typeof mn === 'string' ? mn : null
}

function parseNotes(notes: string | null): NotesData {
  if (!notes) return {}
  try {
    const p = JSON.parse(notes)
    if (typeof p === 'object' && p !== null) return p as NotesData
  } catch {}
  return {}
}

function getFinalPrice(order: Order): number {
  return finalTotalOf(order)
}

function getDeadline(launched_at: string | undefined, production_days: number | undefined): Date | null {
  if (!launched_at || !production_days) return null
  const d = new Date(launched_at)
  d.setDate(d.getDate() + production_days)
  return d
}

type DeadlineStatus = 'overdue' | 'today' | 'tomorrow' | 'normal' | 'ready' | 'shipped' | 'unknown'

const DEADLINE_FILTER_OPTIONS: { key: DeadlineStatus | 'all'; label: string }[] = [
  { key: 'all',      label: 'Все' },
  { key: 'overdue',  label: 'Просрочены' },
  { key: 'today',    label: 'Сегодня' },
  { key: 'tomorrow', label: 'Завтра' },
  { key: 'normal',   label: 'В сроке' },
  { key: 'ready',    label: 'Готовы' },
  { key: 'shipped',  label: 'Отгружены' },
  { key: 'unknown',  label: 'Без срока' },
]

const DEADLINE_BADGE: Record<DeadlineStatus, string> = {
  overdue:  'bg-red-50 text-red-600',
  today:    'bg-amber-50 text-amber-700',
  tomorrow: 'bg-yellow-50 text-yellow-700',
  normal:   'bg-[#f0f0ec] text-[#6b6b66]',
  ready:    'bg-emerald-50 text-emerald-700',
  shipped:  'bg-emerald-50 text-emerald-700',
  unknown:  'bg-[#f8f8f7] text-[#b0b0aa]',
}

const DEADLINE_RISK_ORDER: Record<DeadlineStatus | 'all', number> = {
  overdue: 0, today: 1, tomorrow: 2, normal: 3, ready: 4, shipped: 5, unknown: 6, all: 7,
}

function getPlannedReadyDate(pn: NotesData, createdAt: string): Date {
  if (pn.deadline_date) return new Date(pn.deadline_date)   // явный срок сдачи — приоритет
  const explicit = getDeadline(pn.launched_at, pn.production_days)
  if (explicit) return explicit
  if (pn.launched_at) {
    const d = new Date(pn.launched_at)
    d.setDate(d.getDate() + 7)
    return d
  }
  const d = new Date(createdAt)
  d.setDate(d.getDate() + 10)
  return d
}

function getDeadlineStatus(order: Order): {
  status: DeadlineStatus
  label: string
  plannedReadyDate: string | null
  daysDiff: number | null
} {
  const pn = order.parsedNotes
  const stages = pn.stages ?? {}
  if (stages.shipped)  return { status: 'shipped', label: 'Отгружен',         plannedReadyDate: null, daysDiff: null }
  if (stages.packaged) return { status: 'ready',   label: 'Готов / упакован', plannedReadyDate: null, daysDiff: null }
  const planned = getPlannedReadyDate(pn, order.created_at)
  const today   = new Date(); today.setHours(0, 0, 0, 0)
  const planDay = new Date(planned); planDay.setHours(0, 0, 0, 0)
  const daysDiff = Math.round((planDay.getTime() - today.getTime()) / 86400000)
  const plannedReadyDate = planned.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric' })
  if (daysDiff < 0)  return { status: 'overdue',  label: `Просрочен на ${Math.abs(daysDiff)} дн.`, plannedReadyDate, daysDiff }
  if (daysDiff === 0) return { status: 'today',   label: 'Срок сегодня',                           plannedReadyDate, daysDiff }
  if (daysDiff === 1) return { status: 'tomorrow', label: 'Срок завтра',                            plannedReadyDate, daysDiff }
  return { status: 'normal', label: 'В сроке', plannedReadyDate, daysDiff }
}

function hasDeadlineControl(order: Order): boolean {
  const dc = order.parsedNotes.deadline_control
  return Boolean(dc?.reason || dc?.next_action)
}

function requiresDeadlineControl(order: Order): boolean {
  const status = getDeadlineStatus(order).status
  return (status === 'overdue' || status === 'today' || status === 'tomorrow') && !hasDeadlineControl(order)
}

const MONTH_NAMES = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь']
const fmt = (n: number) => (n ?? 0).toLocaleString('ru-RU') + ' ₽'
// Этап 9: номер выданного УПД, нужен ли УПД и включена ли серия. Ошибка не мешает списку —
// без статуса кнопка УПД остаётся обычной.
function fetchUpdStatus(ids: number[]): Promise<UpdStatus | null> {
  if (!ids.length) return Promise.resolve(null)
  return fetch(`/api/b2b-orders/upd-status?ids=${ids.slice(0, 2000).join(',')}`)
    .then(r => r.ok ? r.json() : null)
    .then((j: UpdStatus | null) => j?.series ? j : null)
    .catch(() => null)
}

function fmtDate(s: string) {
  return new Date(s).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric' })
}

function paidSourceLabel(source: string | null | undefined): string {
  return source === 'advance' ? 'с аванса клиента' : 'по выписке банка'
}

function stageTitle(key: StageKey, doneDate: string | null | undefined, source: string | null | undefined, todo: string): string {
  if (!doneDate) return todo
  if (key === 'invoice_paid' && source) return `Оплачен ${paidSourceLabel(source)} ${fmtDate(doneDate)}`
  return `Выполнено: ${doneDate}`
}

function tomorrowDateStr() {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return d.toISOString().split('T')[0]
}

function getOrderMonthKey(order: Order): string {
  const pn = order.parsedNotes
  const dateStr = pn.launched_at || order.created_at
  const d = new Date(dateStr)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function formatMonthKey(key: string): string {
  const [year, month] = key.split('-')
  return `${MONTH_NAMES[parseInt(month) - 1]} ${year}`
}

// Метка в строке — только то, что подтверждают платежи. Ноль платежей — «оплата не заведена»
// (A23), а не доказанный долг: красной метки на нём нет, в шапке он идёт в «без платежей».
const PAY_BADGE: Record<OrderPayStatus, { label: string; cls: string } | null> = {
  paid:    { label: 'Оплачен',    cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  partial: { label: 'Частично',   cls: 'bg-amber-50 text-amber-700 border border-amber-200' },
  unpaid:  null,
  unknown: null,
  own_cost: { label: 'За счёт M GLASS', cls: 'bg-[#eef2fb] text-[#3a55a0] border border-[#d5def3]' },
}

// Поиск по номеру и клиенту. Заказы без custom_number идентифицируются по id (в ленте
// показаны как 05066 = падинг id), поэтому ищем и по id, нормализуя ведущие нули.
function matchesSearch(o: Order, raw: string): boolean {
  const q = raw.trim().toLowerCase()
  if (!q) return true
  const qn = q.replace(/\D/g, '').replace(/^0+/, '')
  return (
    o.client_name.toLowerCase().includes(q) ||
    (o.custom_number ?? '').toLowerCase().includes(q) ||
    (o.client_order_number ?? '').toLowerCase().includes(q) ||
    getOrderNum(o.parsedNotes).toLowerCase().includes(q) ||
    (qn !== '' && String(o.id).includes(qn)) ||
    // Клиент — в обоих алфавитах (О8): «шо» находит Shower Glass, «гласс» — M GLASS.
    (/\p{L}/u.test(q) && matchScore(q, [o.client_name]) > 0)
  )
}

const rub = (n: number) => Math.round(n).toLocaleString('ru-RU')
const launchedDay = (o: Order) => o.parsedNotes.launched_at ?? o.created_at.slice(0, 10)

function getOrderNum(pn: NotesData): string {
  const notes = pn.user_notes ?? ''
  const m = notes.match(/[Зз]аказ\s*([\w\-]+)/)
  return m ? m[1] : ''
}

// Progress is tracked per position (itemIndex), not per piece count.
// A position with quantity=13 counts as 1, not 13 — detail_stages is keyed by itemIndex.
// Future: source will move to b2b_order_details table.
type ProgressItem = { hasTempering?: boolean; materialName?: string; category?: string }

function getProductionProgress(order: Order) {
  const orderProg  = calcOrderProgress(
    order.items as ProgressItem[],
    order.parsedNotes.detail_stages ?? {},
  )
  const { items, totalItems } = orderProg

  // Items with tempering applicable have totalStages === PRODUCTION_STAGES.length (5),
  // items without have one fewer stage (4).
  const temperingTotal = items.filter(p => p.totalStages === PRODUCTION_STAGES.length).length

  const stages = PRODUCTION_STAGES.map(st => ({
    key:   st.key,
    label: st.label,
    done:  items.filter(p => (p.completedKeys as string[]).includes(st.key)).length,
    total: st.key === 'tempering' ? temperingTotal : totalItems,
  })).filter(s => s.key !== 'tempering' || s.total > 0)

  const problemCount = items.filter(p => p.hasProblem).length
  const hasAnyMark   = items.some(p => p.doneStages > 0 || p.hasProblem)

  // Weighted percentage: total done stage-slots / total possible stage-slots
  const totalDone     = stages.reduce((sum, s) => sum + s.done, 0)
  const totalPossible = stages.reduce((sum, s) => sum + s.total, 0)
  const progressPct   = totalPossible > 0 ? Math.round(totalDone / totalPossible * 100) : 0

  return { stages, problemCount, hasAnyMark, progressPct }
}

// Последний пройденный этап — вместо процента в строке. Процента честно не посчитать:
// отметки заказа неполные (4 из 10 не ставят с 30.06), по деталям цех отмечает не всё —
// упакованные заказы показывали 30–50 % в обоих вариантах (замер 07.10).
function lastStageLabel(stages: Partial<Record<StageKey, string | null>> | undefined): string | null {
  for (let i = STAGES.length - 1; i >= 0; i--) if (stages?.[STAGES[i].key]) return STAGES[i].label
  return null
}

// ── Production board ──────────────────────────────────────────────────────────
// Counts active (non-shipped, non-quote) orders by production state.
// Uses calcOrderProgress — single source of truth. No new API calls.

type BoardBucket = 'not_started' | 'in_progress' | 'ready_for_tempering' | 'on_packaging' | 'packed'
type ProductionBoardFilter = BoardBucket | 'problems' | 'in_work' | null

function classifyOrderForBoard(order: Order): { bucket: BoardBucket; problemCount: number } {
  const prog = calcOrderProgress(
    order.items as ProgressItem[],
    order.parsedNotes.detail_stages ?? {},
  )
  const { items, packedItems, totalItems } = prog

  const problemCount = items.filter(p => p.hasProblem).length

  if (totalItems === 0) return { bucket: 'not_started', problemCount }

  // All items packaged
  if (packedItems === totalItems) return { bucket: 'packed', problemCount }

  // No marks at all
  const hasAnyMark = items.some(p => p.doneStages > 0 || p.hasProblem)
  if (!hasAnyMark) return { bucket: 'not_started', problemCount }

  // All items awaiting packaging or already packaged
  const awaitingPackaging = items.filter(p => !p.packagingDone && p.doneStages >= p.totalStages - 1)
  if (awaitingPackaging.length + packedItems === totalItems) {
    return { bucket: 'on_packaging', problemCount }
  }

  // All tempering items have cutting+polishing done but tempering not yet done
  const temperingItems = items.filter(p => p.totalStages === PRODUCTION_STAGES.length)
  if (temperingItems.length > 0 && temperingItems.every(p => {
    const keys = p.completedKeys as string[]
    return keys.includes('cutting') && keys.includes('polishing') && !keys.includes('tempering')
  })) {
    return { bucket: 'ready_for_tempering', problemCount }
  }

  return { bucket: 'in_progress', problemCount }
}

const BOARD_SLOTS: { bucket: BoardBucket; label: string; numCls: string; bgCls: string; borderCls: string; ringCls: string }[] = [
  { bucket: 'not_started',         label: 'Не начато',  numCls: 'text-[#6b6b66]',  bgCls: 'bg-[#f8f8f7]',  borderCls: 'border-[#e4e4e0]',   ringCls: 'ring-[#9a9a95]'   },
  { bucket: 'in_progress',         label: 'В процессе', numCls: 'text-amber-700',   bgCls: 'bg-amber-50',    borderCls: 'border-amber-200',   ringCls: 'ring-amber-400'   },
  { bucket: 'ready_for_tempering', label: 'К закалке',  numCls: 'text-orange-700',  bgCls: 'bg-orange-50',   borderCls: 'border-orange-200',  ringCls: 'ring-orange-400'  },
  { bucket: 'on_packaging',        label: 'Упаковка',   numCls: 'text-purple-700',  bgCls: 'bg-purple-50',   borderCls: 'border-purple-200',  ringCls: 'ring-purple-400'  },
  { bucket: 'packed',              label: 'Упаковано',  numCls: 'text-blue-700',    bgCls: 'bg-blue-50',     borderCls: 'border-blue-200',    ringCls: 'ring-blue-400'    },
]

const BOARD_FILTER_LABELS: Record<NonNullable<ProductionBoardFilter>, string> = {
  not_started:         'Не начато',
  in_progress:         'В процессе',
  ready_for_tempering: 'К закалке',
  on_packaging:        'Упаковка',
  packed:              'Упаковано',
  problems:            'Проблемы',
  in_work:             'В работе — сверху самые старые',
}

// «В работе» — одна функция для цифры в шапке и для списка по клику: всё, что ещё не отгружено
// и не упаковано целиком. Упакованное лежит на складе — это не «в работе» (владелец 21.10).
function isInWork(o: Order): boolean {
  return !o.parsedNotes.stages?.shipped && o.parsedNotes.status !== 'quote' && classifyOrderForBoard(o).bucket !== 'packed'
}

function matchesBoardFilter(o: Order, f: NonNullable<ProductionBoardFilter>): boolean {
  if (f === 'in_work') return isInWork(o)
  const { bucket, problemCount } = classifyOrderForBoard(o)
  return f === 'problems' ? problemCount > 0 : bucket === f
}

const launchDayOf = (o: Order) => effectiveLaunchDate(o) ?? mskDayKey(o.created_at)

function ProductionBoard({
  orders,
  activeFilter,
  onFilterChange,
}: {
  orders: Order[]
  activeFilter: ProductionBoardFilter
  onFilterChange: (f: ProductionBoardFilter) => void
}) {
  const active = orders.filter(o => {
    const stages = o.parsedNotes.stages ?? {}
    return !stages.shipped && o.parsedNotes.status !== 'quote'
  })
  if (active.length === 0) return null

  // Counts always reflect ALL active orders, independent of current filter
  const counts: Record<BoardBucket, number> = {
    not_started: 0, in_progress: 0, ready_for_tempering: 0, on_packaging: 0, packed: 0,
  }
  let totalProblems = 0
  for (const o of active) {
    const { bucket, problemCount } = classifyOrderForBoard(o)
    counts[bucket]++
    totalProblems += problemCount
  }

  return (
    <div className="mb-3">
      <p className="text-[10px] font-semibold uppercase tracking-widest text-[#9a9a95] mb-2">
        Производственное табло
        <span className="ml-2 font-normal text-[#c4c4be] normal-case tracking-normal">· {active.length} заказов</span>
      </p>
      <div className="flex flex-wrap gap-2">
        {BOARD_SLOTS.map(slot => {
          const isActive = activeFilter === slot.bucket
          return (
            <button
              key={slot.bucket}
              onClick={() => onFilterChange(isActive ? null : slot.bucket)}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border transition-all ${slot.bgCls} ${slot.borderCls} ${
                isActive
                  ? `ring-2 ring-offset-1 ${slot.ringCls} shadow-sm`
                  : 'hover:shadow-sm hover:brightness-95 cursor-pointer'
              }`}
            >
              <span className={`text-[11px] font-medium ${slot.numCls}`}>{slot.label}</span>
              <span className={`text-[17px] font-bold font-mono leading-none ${slot.numCls}`}>{counts[slot.bucket]}</span>
            </button>
          )
        })}
        {totalProblems > 0 && (() => {
          const isActive = activeFilter === 'problems'
          return (
            <button
              onClick={() => onFilterChange(isActive ? null : 'problems')}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border transition-all bg-red-50 border-red-200 ${
                isActive
                  ? 'ring-2 ring-offset-1 ring-red-400 shadow-sm'
                  : 'hover:shadow-sm cursor-pointer'
              }`}
            >
              <span className="text-[11px] font-medium text-red-700">Проблемы</span>
              <span className="text-[17px] font-bold font-mono leading-none text-red-700">{totalProblems}</span>
            </button>
          )
        })()}
      </div>
    </div>
  )
}

export default function B2BOrdersPage() {
  const [orders, setOrders] = useState<Order[]>([])
  // Клиенты-точки на рынке: их заказы — с пометкой и первыми в срочных группах и фильтрах.
  const [pointClients, setPointClients] = useState<Set<number>>(new Set())
  // «Просчитал» и «Откуда» — как в B2B Расчётах, выбор в адресе (?by=…&src=avito).
  const [filter, setFilterState] = useState<QuoteFilter>(() => typeof window === 'undefined' ? { by: null, src: null } : readFilterFromUrl(window.location.search))
  const [clientSource, setClientSource] = useState<Map<number, string>>(new Map())
  function setFilter(next: QuoteFilter) {
    setFilterState(next)
    window.history.replaceState(null, '', window.location.pathname + filterToSearch(window.location.search, next))
  }
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [expandedMonths, setExpandedMonths] = useState<Set<string>>(new Set())
  const [expandedYears, setExpandedYears] = useState<Set<number>>(new Set())

  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [deleting, setDeleting] = useState(false)

  const [editNumId, setEditNumId]           = useState<number | null>(null)
  const [editCustomNum, setEditCustomNum]   = useState('')
  const [editClientNum, setEditClientNum]   = useState('')
  const [savingNum, setSavingNum]           = useState(false)
  // Правка итоговой суммы запущенного заказа (владелец; вверх и вниз)
  const [editTotalId, setEditTotalId]       = useState<number | null>(null)
  const [editTotalVal, setEditTotalVal]     = useState('')
  const [savingTotal, setSavingTotal]       = useState(false)
  const [totalErr, setTotalErr]             = useState<string | null>(null)

  // Production extras
  const [materials, setMaterials]     = useState<MatFull[]>([])
  const [variantsByMaterialId, setVariantsByMaterialId] = useState<Record<number, SheetVariantMin[]>>({})
  const [managerCode, setManagerCode] = useState<number>(0)
  const [canDelete, setCanDelete]     = useState(false)
  const [isOwner, setIsOwner]         = useState(false)   // admin/ceo — видят экономику заказа
  const [generatingNum, setGeneratingNum] = useState<number | null>(null)
  const [nowTs, setNowTs]             = useState(0)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNowTs(Date.now())
  }, [])
  const [copiedMsgId, setCopiedMsgId] = useState<number | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<number>>(new Set())
  const [showMaterialReq, setShowMaterialReq]   = useState(false)
  const [creatingPurchaseOrder, setCreatingPurchaseOrder] = useState(false)
  const [dcSaving, setDcSaving] = useState<number | null>(null)
  const [productionDayMode, setProductionDayMode] = useState(false)
  const [showOnlyNeedsControl, setShowOnlyNeedsControl] = useState(false)
  // A23: оплачено по заказам — из payments (деньги, не notes). null — ещё не загрузилось.
  const [paidByOrderId, setPaidByOrderId] = useState<Record<number, number> | null>(null)
  // Кто отметил оплату — подпись к метке «Оплачен» (последний живой платёж заказа)
  const [paidWho, setPaidWho] = useState<Record<number, PaidBy>>({})
  const [paidErr, setPaidErr] = useState<string | null>(null)
  const getOrderPayStatus = (o: Order): OrderPayStatus =>
    ownCostRemakeOf(o.parsedNotes) ? 'own_cost' : payStatusFromPayments(getFinalPrice(o), paidByOrderId ? (paidByOrderId[o.id] ?? 0) : undefined)
  // Подтверждение отгрузки при неоплаченном остатке (не блок, второй клик).
  const [shipConfirmId, setShipConfirmId] = useState<number | null>(null)
  // Чем оплатили: спрашиваем у менеджера, потому что от этого зависит УПД (наличные — не выписываем).
  const [payAsk, setPayAsk] = useState<{ id: number; label: string } | null>(null)
  // Этап 9: УПД у заказов — номер выданного и «Выдать УПД» у отгруженного. Пусто, пока не загрузилось.
  const [updStatus, setUpdStatus] = useState<UpdStatus | null>(null)

  // УПД выдают на отдельной вкладке: вернулись к списку — номер должен появиться без перезагрузки.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== 'visible') return
      fetchUpdStatus(orders.map(o => o.id)).then(st => { if (st) setUpdStatus(st) })
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [orders])

  // А17: рекламация по заказу — состояние заказа (notes.claim), не отдельный документ.
  const [claimOpenId, setClaimOpenId] = useState<number | null>(null)
  const [claimReason, setClaimReason] = useState('бой')
  const [claimFault, setClaimFault]   = useState('unknown')
  const [claimComment, setClaimComment] = useState('')
  const [claimCost, setClaimCost] = useState('')
  const [claimSaving, setClaimSaving] = useState(false)
  async function saveClaim(orderId: number, action: 'open' | 'close') {
    setClaimSaving(true)
    try {
      const r = await fetch(`/api/b2b-orders/${orderId}/claim`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action, reason: claimReason, fault: claimFault,
          comment: claimComment.trim() || null, cost: Number(claimCost) || 0,
        }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { toast.error(j.error || 'Не удалось сохранить'); return }
      setOrders(prev => prev.map(o => o.id === orderId
        ? { ...o, parsedNotes: { ...o.parsedNotes, claim: j.claim } as typeof o.parsedNotes }
        : o))
      setClaimOpenId(null); setClaimComment(''); setClaimCost('')
      toast.success(action === 'close' ? 'Рекламация закрыта' : 'Рекламация зафиксирована')
    } finally { setClaimSaving(false) }
  }

  // А16: логистика отгрузки. Способ получения партнёр может выбрать сам в кабинете —
  // пишем в тот же notes.delivery, чтобы запись была одна.
  const [deliverySaving, setDeliverySaving] = useState<number | null>(null)
  const [deliveryAddr, setDeliveryAddr] = useState<Record<number, string>>({})
  async function saveDelivery(orderId: number, patch: { method?: 'pickup' | 'delivery'; status?: string; address?: string; date?: string }) {
    setDeliverySaving(orderId)
    try {
      const r = await fetch(`/api/b2b-orders/${orderId}/delivery`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { toast.error(j.error || 'Не удалось сохранить'); return }
      setOrders(prev => prev.map(o => o.id === orderId
        ? { ...o, parsedNotes: { ...o.parsedNotes, delivery: j.delivery } as typeof o.parsedNotes }
        : o))
      toast.success('Логистика обновлена')
    } finally { setDeliverySaving(null) }
  }

  // А3: повтор заказа — новый просчёт с теми же позициями и ценами, которые клиент
  // уже согласовал. Номера, оплаты и следы запуска не тащим: это новый черновик.
  const [repeating, setRepeating] = useState<number | null>(null)
  // Производственное сообщение — одной кнопкой из строки и из карточки (раньше: раскрыть
  // заказ, пролистать вниз, раскрыть блок). «Скопировано» — только когда буфер принял текст.
  async function copyProductionMessage(order: Order, openTelegram = false) {
    const text = buildProductionMessage(order)
    let copied = true
    try { await navigator.clipboard.writeText(text) } catch { copied = false }
    if (openTelegram) window.open(`https://t.me/share/url?url=${encodeURIComponent('MGlass')}&text=${encodeURIComponent(text)}`, '_blank')
    if (copied) {
      setCopiedMsgId(order.id)
      setTimeout(() => setCopiedMsgId(id => (id === order.id ? null : id)), 2000)
      toast.success('Производственное сообщение скопировано', { detail: productionMessageSummary(order) })
    } else if (!openTelegram) {
      await promptDialog({
        title: 'Скопируйте производственное сообщение',
        text: 'Буфер обмена недоступен — текст выделен, скопируйте его (⌘C / Ctrl+C).',
        defaultValue: text, multiline: true, confirmLabel: 'Готово',
      })
    }
  }

  function msgRowButton(order: Order) {
    const done = copiedMsgId === order.id
    return (
      <button
        onClick={e => { e.stopPropagation(); copyProductionMessage(order) }}
        title="Скопировать производственное сообщение"
        aria-label="Скопировать производственное сообщение"
        className={`text-[12px] leading-none px-1.5 py-1 rounded-md border transition-colors ${done ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-[#e4e4e0] bg-white text-[#6b6b66] hover:border-[#111110] hover:text-[#111110]'}`}>
        {done ? '✓' : '📋'}
      </button>
    )
  }

  // УПД в строке: номер выданного или «Выдать УПД» у отгруженного, которому он нужен (этап 9).
  function updRowChip(order: Order) {
    const u = updCardState(order.id, !!order.parsedNotes.stages?.shipped, updStatus)
    if (u.kind === 'none') return null
    return (
      <Link href={`/b2b-quotes/${order.id}/upd`} target="_blank" onClick={e => e.stopPropagation()}
        title={u.kind === 'issued' ? `УПД № ${u.number} от ${fmtDate(u.docDate)} выдан` : 'Заказ отгружен, УПД не выдан'}
        className={`text-[10px] leading-none font-medium px-1.5 py-1 rounded-md border whitespace-nowrap transition-colors ${u.kind === 'issued' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-300 bg-amber-50 text-amber-800 hover:border-amber-500'}`}>
        {u.kind === 'issued' ? `УПД ${u.number}` : 'Выдать УПД'}
      </Link>
    )
  }

  const [uploadingDrawing, setUploadingDrawing] = useState<number | null>(null)
  async function attachDrawing(id: number, file: File) {
    setUploadingDrawing(id)
    try {
      const path = await attachOrderDrawing(id, file)
      setOrders(prev => prev.map(o => o.id === id ? { ...o, parsedNotes: { ...o.parsedNotes, drawing_url: path } } : o))
      toast.success('Чертёж прикреплён')
    } catch (error) {
      toast.error('Не удалось прикрепить чертёж', { detail: error instanceof Error ? error.message : NETWORK_ERROR })
    } finally {
      setUploadingDrawing(null)
    }
  }

  async function repeatOrder(order: Order) {
    setRepeating(order.id)
    try {
      const sb = createClient()
      const { data: { user } } = await sb.auth.getUser()
      let managerName: string | null = null
      if (user?.id) {
        const { data: prof } = await sb.from('users').select('name').eq('id', user.id).maybeSingle()
        managerName = (prof?.name as string | null) ?? user.email ?? null
      }
      const { data, error } = await duplicateOrder(sb, order, { managerName, repeatedFrom: order.id })
      if (error || !data) {
        toast.error('Не удалось повторить заказ', error ? { detail: error } : undefined)
        return
      }
      toast.success(`Создан просчёт #${data.id} — открываю просчёты`)
      setTimeout(() => { window.location.href = '/b2b-quotes' }, 900)
    } finally { setRepeating(null) }
  }

  function startEditNum(order: Order) {
    setEditNumId(order.id)
    setEditCustomNum(order.custom_number ?? '')
    setEditClientNum(order.client_order_number ?? '')
  }

  async function saveNum(orderId: number) {
    setSavingNum(true)
    try {
      const sb = createClient()
      // RLS молча отбирает 0 строк — судим по вернувшимся строкам, а не по отсутствию ошибки.
      const fail = writeFailure(await sb.from('b2b_orders').update({
        custom_number: editCustomNum.trim() || null,
        client_order_number: editClientNum.trim() || null,
      }).eq('id', orderId).select('id'))
      if (fail) { toast.error('Номер не сохранён', { detail: `${fail}. Номер остался в поле — нажмите ещё раз.` }); return }
      setOrders(prev => prev.map(o => o.id === orderId
        ? { ...o, custom_number: editCustomNum.trim() || null, client_order_number: editClientNum.trim() || null }
        : o
      ))
      setEditNumId(null)
    } catch {
      toast.error('Номер не сохранён', { detail: NETWORK_ERROR })
    } finally { setSavingNum(false) }
  }

  // Владелец меняет итог заказа: серверный роут пересчитывает все позиции
  // пропорционально (НДС/маржа заново), синхронит реестр продаж.
  // Вверх тоже: продали дороже, чем просчитали — обычное дело, заказ должен
  // показывать реальную сумму сделки, а не ту, что вышла из калькулятора.
  async function saveOrderTotal(orderId: number, oldTotal: number) {
    setTotalErr(null)
    const nt = Math.round(Number(editTotalVal))
    if (!nt || nt <= 0) { setTotalErr('Введите сумму'); return }
    if (nt === Math.round(oldTotal)) { setTotalErr('Сумма та же'); return }
    setSavingTotal(true)
    try {
      const res = await fetch(`/api/b2b-orders/${orderId}/adjust-total`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newTotal: nt }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) { setTotalErr(json.error || 'Ошибка'); return }
      setEditTotalId(null); setEditTotalVal('')
      await loadOrders()
    } catch {
      setTotalErr('Сеть недоступна')
    } finally { setSavingTotal(false) }
  }

  async function generateNumber(orderId: number) {
    setGeneratingNum(orderId)
    try {
      const sb = createClient()
      // Все номера, постранично: одним запросом приходила 1000 из ~3700 в случайном порядке,
      // максимум брался из случайной выборки — и номер повторялся.
      const numbers: string[] = []
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb.from('b2b_orders').select('id, custom_number')
          .not('custom_number', 'is', null).order('id').range(from, from + 999)
        if (error) { toast.error('Номер не подобран', { detail: `${error.message}. Попробуйте ещё раз.` }); return }
        numbers.push(...(data ?? []).map(o => String(o.custom_number)))
        if (!data || data.length < 1000) break
      }
      let maxNum = maxFormattedNumber(numbers)
      if (maxNum === null) {
        const { count, error } = await sb.from('b2b_orders').select('id', { count: 'exact', head: true })
        if (error) { toast.error('Номер не подобран', { detail: `${error.message}. Попробуйте ещё раз.` }); return }
        maxNum = (count ?? 0) + 999
      }

      const newNum = nextOrderNumber(maxNum, managerCode)
      const order = orders.find(o => o.id === orderId)
      if (order) {
        setEditNumId(orderId)
        setEditCustomNum(newNum)
        setEditClientNum(order.client_order_number ?? '')
      }
    } finally {
      setGeneratingNum(null)
    }
  }

  async function handleDelete() {
    if (!deletingId) return
    setDeleting(true)
    const fail = writeFailure(await createClient()
      .from('b2b_orders')
      .update({ archived_at: new Date().toISOString() })
      .eq('id', deletingId).select('id'), 'delete')
    if (fail) { toast.error('Заказ не убран в архив', { detail: fail }); setDeleting(false); return }
    setOrders(prev => prev.filter(o => o.id !== deletingId))
    if (expanded === deletingId) setExpanded(null)
    setDeletingId(null)
    setDeleting(false)
  }

  const [search, setSearch] = useState('')
  // Поиск всегда идёт по всем заказам (владелец 05.11): начало ввода снимает фильтры, очистка возвращает их.
  const filtersBeforeSearch = useRef<{ stage: string; deadline: DeadlineStatus | 'all'; board: ProductionBoardFilter } | null>(null)
  const [clientKey, setClientKey] = useState('')
  const [stageFilter, setStageFilter] = useState('all_active')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [deadlineFilter, setDeadlineFilter] = useState<DeadlineStatus | 'all'>('all')
  // «В работе» — в адресе (?board=in_work): кнопка «назад» из карточки заказа возвращает в тот же список.
  const [boardFilter, setBoardFilterState] = useState<ProductionBoardFilter>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('board') === 'in_work' ? 'in_work' : null)
  function changeSearch(next: string) {
    const was = search.trim() !== '', now = next.trim() !== ''
    if (!was && now) {
      filtersBeforeSearch.current = { stage: stageFilter, deadline: deadlineFilter, board: boardFilter }
      setStageFilter('all'); setDeadlineFilter('all'); setBoardFilter(null)
    }
    if (was && !now && filtersBeforeSearch.current) {
      const saved = filtersBeforeSearch.current
      setStageFilter(saved.stage); setDeadlineFilter(saved.deadline); setBoardFilter(saved.board)
      filtersBeforeSearch.current = null
    }
    setSearch(next)
  }
  function setBoardFilter(next: ProductionBoardFilter) {
    setBoardFilterState(next)
    const q = new URLSearchParams(window.location.search)
    if (next === 'in_work') q.set('board', 'in_work'); else q.delete('board')
    const qs = q.toString()
    window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''))
  }
  const listTopRef = useRef<HTMLDivElement>(null)
  // Цифры в шапке считают ВСЕ заказы, поэтому нажатие снимает поиск, покупателя и даты:
  // иначе «185 в работе» при выбранном покупателе открыли бы 25. Повторное нажатие выключает.
  function toggleHeaderSlice(slice: 'in_work' | 'packed' | 'shipped') {
    const isOn = slice === 'shipped' ? stageFilter === 'shipped' && boardFilter === null : boardFilter === slice
    filtersBeforeSearch.current = null
    setSearch(''); setClientKey(''); setDateFrom(''); setDateTo(''); setDeadlineFilter('all')
    setFilter({ by: null, src: null })
    setProductionDayMode(false); setShowOnlyNeedsControl(false)
    setStageFilter(slice === 'shipped' && !isOn ? 'shipped' : 'all_active')
    setBoardFilter(slice === 'shipped' || isOn ? null : slice)
    if (!isOn) requestAnimationFrame(() => listTopRef.current?.scrollIntoView({ block: 'start' }))
  }

  // Пачками по 1000 id: длинный адрес запроса режут прокси, а сервер берёт не больше 2000.
  async function loadPaid(ids: number[]) {
    const parts: number[][] = []
    for (let i = 0; i < ids.length; i += 1000) parts.push(ids.slice(i, i + 1000))
    try {
      const res = await Promise.all(parts.map(async part => {
        const r = await fetch(`/api/b2b-orders/payments?ids=${part.join(',')}`).catch(() => { throw new Error(NETWORK_ERROR) })
        if (!r.ok) throw new Error(await responseError(r))
        const j = await r.json() as { paid?: Record<number, number>; by?: Record<number, PaidBy> }
        return { paid: j.paid ?? {}, by: j.by ?? {} }
      }))
      setPaidByOrderId(Object.assign({}, ...res.map(x => x.paid)))
      setPaidWho(Object.assign({}, ...res.map(x => x.by)))
      setPaidErr(null)
    } catch (e) {
      setPaidErr(e instanceof Error ? e.message : NETWORK_ERROR)
    }
  }

  // Оплата одного заказа после отметки — тем же расчётом, что весь список.
  async function reloadPaid(orderId: number) {
    const r = await fetch(`/api/b2b-orders/payments?ids=${orderId}`).catch(() => null)
    if (!r?.ok) { toast.error('Оплата заказа не обновилась на экране', { detail: r ? await responseError(r) : NETWORK_ERROR }); return }
    const j = await r.json().catch(() => null) as { paid?: Record<number, number>; by?: Record<number, PaidBy> } | null
    setPaidByOrderId(prev => {
      const next = { ...(prev ?? {}) }
      if (j?.paid?.[orderId] != null) next[orderId] = j.paid[orderId]
      else delete next[orderId]
      return next
    })
    setPaidWho(prev => {
      const next = { ...prev }
      if (j?.by?.[orderId]) next[orderId] = j.by[orderId]
      else delete next[orderId]
      return next
    })
  }

  async function loadOrders() {
    setLoading(true)
    setLoadError(null)
    const sb = createClient()
    try {
      const { data: { user } } = await sb.auth.getUser()
      if (!user) { return }
      setCurrentUserId(user.id)

      const { data: profile } = await sb
        .from('users')
        .select('role, see_all_orders, manager_code, can_delete')
        .eq('id', user.id)
        .single()

      const canSeeAll = profile?.role === 'admin' || profile?.role === 'buyer' || profile?.see_all_orders === true
      setManagerCode(profile?.manager_code ?? 0)
      setCanDelete(profile?.role === 'admin' || profile?.can_delete === true)
      setIsOwner(profile?.role === 'admin' || profile?.role === 'ceo')

      // Пагинация: тянем ВСЕ заказы. Supabase режет выборку на 1000 строк/запрос,
      // а с историей 2024/2025 их >2600 — при одном .limit(1000) новые месяцы
      // (июль) просто не попадали в выборку. Грузим постранично, новые сверху.
      const uid = user.id
      async function fetchAllOrders() {
        const acc: Record<string, unknown>[] = []
        for (let from = 0; ; from += 1000) {
          let q = sb
            .from('b2b_orders')
            .select('*,quoteFiles:b2b_calculation_attachments(id,file_name)')
            .not('notes', 'ilike', '%"status":"quote"%')
            .not('notes', 'ilike', '%"status": "quote"%')
            .not('notes', 'ilike', '%"historical":true%')   // история 2024/2025 — только в аналитике /cfo/b2b, не в операционном списке
            .not('notes', 'ilike', '%"historical": true%')
            .is('archived_at', null)
            .order('created_at', { ascending: false })
            .range(from, from + 999)
          if (!canSeeAll) q = q.eq('created_by', uid)
          const { data, error } = await q
          // Сбой страницы — не «заказы кончились»: иначе список молча обрезался бы.
          if (error) throw new Error(`заказы: ${error.message}`)
          if (!data?.length) break
          acc.push(...data)
          if (data.length < 1000) break
        }
        return acc
      }

      const [ordersData, { data: mats }, { data: varData }, points, { data: srcRows, error: srcErr }] = await Promise.all([
        fetchAllOrders(),
        sb.from('b2b_materials')
          .select('id,name,category,thickness,sheet_width,sheet_height,sheet_edge_mm,cost_price,waste_percent,supplier_id,supplier_material_name')
          .eq('active', true),
        sb.from('b2b_material_sheet_variants')
          .select('id,material_id,sheet_width,sheet_height,supplier_id,supplier_material_name,is_default,active')
          .eq('active', true)
          .order('sort_order')
          .order('id'),
        loadPointClientIds(sb),
        // «Откуда» заказчика — для фильтра; только клиенты с указанным источником.
        sb.from('b2b_clients').select('id, crm_source').not('crm_source', 'is', null).limit(5000),
      ])
      setPointClients(points)
      if (srcErr) toast.error(`Источник заказчиков не загрузился: ${srcErr.message}. Фильтр «Откуда» видит только просчёты без заказчика`)
      setClientSource(new Map(((srcRows ?? []) as { id: number; crm_source: string }[]).map(r => [r.id, r.crm_source])))

      const groupedVariants: Record<number, SheetVariantMin[]> = {}
      for (const v of (varData ?? []) as SheetVariantMin[]) {
        if (!groupedVariants[v.material_id]) groupedVariants[v.material_id] = []
        groupedVariants[v.material_id].push(v)
      }
      setVariantsByMaterialId(groupedVariants)
      setMaterials((mats ?? []) as MatFull[])

      const parsed = (ordersData ?? []).map(o => ({
        ...o,
        items: Array.isArray(o.items) ? o.items : [],
        parsedNotes: parseNotes(o.notes as string | null),
      })) as Order[]
      setOrders(parsed)

      // A23: оплата по заказам отдельным лёгким запросом — деньги из payments. Ошибка не
      // мешает списку, но говорится в шапке: без платежей «оплачено» соврало бы нулём.
      const orderIds = parsed.map(o => o.id)
      if (orderIds.length) {
        void loadPaid(orderIds)
        fetchUpdStatus(orderIds).then(st => { if (st) setUpdStatus(st) })
      }

      // По умолчанию раскрыт ТОЛЬКО текущий месяц (и его год); все остальные свёрнуты.
      const now = new Date()
      const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
      setExpandedMonths(new Set([currentKey]))
      setExpandedYears(new Set([now.getFullYear()]))
    } catch (err) {
      console.error('[b2b-orders] load error:', err)
      setLoadError(err instanceof Error ? err.message : 'Не удалось загрузить данные')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadOrders().catch(() => setLoading(false)) }, [])

  const isFiltered = search.trim() !== '' || clientKey !== '' || stageFilter !== 'all_active' || dateFrom !== '' || dateTo !== '' || deadlineFilter !== 'all' || boardFilter !== null || !!filter.by || !!filter.src
  const isScoped = search.trim() !== '' || clientKey !== '' || dateFrom !== '' || dateTo !== '' || !!filter.by || !!filter.src
  const clientKeyOf = useMemo(() => clientKeyer(orders), [orders])

  // Выборка «покупатель + даты + поиск» без этапов и сроков: итог «на какую сумму
  // заказали» не должен терять отгруженные из-за чипа «Все активные».
  const scopeOrders = useMemo(() => orders.filter(o =>
    matchesSearch(o, search) && matchesFilter(o, filter, clientSource) &&
    (!clientKey || clientKeyOf(o) === clientKey) &&
    (!dateFrom || launchedDay(o) >= dateFrom) &&
    (!dateTo || launchedDay(o) <= dateTo),
  ), [orders, search, clientKey, clientKeyOf, dateFrom, dateTo, filter, clientSource])
  const clientOpts = useMemo(() => clientOptions(orders, clientKeyOf), [orders, clientKeyOf])
  // ClientPicker работает с числовым id — номер строки в clientOpts (+1, чтобы 0 не путался с «все»).
  const clientPickerOpts = useMemo(() => clientOpts.map((c, i) => ({ id: i + 1, label: `${c.label} · ${c.count}` })), [clientOpts])
  const pickedClient = clientOpts.find(c => c.key === clientKey) ?? null

  // Этап, срок, табло, поиск, покупатель, даты — сначала; «Просчитал» и «Откуда» — поверх,
  // их кнопки считаются по этому списку: число = сколько останется.
  const stageFiltered = useMemo(() => {
    const filtered = orders.filter(o => {
      const pn = o.parsedNotes
      const stages = pn.stages ?? {}
      const isShipped = !!stages.shipped

      if (!matchesSearch(o, search)) return false
      if (clientKey && clientKeyOf(o) !== clientKey) return false

      const launchedAt = launchedDay(o)
      if (dateFrom && launchedAt < dateFrom) return false
      if (dateTo && launchedAt > dateTo) return false

      // Deadline filter overrides stageFilter (allows showing shipped/ready via deadline tab)
      if (deadlineFilter !== 'all') {
        return getDeadlineStatus(o).status === deadlineFilter
      }

      const sf = STAGE_FILTERS.find(f => f.key === stageFilter)
      if (!sf) return true

      if (stageFilter === 'all') return true
      if (stageFilter === 'all_active') return !isShipped
      if (stageFilter === 'shipped') return isShipped

      const f = sf as { prev: StageKey; curr: StageKey | null }
      if (stageFilter === 'packed') {
        return !!stages.packaged && !isShipped
      }
      return !!stages[f.prev] && !stages[f.curr!]
    })

    if (deadlineFilter !== 'all') {
      const sorted = [...filtered].sort((a, b) =>
        DEADLINE_RISK_ORDER[getDeadlineStatus(a).status] - DEADLINE_RISK_ORDER[getDeadlineStatus(b).status]
      )
      if (boardFilter !== null) return sorted.filter(o => matchesBoardFilter(o, boardFilter))
      return sorted
    }

    if (boardFilter !== null) return filtered.filter(o => matchesBoardFilter(o, boardFilter))

    return filtered
  }, [orders, search, clientKey, clientKeyOf, stageFilter, deadlineFilter, dateFrom, dateTo, boardFilter])
  const filteredOrdersBase = useMemo(() => stageFiltered.filter(o => matchesFilter(o, filter, clientSource)), [stageFiltered, filter, clientSource])
  const facets = useMemo(() => filterFacets(stageFiltered, filter, clientSource), [stageFiltered, filter, clientSource])

  // Заказы точек — первыми внутри выбранного этапа/фильтра, дальше порядок как был.
  // «В работе» — строго по возрасту: владелец смотрит, что застряло, точки тут не поднимаются.
  const filteredOrders = useMemo(
    () => boardFilter === 'in_work'
      ? oldestFirst(filteredOrdersBase, launchDayOf)
      : pointsFirst(filteredOrdersBase, o => o.client_id != null && pointClients.has(o.client_id)),
    [filteredOrdersBase, pointClients, boardFilter],
  )

  // Internal B2B registry: group by month of effective launch date (column
  // launched_at, fallback notes.launched_at). Orders without any launch date go
  // into a separate "no_launch" group at the end of the list. Inside each
  // month — новые сверху (владелец 07.10: «запустил заказ, захожу — и надо листать
  // в самый низ»). Номер слева остаётся порядковым номером запуска в месяце.
  const monthGroups = useMemo(() => {
    const groups: { key: string; label: string; orders: Order[]; total: number; noLaunch: boolean }[] = []
    const noLaunchGroup = { key: 'no_launch', label: 'Без даты запуска', orders: [] as Order[], total: 0, noLaunch: true }
    for (const order of orders) {
      const launch = effectiveLaunchDate(order)
      if (!launch) {
        noLaunchGroup.orders.push(order)
        noLaunchGroup.total += getFinalPrice(order)
        continue
      }
      const d = new Date(launch)
      if (Number.isNaN(d.getTime())) {
        noLaunchGroup.orders.push(order)
        noLaunchGroup.total += getFinalPrice(order)
        continue
      }
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      let group = groups.find(g => g.key === key)
      if (!group) {
        group = { key, label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`, orders: [], total: 0, noLaunch: false }
        groups.push(group)
      }
      group.orders.push(order)
      group.total += getFinalPrice(order)
    }
    // Внутри месяца — по дате запуска, новые сверху; при равной дате — больший id выше.
    for (const g of groups) {
      g.orders.sort((a, b) => {
        const da = effectiveLaunchDate(a) ?? ''
        const db = effectiveLaunchDate(b) ?? ''
        return db.localeCompare(da) || b.id - a.id
      })
    }
    // Chronological month order (oldest month at top, newest at bottom). Pushing
    // the "no launch" bucket to the very end so it is visible but separate.
    // Новые месяцы сверху (июль → январь), внутри месяца тоже новые сверху (см. выше).
    groups.sort((a, b) => b.key.localeCompare(a.key))
    if (noLaunchGroup.orders.length > 0) groups.push(noLaunchGroup)
    return groups
  }, [orders])

  // Группировка месяцев по годам (год → месяцы → заказы). Год «0» — «Без даты запуска».
  const yearGroups = useMemo(() => {
    const map = new Map<number, { year: number; months: typeof monthGroups; total: number; count: number }>()
    for (const g of monthGroups) {
      const year = g.noLaunch ? 0 : Number(g.key.slice(0, 4))
      let y = map.get(year)
      if (!y) { y = { year, months: [], total: 0, count: 0 }; map.set(year, y) }
      y.months.push(g); y.total += g.total; y.count += g.orders.length
    }
    // Годы по убыванию; «Без даты запуска» (0) — в самый низ.
    return [...map.values()].sort((a, b) => (a.year === 0 ? 1 : b.year === 0 ? -1 : b.year - a.year))
  }, [monthGroups])

  const productionDayGroups = useMemo(() => {
    const base = orders.filter(o => matchesSearch(o, search) && matchesFilter(o, filter, clientSource) && (!clientKey || clientKeyOf(o) === clientKey))
    const by = (st: string) => pointsFirst(
      base.filter(o => getDeadlineStatus(o).status === st),
      o => o.client_id != null && pointClients.has(o.client_id),
    )
    return { overdue: by('overdue'), today: by('today'), tomorrow: by('tomorrow'), ready: by('ready') }
  }, [orders, search, clientKey, clientKeyOf, pointClients, filter, clientSource])

  function toggleMonth(key: string) {
    setExpandedMonths(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function toggleYear(year: number) {
    setExpandedYears(prev => {
      const next = new Set(prev)
      if (next.has(year)) next.delete(year)
      else next.add(year)
      return next
    })
  }

  // A23: остаток по заказу из payments (деньги), с учётом наложенного manualTotal
  // (finalTotalOf уже отдаёт total_after_discount). Долг показываем только при
  // частичной оплате — ноль платежей это «нет данных», а не долг.
  function orderRemainder(order: Order) {
    return remainderStatus(getFinalPrice(order), paidByOrderId?.[order.id] ?? 0)
  }

  // Единственное место, которое пишет оплату заказа с экрана (Д2-роут).
  // method обязателен при 'paid': «Перевод» — деньги на расчётном счёте, «Наличные» — нет.
  async function applyPayment(orderId: number, status: 'paid' | 'unpaid', method?: 'Перевод' | 'Наличные') {
    const r = await fetch(`/api/b2b-orders/${orderId}/payment`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(status === 'paid' ? { status, method } : { status }),
    })
    const d = await r.json().catch(() => ({})) as { notes?: NotesData; error?: string; warnings?: string[] }
    if (!r.ok) {
      toast.error(status === 'paid' ? 'Оплата не отмечена' : 'Оплата не снята', { detail: d.error || await responseError(r) })
      return
    }
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, parsedNotes: (d.notes ?? o.parsedNotes) as NotesData } : o))
    if (d.warnings?.length) toast.error('Оплата отмечена с предупреждением', { detail: d.warnings.join('; ') })
    void reloadPaid(orderId)
  }

  async function toggleStage(orderId: number, stageKey: StageKey) {
    const order = orders.find(o => o.id === orderId)
    if (!order) return
    const stages = { ...(order.parsedNotes.stages ?? {}) } as Partial<Record<StageKey, string | null>>
    // A23: отмечаем отгрузку при неоплаченном остатке — предупреждаем, не блокируем.
    // Первый клик по «Отгружен» с остатком просит подтверждения; повторный отмечает.
    if (stageKey === 'shipped' && !stages.shipped) {
      const rem = orderRemainder(order)
      if (rem.outstanding && shipConfirmId !== orderId) {
        setShipConfirmId(orderId)
        toast.info(`⚠️ Остаток ${fmt(rem.remainder)} не оплачен`, { detail: 'Нажмите «Отгружен» ещё раз, чтобы отгрузить всё равно.', durationMs: 6000 })
        return
      }
      setShipConfirmId(null)
    }
    // «Счёт оплачен» — событие денег, пишется единым роутом (Д2), не напрямую.
    if (stageKey === 'invoice_paid') {
      const willBePaid = !stages.invoice_paid
      // Этап поставили деньги — снимается вместе с платежом в «Бухгалтерии», не кнопкой
      if (!willBePaid && order.parsedNotes.payment_source) {
        toast.info(`Оплачен ${paidSourceLabel(order.parsedNotes.payment_source)}`, { detail: 'Отметку поставили деньги. Снимется сама, если платёж отменят в «Бухгалтерии» → «Банк».' })
        return
      }
      // Чем заплатили — спрашиваем до записи: на наличные УПД не выписывается.
      if (willBePaid) {
        setPayAsk({ id: orderId, label: order.custom_number?.trim() || String(orderId).padStart(5, '0') })
        return
      }
      await applyPayment(orderId, 'unpaid')
      return
    }
    const next = stages[stageKey] ? null : new Date().toISOString().slice(0, 10)
    stages[stageKey] = next
    const newParsed: NotesData = { ...order.parsedNotes, stages }
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, parsedNotes: newParsed } : o))
    // Пишем точечно через /stages: раньше экран клал весь notes блобом и две
    // одновременные отметки затирали друг друга (и заодно оплату/доставку).
    const r = await fetch(`/api/b2b-orders/${orderId}/stages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stages: { [stageKey]: next } }),
    })
    if (!r.ok) {
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, parsedNotes: order.parsedNotes } : o))
      toast.error(next ? 'Отметка не сохранена' : 'Отметка не снята', { detail: `${await responseError(r)}. На экране вернул как было.` })
      return
    }
    const d = await r.json().catch(() => ({}))
    if (d?.notes) setOrders(prev => prev.map(o => o.id === orderId ? { ...o, parsedNotes: d.notes as NotesData } : o))
    // Этап 9: отгрузка — момент выдать УПД. Выдача на странице УПД: там покупатель и дата.
    if (stageKey === 'shipped' && next && updCardState(orderId, true, updStatus).kind === 'issue') {
      toast.success('Отгружен — выдайте УПД', {
        detail: 'Номер присвоится на странице УПД после проверки покупателя и даты.',
        action: { label: 'Выдать УПД', onClick: () => window.open(`/b2b-quotes/${orderId}/upd`, '_blank') },
        durationMs: 10000,
      })
    }
  }

  async function updateMaterialStatus(orderId: number, newStatus: MaterialStatus) {
    const order = orders.find(o => o.id === orderId)
    if (!order) return

    const now = new Date().toISOString()
    const currentStages = { ...(order.parsedNotes.stages ?? {}) } as Partial<Record<StageKey, string | null>>

    const newStages = MATERIAL_STATUS_TRIGGERS_ORDERED.has(newStatus)
      ? { ...currentStages, material_ordered: currentStages.material_ordered ?? now.slice(0, 10) }
      : currentStages

    const newParsed: NotesData = {
      ...order.parsedNotes,
      stages: newStages,
      material_status: newStatus,
      material_status_updated_at: now,
      material_status_updated_by: currentUserId ?? undefined,
    }

    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, parsedNotes: newParsed } : o))

    const res = await fetch(`/api/b2b-orders/${orderId}/stages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stages: MATERIAL_STATUS_TRIGGERS_ORDERED.has(newStatus) && !currentStages.material_ordered
          ? { material_ordered: now.slice(0, 10) }
          : {},
        patch: {
          material_status: newStatus,
          material_status_updated_at: now,
          material_status_updated_by: currentUserId ?? null,
        },
      }),
    })
    const error = res.ok ? null : new Error('stage write failed')

    if (error) {
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, parsedNotes: order.parsedNotes } : o))
      toast.error('Ошибка обновления статуса материала')
    } else {
      toast.success('Статус материала обновлён')
    }
  }

  async function quickPatchDc(orderId: number, patch: Partial<DeadlineControl>) {
    const order = orders.find(o => o.id === orderId)
    if (!order) return
    setDcSaving(orderId)
    const merged: DeadlineControl = {
      ...(order.parsedNotes.deadline_control ?? {}),
      ...patch,
      updated_at: new Date().toISOString(),
    }
    const newParsed: NotesData = { ...order.parsedNotes, deadline_control: merged }
    // Тем же точечным роутом: deadline_control — верхнеуровневый ключ notes,
    // писать ради него весь блоб значит снова ловить гонку с отметками этапов.
    const res = await fetch(`/api/b2b-orders/${orderId}/stages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ patch: { deadline_control: merged } }),
    })
    const error = res.ok ? null : new Error('deadline_control write failed')
    setDcSaving(null)
    if (error) {
      toast.error('Ошибка сохранения')
    } else {
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, parsedNotes: newParsed } : o))
      toast.success('Следующий контроль: завтра')
    }
  }

  function toggleOrderSelection(orderId: number) {
    setSelectedOrderIds(prev => {
      const next = new Set(prev)
      if (next.has(orderId)) next.delete(orderId)
      else next.add(orderId)
      return next
    })
  }

  function normalizeName(s: string): string {
    return s.toLowerCase().trim().replace(/\s+/g, ' ')
  }

  function findMatchingMaterial(item: Record<string, unknown>, mats: MatFull[]): MatFull | null {
    const itemMaterialId = item.materialId as number | undefined
    const itemName       = normalizeName(String(item.materialName ?? ''))
    const itemThickness  = Number(item.thickness ?? 0)
    if (itemMaterialId) {
      const byId = mats.find(m => m.id === itemMaterialId)
      if (byId) return byId
    }
    const exact = mats.find(m => normalizeName(m.name) === itemName && m.thickness === itemThickness)
    if (exact) return exact
    return mats.find(m => {
      const mn = normalizeName(m.name)
      return m.thickness === itemThickness && (itemName.includes(mn) || mn.includes(itemName))
    }) ?? null
  }

  function getItemAreaM2(item: Record<string, unknown>): number {
    const net = Number(item.totalAreaNet ?? 0)
    if (net > 0) return net
    const w   = Number(item.width ?? 0)
    const h   = Number(item.height ?? 0)
    const qty = Number(item.quantity ?? 1)
    return w * h / 1_000_000 * qty
  }

  function getItemWeightKg(item: Record<string, unknown>, areaM2: number): number {
    const tw = Number(item.totalWeight ?? 0)
    if (tw > 0) return tw
    return areaM2 * Number(item.thickness ?? 0) * 2.5
  }

  function resolveSheetVariantForMaterial(
    material: MatFull,
    variantsByMatId: Record<number, SheetVariantMin[]>,
  ): {
    sheetVariantId: number | null
    sheetWidth: number
    sheetHeight: number
    sheetFormatSource: 'variant_default' | 'variant_first_active' | 'material_fallback'
    supplierId: string | null
    supplierMaterialName: string | null
  } {
    const variants = variantsByMatId[material.id] ?? []
    const defaultVariant = variants.find(v => v.is_default && v.active)
    const firstActive    = variants.find(v => v.active)
    const chosen = defaultVariant ?? firstActive ?? null
    if (chosen) {
      return {
        sheetVariantId:       chosen.id,
        sheetWidth:           chosen.sheet_width,
        sheetHeight:          chosen.sheet_height,
        sheetFormatSource:    defaultVariant ? 'variant_default' : 'variant_first_active',
        supplierId:           chosen.supplier_id,
        supplierMaterialName: chosen.supplier_material_name,
      }
    }
    return {
      sheetVariantId:       null,
      sheetWidth:           material.sheet_width ?? 3210,
      sheetHeight:          material.sheet_height ?? 2250,
      sheetFormatSource:    'material_fallback',
      supplierId:           null,
      supplierMaterialName: material.supplier_material_name ?? null,
    }
  }

  function computeMaterialRequirement(
    selectedIds: Set<number>,
    allOrders: Order[],
    mats: MatFull[],
    variantsByMatId: Record<number, SheetVariantMin[]> = {},
  ): MatReqGroup[] {
    const groupMap = new Map<string, MatReqGroup>()

    for (const order of allOrders) {
      if (!selectedIds.has(order.id)) continue
      const orderNum = order.custom_number ?? order.client_order_number ?? `#${order.id}`

      for (const rawItem of order.items as Record<string, unknown>[]) {
        const matched       = findMatchingMaterial(rawItem, mats)
        const materialName  = String(rawItem.materialName ?? 'Неизвестный материал')
        const category      = String(rawItem.category ?? '')
        const thickness     = Number(rawItem.thickness ?? 0)
        const areaM2        = getItemAreaM2(rawItem)
        const weightKg      = getItemWeightKg(rawItem, areaM2)
        const matKey        = matched ? String(matched.id) : `${materialName}|${category}|${thickness}`

        if (!groupMap.has(matKey)) {
          const waste = matched?.waste_percent ?? (Number(rawItem.wastePercent ?? 0) || 10)
          let sheetW: number | null = null
          let sheetH: number | null = null
          let sheetVariantId: number | null = null
          let sheetFormatSource: MatReqGroup['sheetFormatSource'] = 'material_fallback'
          let supplierId: string | null = null
          let supplierMaterialName: string | null = null
          if (matched) {
            const resolved = resolveSheetVariantForMaterial(matched, variantsByMatId)
            sheetW               = resolved.sheetWidth
            sheetH               = resolved.sheetHeight
            sheetVariantId       = resolved.sheetVariantId
            sheetFormatSource    = resolved.sheetFormatSource
            supplierId           = resolved.supplierId
            supplierMaterialName = resolved.supplierMaterialName
          }
          const sheetAreaM2 = sheetW && sheetH ? sheetW * sheetH / 1_000_000 : null
          groupMap.set(matKey, {
            materialKey: matKey,
            materialName: matched ? matched.name : materialName,
            category: matched?.category ?? category,
            thickness: matched ? matched.thickness : thickness,
            sheetWidth: sheetW,
            sheetHeight: sheetH,
            wastePercent: waste,
            areaM2: 0, weightKg: 0, itemCount: 0,
            orderNums: [], orderIds: [],
            unmatched: !matched,
            costPrice: matched?.cost_price ?? null,
            requiredAreaWithWaste: 0,
            sheetAreaM2,
            sheetsCount: null,
            estimatedCost: null,
            sheetVariantId,
            sheetFormatSource,
            supplierId,
            supplierMaterialName,
          })
        }

        const g = groupMap.get(matKey)!
        g.areaM2    += areaM2
        g.weightKg  += weightKg
        g.itemCount++
        if (!g.orderIds.includes(order.id)) {
          g.orderIds.push(order.id)
          g.orderNums.push(orderNum)
        }
      }
    }

    for (const g of groupMap.values()) {
      g.requiredAreaWithWaste = g.areaM2 * (1 + g.wastePercent / 100)
      if (g.sheetAreaM2 && g.sheetAreaM2 > 0) {
        g.sheetsCount = Math.ceil(g.requiredAreaWithWaste / g.sheetAreaM2)
        if (g.costPrice != null) g.estimatedCost = g.sheetsCount * g.sheetAreaM2 * g.costPrice
      } else if (g.costPrice != null) {
        g.estimatedCost = g.areaM2 * g.costPrice
      }
    }

    return Array.from(groupMap.values()).sort((a, b) => a.materialName.localeCompare(b.materialName, 'ru'))
  }

  function buildPurchaseOrderPayload(groups: MatReqGroup[]) {
    const knownCostGroups = groups.filter(g => g.estimatedCost != null)
    const totalKnownCost  = knownCostGroups.reduce((s, g) => s + (g.estimatedCost ?? 0), 0)
    const hasPartialCost  = knownCostGroups.length < groups.length
    const allOrderRefs    = Array.from(new Set(groups.flatMap(g => g.orderNums)))

    const items = groups.map(g => ({
      material_name:          g.materialName,
      category:               g.category ?? null,
      thickness:              g.thickness,
      sheet_width:            g.sheetWidth,
      sheet_height:           g.sheetHeight,
      area_m2:                g.areaM2,
      required_area_m2:       g.requiredAreaWithWaste,
      sheets_count:           g.sheetsCount,
      weight_kg:              g.weightKg,
      estimated_cost:         g.estimatedCost,
      waste_percent:          g.wastePercent,
      order_ids:              g.orderIds,
      order_refs:             g.orderNums,
      unmatched:              g.unmatched,
      sheet_variant_id:       g.sheetVariantId,
      sheet_format_source:    g.sheetFormatSource,
      supplier_id:            g.supplierId,
      supplier_material_name: g.supplierMaterialName,
    }))

    let comment = 'Создано из ориентировочной потребности материала'
    if (hasPartialCost) comment += '. Стоимость частичная: есть материалы без цены/справочника'

    return {
      supplier_name:  'Не выбран',
      invoice_number: null,
      amount:         knownCostGroups.length > 0 ? totalKnownCost : null,
      status:         'invoice_received',
      order_refs:     allOrderRefs,
      b2b_order_ids:  [...selectedOrderIds],
      items,
      created_by:     currentUserId,
      comment,
    }
  }

  async function handleCreatePurchaseOrder(groups: MatReqGroup[]) {
    if (!(await confirmDialog({ title: 'Создать закупочную заявку для выбранных заказов?', confirmLabel: 'Создать заявку' }))) return
    setCreatingPurchaseOrder(true)
    try {
      const sb = createClient()
      const payload = buildPurchaseOrderPayload(groups)
      const { data, error } = await sb
        .from('purchase_orders')
        .insert(payload)
        .select('id')
        .single()
      if (error) {
        toast.error(`Ошибка создания закупки: ${error.message}`)
      } else {
        toast.success(`Закупочная заявка создана${data?.id ? ` (ID ${data.id})` : ''}`)
      }
    } catch {
      toast.error('Ошибка создания закупки')
    } finally {
      setCreatingPurchaseOrder(false)
    }
  }

  // Точный раскрой через оптимайзер для развёрнутого заказа
  const cuttingResultsMap = useMemo(() => {
    if (!expanded || materials.length === 0) return new Map<string, number>()
    const order = orders.find(o => o.id === expanded)
    if (!order) return new Map<string, number>()

    const items = order.items as Record<string, unknown>[]
    const matLookup = new Map(materials.map(m => [`${m.name}|${m.thickness}`, m]))
    const groups = new Map<string, PieceGroup>()

    for (const item of items) {
      const name = String(item.materialName ?? '')
      const t = Number(item.thickness ?? 0)
      const w = Number(item.width ?? 0)
      const h = Number(item.height ?? 0)
      const qty = Number(item.quantity ?? 0)
      if (!name || !t || !w || !h || !qty) continue
      const key = `${name}|${t}`
      const mat = matLookup.get(key)
      if (!groups.has(key)) {
        groups.set(key, {
          pieces: [],
          materialLabel: `${name} ${t} мм`,
          category: String(item.category ?? ''),
          sheetWidth:  mat?.sheet_width  ?? 3210,
          sheetHeight: mat?.sheet_height ?? 2250,
          sheetEdge:   mat?.sheet_edge_mm ?? 0,
          patternDirection: 'none' as const,
        })
      }
      const g = groups.get(key)!
      for (let i = 0; i < qty; i++) {
        g.pieces.push({
          id: `${key}-${i}`,
          width: w, height: h,
          label: `${w}×${h}`,
          orderId: order.id,
          orderClientName: order.client_name,
          materialKey: key,
          canRotate: true,
        })
      }
    }

    if (groups.size === 0) return new Map<string, number>()
    const results = runCuttingOptimizer(groups, DEFAULT_CUTTING_SETTINGS)
    return new Map(results.map(r => [r.materialKey, r.sheetsNeeded]))
  }, [expanded, orders, materials])

  if (loading) return (
    <SkeletonTable rows={10} />
  )

  if (loadError) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-center px-4">
      <p className="text-[13px] text-red-600">Не удалось загрузить данные</p>
      <p className="text-[11px] text-[#9a9a95]">{loadError}</p>
      <button onClick={loadOrders} className="px-4 py-2 bg-[#111110] text-white text-[13px] rounded-lg hover:bg-[#2a2a28]">
        Повторить
      </button>
    </div>
  )

  // Шапка считает ВСЕ заказы, а список ниже — отфильтрованные: показываем обе цифры,
  // иначе при включённом поиске сумма вверху не про то, что видно (аудит итогов, A10).
  // Рубли округляются по заказу, потом складываются — как в итоге выборки ниже, чтобы
  // одна и та же сумма не отличалась на рубль в двух местах экрана.
  const sumRub = (list: Order[]) => list.reduce((s, o) => s + Math.round(getFinalPrice(o)), 0)
  const totalSum = sumRub(orders)
  const filteredSum = sumRub(filteredOrders)
  const scope = summarizeOrders(scopeOrders, getFinalPrice, o => !!o.parsedNotes.stages?.shipped, getOrderPayStatus,
    o => !!o.parsedNotes.payment_source)
  const today = mskDayKey()
  // Готовность производства тем же счётом, что табло ниже: отгружен → упакован целиком →
  // всё остальное в работе. Упакованное лежит на складе — это не «в работе» (владелец 21.10).
  const shippedCount = orders.filter(o => !!o.parsedNotes.stages?.shipped).length
  const boardActive = orders.filter(o => !o.parsedNotes.stages?.shipped && o.parsedNotes.status !== 'quote')
  const packedCount = boardActive.filter(o => classifyOrderForBoard(o).bucket === 'packed').length
  const inWorkCount = orders.filter(isInWork).length

  // ── Shared: expanded order body ─────────────────────────────────────────────
  function renderOrderBody(order: Order) {
    const items = order.items as Record<string, unknown>[]
    const pn = order.parsedNotes
    const quoteDate = fmtDate(order.created_at)
    const launchIso = effectiveLaunchDate(order)
    const launchedDate = launchIso ? fmtDate(launchIso) : null
    const deadline = pn.deadline_date ? new Date(pn.deadline_date) : getDeadline(launchIso ?? undefined, pn.production_days)
    const deadlineStr = deadline ? deadline.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric' }) : null
    const daysLeft = deadline && nowTs ? Math.ceil((deadline.getTime() - nowTs) / 86400000) : null
    const isShipped = !!pn.stages?.shipped
    const finalPrice = getFinalPrice(order)
    const isPlainNotes = order.notes && !order.notes.trim().startsWith('{')
    const userNotes = typeof pn.user_notes === 'string'
      ? pn.user_notes
      : (isPlainNotes ? order.notes : null)

    // Production summary — используем точный раскрой из оптимайзера
    const summary = computeProductionSummary(
      items.map(item => ({
        materialName: String(item.materialName ?? ''),
        thickness: Number(item.thickness ?? 0),
        totalAreaNet: Number(item.totalAreaNet ?? 0),
        totalAreaBilled: Number(item.totalAreaBilled ?? 0) || undefined,
        hasTempering: !!item.hasTempering,
        wastePercent: Number(item.wastePercent ?? 0) || undefined,
      })),
      materials,
      cuttingResultsMap,
    )

    const hasClaim = !!(pn as unknown as { claim?: unknown }).claim
    const hasDelivery = !!(pn as unknown as { delivery?: unknown }).delivery
    const claimEl = (() => {
      const claim = (order.parsedNotes as unknown as { claim?: { status?: string; reason?: string; comment?: string | null; cost?: number; fault?: string; opened_by?: string | null } }).claim
      const open = claimOpenId === order.id
      const FAULT: Record<string, string> = { production: 'производство', manager: 'менеджер', supplier: 'поставщик', client: 'клиент', unknown: 'не определена' }
      return (
        <div className="space-y-2">
          <div className="flex items-center gap-2 flex-wrap text-[11px]">
            <span className="text-[10px] font-semibold uppercase tracking-widest text-[#9a9a95]">Рекламация</span>
            {claim ? (
              <span className={`px-2 py-0.5 rounded-full font-semibold ${claim.status === 'open' ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-700'}`}>
                {claim.status === 'open' ? 'открыта' : 'закрыта'} · {claim.reason}
                {(claim.cost ?? 0) > 0 && ` · переделка ${Number(claim.cost).toLocaleString('ru-RU')} ₽`}
                {claim.fault && claim.fault !== 'unknown' && ` · вина: ${FAULT[claim.fault]}`}
              </span>
            ) : (
              <span className="text-[#9a9a95]">нет</span>
            )}
            <button onClick={() => { setClaimOpenId(open ? null : order.id); setClaimReason(claim?.reason ?? 'бой'); setClaimFault(claim?.fault ?? 'unknown'); setClaimComment(claim?.comment ?? ''); setClaimCost(String(claim?.cost ?? '')) }}
              className="px-2.5 py-1 rounded-lg border border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110] hover:text-[#111110] transition-colors">
              {claim ? 'Изменить' : '+ Зафиксировать'}
            </button>
          </div>
          {open && (
            <div className="flex items-end gap-2 flex-wrap bg-white border border-[#e4e4e0] rounded-xl px-3 py-2">
              <select value={claimReason} onChange={e => setClaimReason(e.target.value)}
                className="border border-[#e4e4e0] rounded-lg px-2 py-1 text-[11px] bg-white outline-none focus:border-[#111110]">
                {['бой', 'размер', 'обработка', 'закалка', 'комплектность', 'сроки', 'другое'].map(r => <option key={r} value={r}>{r}</option>)}
              </select>
              <select value={claimFault} onChange={e => setClaimFault(e.target.value)}
                className="border border-[#e4e4e0] rounded-lg px-2 py-1 text-[11px] bg-white outline-none focus:border-[#111110]">
                <option value="unknown">вина не определена</option>
                <option value="production">производство</option>
                <option value="manager">менеджер</option>
                <option value="supplier">поставщик</option>
                <option value="client">клиент</option>
              </select>
              <input value={claimComment} onChange={e => setClaimComment(e.target.value)} placeholder="что случилось"
                className="border border-[#e4e4e0] rounded-lg px-2 py-1 text-[11px] bg-white outline-none focus:border-[#111110] flex-1 min-w-[180px]" />
              <input value={claimCost} onChange={e => setClaimCost(e.target.value)} placeholder="переделка, ₽" inputMode="numeric"
                className="w-28 border border-[#e4e4e0] rounded-lg px-2 py-1 text-[11px] font-mono text-right bg-white outline-none focus:border-[#111110]" />
              <button onClick={() => saveClaim(order.id, 'open')} disabled={claimSaving}
                className="text-[11px] font-semibold px-3 py-1 rounded-lg bg-[#111110] text-white hover:bg-[#2a2a28] disabled:opacity-40">Сохранить</button>
              <button onClick={() => saveClaim(order.id, 'close')} disabled={claimSaving}
                className="text-[11px] font-medium px-3 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-40">Закрыть</button>
            </div>
          )}
        </div>
      )
    })()
    const deliveryEl = (() => {
      const d = (order.parsedNotes as unknown as { delivery?: { method?: string; address?: string | null; comment?: string | null; status?: string; date?: string; by?: string } }).delivery
      const busy = deliverySaving === order.id
      const STATUS_LABEL: Record<string, string> = { packed: 'Собрана', in_transit: 'В пути', delivered: 'Вручена' }
      return (
        <div className="flex items-center gap-2 flex-wrap text-[11px]">
          <span className="text-[10px] font-semibold uppercase tracking-widest text-[#9a9a95]">Отгрузка</span>
          <button onClick={() => saveDelivery(order.id, { method: 'pickup' })} disabled={busy}
            className={`px-2.5 py-1 rounded-lg border transition-colors ${d?.method === 'pickup' ? 'bg-[#111110] text-white border-[#111110]' : 'border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110]'}`}>
            Самовывоз
          </button>
          <input
            value={deliveryAddr[order.id] ?? d?.address ?? ''}
            onChange={e => setDeliveryAddr(p => ({ ...p, [order.id]: e.target.value }))}
            placeholder="адрес доставки"
            className="border border-[#e4e4e0] rounded-lg px-2 py-1 text-[11px] bg-white outline-none focus:border-[#111110] w-56" />
          <button onClick={() => saveDelivery(order.id, { method: 'delivery', address: deliveryAddr[order.id] ?? d?.address ?? '' })} disabled={busy}
            className={`px-2.5 py-1 rounded-lg border transition-colors ${d?.method === 'delivery' ? 'bg-[#111110] text-white border-[#111110]' : 'border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110]'}`}>
            Доставка
          </button>
          <span className="text-[#c4c4be]">·</span>
          {(['packed', 'in_transit', 'delivered'] as const).map(st => (
            <button key={st} onClick={() => saveDelivery(order.id, { status: st })} disabled={busy}
              title={st === 'delivered' ? 'Проставит дату отгрузки заказа' : undefined}
              className={`px-2.5 py-1 rounded-lg border transition-colors ${d?.status === st ? 'bg-emerald-600 text-white border-emerald-600' : 'border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110]'}`}>
              {STATUS_LABEL[st]}
            </button>
          ))}
          {d?.by && <span className="text-[10px] text-[#9a9a95]">указал: {d.by}</span>}
        </div>
      )
    })()

    return (
      <div className="border-t border-[#f0f0ec] px-4 py-3 space-y-3 bg-[#fafaf9]">

        {/* Сообщение в цех · документы · правка суммы (владелец) */}
        <div className="flex flex-wrap items-center gap-2">
          {order.quoteFiles.map(file => (
            <a key={file.id} href={`/api/b2b/attachments/${file.id}`} target="_blank" rel="noreferrer"
              className="max-w-full break-words text-[12px] font-semibold px-3 py-1 rounded-lg border bg-white">
              Файл просчёта · {file.file_name} ↗
            </a>
          ))}
          {pn.drawing_url ? (
            <a href={`/api/b2b/drawing/${order.id}`} target="_blank" rel="noreferrer"
              title="Открыть оригинал. Для печати используйте кнопку просмотра или Ctrl/Cmd + P."
              className="text-[12px] font-semibold px-3 py-1 rounded-lg border bg-white">Чертёж и печать ↗</a>
          ) : (
            <label className="text-[12px] px-3 py-1 rounded-lg border bg-white cursor-pointer focus-within:ring-2">
              {uploadingDrawing === order.id ? 'Загрузка…' : 'Прикрепить чертёж'}
              <input type="file" accept="image/*,application/pdf" className="sr-only" disabled={uploadingDrawing !== null}
                onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void attachDrawing(order.id, f) }} />
            </label>
          )}
          <a href={`/production-app/orders/${order.id}/labels`} target="_blank" rel="noreferrer"
            className="text-[12px] font-semibold px-3 py-1 rounded-lg border bg-white">Печать термоэтикеток ↗</a>
          <button onClick={() => copyProductionMessage(order)}
            title="Скопировать производственное сообщение для рабочего чата"
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border transition-colors ${copiedMsgId === order.id ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-[#111110] bg-[#111110] text-white hover:bg-[#2a2a28]'}`}>
            {copiedMsgId === order.id ? '✓ Скопировано' : '📋 Произв. сообщение'}
          </button>
          <button onClick={() => copyProductionMessage(order, true)}
            title="Открыть Telegram с готовым текстом заказа (текст также копируется)"
            className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-sky-200 text-sky-700 hover:bg-sky-50 transition-colors">✈ TG</button>
          <span className="w-px h-4 bg-[#e4e4e0]" aria-hidden />
          <details className="relative">
            <summary className="cursor-pointer rounded-lg border border-[#e4e4e0] bg-white px-3 py-1 text-[12px] font-semibold">Документы</summary>
            <div className="absolute left-0 top-full z-20 mt-1 grid min-w-36 gap-1 rounded-lg border bg-white p-2 shadow-md">
              <Link href={`/b2b-quotes/${order.id}/invoice`} target="_blank"
                className="text-[11px] px-2.5 py-1 rounded-lg border border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110] hover:text-[#111110] transition-colors">🧾 Счёт клиенту</Link>
              <Link href={`/b2b-quotes/${order.id}/kp`} target="_blank"
                className="text-[11px] px-2.5 py-1 rounded-lg border border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110] hover:text-[#111110] transition-colors">📄 КП</Link>
              {/* А7: УПД — тот же документ, что в кабинете партнёра. Этап 9: номер выданного, у отгруженного без УПД — «Выдать». */}
              {(() => {
                const u = updCardState(order.id, !!order.parsedNotes.stages?.shipped, updStatus)
                return (
                  <Link href={`/b2b-quotes/${order.id}/upd`} target="_blank"
                    title={u.kind === 'issued' ? `Выдан ${fmtDate(u.docDate)}` : u.kind === 'issue' ? 'Заказ отгружен, УПД не выдан: номер присвоится на странице УПД' : undefined}
                    className={`text-[11px] px-2.5 py-1 rounded-lg border transition-colors ${u.kind === 'issued' ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:border-emerald-500' : u.kind === 'issue' ? 'font-semibold border-amber-400 bg-amber-50 text-amber-800 hover:border-amber-600' : 'border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110] hover:text-[#111110]'}`}>
                    {u.kind === 'issued' ? `📑 УПД № ${u.number}` : u.kind === 'issue' ? '📑 Выдать УПД' : '📑 УПД'}
                  </Link>
                )
              })()}
            </div>
          </details>
          {/* А16: упаковочный лист на отгрузку */}
          <Link href={`/b2b-orders/${order.id}/packing`} target="_blank"
            className="text-[11px] px-2.5 py-1 rounded-lg border border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110] hover:text-[#111110] transition-colors">📦 Упаковочный лист</Link>
          <a href={`/b2b-orders/${order.id}/production-sheet`} target="_blank" rel="noopener noreferrer"
            title="Лист для цеха с QR-кодом заказа"
            className="text-[11px] px-2.5 py-1 rounded-lg border border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110] hover:text-[#111110] transition-colors">🖨 Лист цеха</a>
          <span className="w-px h-4 bg-[#e4e4e0]" aria-hidden />
          {/* А4: одна карточка сделки */}
          <Link href={`/b2b-deal/${order.id}`}
            className="text-[11px] px-2.5 py-1 rounded-lg border border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110] hover:text-[#111110] transition-colors">🗂 Карточка сделки</Link>
          {/* А3: повторить заказ — те же позиции новым просчётом */}
          <button onClick={() => repeatOrder(order)} disabled={repeating === order.id}
            title="Создать новый просчёт с этими же позициями"
            className="text-[11px] px-2.5 py-1 rounded-lg border border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110] hover:text-[#111110] disabled:opacity-40 transition-colors">
            {repeating === order.id ? '…' : '↻ Повторить'}
          </button>
          {isOwner && (editTotalId === order.id ? (
            <span className="flex items-center gap-1.5">
              <span className="text-[10px] text-[#9a9a95]">Новая сумма ₽:</span>
              <input autoFocus type="number" value={editTotalVal}
                onChange={e => { setEditTotalVal(e.target.value); setTotalErr(null) }}
                placeholder={String(Math.round(finalPrice))}
                className="border border-[#e4e4e0] rounded-lg px-2 py-1 text-[12px] font-mono w-28 bg-white outline-none focus:border-[#111110]"
                onKeyDown={e => { if (e.key === 'Enter') saveOrderTotal(order.id, finalPrice); if (e.key === 'Escape') { setEditTotalId(null); setTotalErr(null) } }} />
              <button onClick={() => saveOrderTotal(order.id, finalPrice)} disabled={savingTotal}
                className="px-2.5 py-1 bg-[#111110] text-white text-[11px] rounded-lg hover:bg-black disabled:opacity-40">{savingTotal ? '…' : 'Пересчитать'}</button>
              <button onClick={() => { setEditTotalId(null); setEditTotalVal(''); setTotalErr(null) }} className="px-1.5 py-1 text-[11px] text-[#9a9a95] hover:text-[#111110]">Отмена</button>
              {totalErr && <span className="text-[10px] text-red-500">{totalErr}</span>}
            </span>
          ) : (
            <button onClick={() => { setEditTotalId(order.id); setEditTotalVal(''); setTotalErr(null) }}
              title="Пересчитать все позиции под новую сумму — можно и больше, и меньше"
              className="text-[11px] px-2.5 py-1 rounded-lg border border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110] hover:text-[#111110] transition-colors">✎ Изменить сумму ({fmt(finalPrice)})</button>
          ))}
        </div>

        {/* А20: что видел и делал клиент — сквозной контур с его кабинетом */}
        {(() => {
          const events = buildClientTimeline(order.parsedNotes as unknown as Record<string, unknown>)
          if (events.length === 0) return null
          return (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-[#9a9a95] mb-1">Клиент</p>
              <div className="flex flex-wrap gap-1.5">
                {events.map((e, i) => (
                  <span key={i}
                    title={e.at ? new Date(e.at).toLocaleString('ru-RU') : undefined}
                    className={`text-[11px] px-2 py-0.5 rounded-full border whitespace-nowrap ${
                      e.tone === 'good' ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : e.tone === 'warn' ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-white text-[#6b6b66] border-[#e4e4e0]'}`}>
                    {e.icon} {e.text}
                  </span>
                ))}
              </div>
            </div>
          )
        })()}

        {/* A23: остаток по заказу — из payments. Молчит, если платежей нет вовсе. */}
        {(() => {
          const rem = orderRemainder(order)
          if (!rem.hasPayment) return null
          const isShipped = !!order.parsedNotes.stages?.shipped
          if (rem.outstanding) {
            return (
              <div className="flex items-center gap-2 flex-wrap text-[11px]">
                <span className={`px-2 py-0.5 rounded-full font-semibold border ${isShipped ? 'bg-red-50 text-red-600 border-red-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                  {isShipped ? '⚠️ Отгружен с неоплаченным остатком' : 'Остаток не оплачен'} · {fmt(rem.remainder)}
                </span>
                <span className="text-[10px] text-[#9a9a95]">оплачено {fmt(rem.paid)} из {fmt(rem.total)}</span>
              </div>
            )
          }
          return (
            <div className="text-[11px]">
              <span className="px-2 py-0.5 rounded-full font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                Оплачен{rem.overpaid ? ' (переплата)' : ''} · {fmt(rem.paid)}
              </span>
            </div>
          )
        })()}

        {hasClaim && claimEl}
        {hasDelivery && deliveryEl}

        {/* Этапы производства */}
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-[#9a9a95] mb-1.5">Этапы производства</p>
          <div className="flex flex-wrap gap-1">
            {visibleStages(pn.stages).map(stage => {
              const doneDate = pn.stages?.[stage.key]
              const done = !!doneDate
              return (
                <button
                  key={stage.key}
                  onClick={() => toggleStage(order.id, stage.key)}
                  title={stageTitle(stage.key, doneDate, pn.payment_source, 'Нажмите чтобы отметить')}
                  className={`flex flex-col items-center px-2 py-1 rounded-md text-[10px] font-medium transition-all border select-none ${
                    done
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-[#6b6b66] border-[#e4e4e0] hover:border-[#111110] hover:text-[#111110] hover:bg-[#f8f8f7]'
                  }`}>
                  {stage.label}
                  {done && doneDate && (
                    <span className="text-[8px] font-normal opacity-60 leading-none">
                      {new Date(doneDate).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit' })}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* Прогресс по деталям */}
        {(() => {
          const prog = getProductionProgress(order)
          const pctColor = pn.stages?.packaged || prog.progressPct === 100
            ? 'text-emerald-600'
            : prog.progressPct >= 50
            ? 'text-blue-600'
            : prog.progressPct > 0
            ? 'text-orange-600'
            : 'text-[#9a9a95]'
          return (
            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-widest text-[#9a9a95]">
                  Производство
                </p>
                <span className={`text-[11px] font-bold ${pctColor}`}>
                  {pn.stages?.packaged ? 'заказ упакован' : !prog.hasAnyMark ? 'по деталям не отмечено' : `${prog.progressPct}% по деталям`}
                </span>
              </div>
              {!prog.hasAnyMark ? (
                <p className="text-[11px] text-[#b0b0aa]">Отметок по деталям пока нет</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {prog.stages.map(s => {
                    const pct = s.total > 0 ? s.done / s.total : 0
                    const cls = pct === 1
                      ? 'bg-green-50 text-green-700 border-green-200'
                      : pct >= 0.5
                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                      : pct > 0
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-[#f4f4f0] text-[#9a9a95] border-[#e4e4e0]'
                    return (
                      <span key={s.key} className={`text-[10px] font-medium px-2 py-0.5 rounded-md border whitespace-nowrap ${cls}`}>
                        {s.label} {s.done}/{s.total}
                      </span>
                    )
                  })}
                  {prog.problemCount > 0 && (
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-md border bg-red-50 text-red-700 border-red-200 whitespace-nowrap">
                      ⚠️ Проблема {prog.problemCount}
                    </span>
                  )}
                </div>
              )}
            </div>
          )
        })()}

        {/* Даты */}
        <div className="flex gap-4 flex-wrap text-[11px]">
          <div>
            <span className="text-[#9a9a95]">Просчёт: </span>
            <span className="font-medium text-[#111110]">{quoteDate}</span>
          </div>
          {launchedDate && (
            <div>
              <span className="text-[#9a9a95]">Запуск: </span>
              <span className="font-medium text-emerald-700">{launchedDate}</span>
            </div>
          )}
          {deadlineStr && (
            <div>
              <span className="text-[#9a9a95]">{pn.deadline_date ? 'Срок сдачи' : `Срок (${pn.production_days} дн.)`}: </span>
              <span className={`font-semibold ${daysLeft !== null && daysLeft < 0 ? 'text-red-600' : 'text-[#111110]'}`}>
                {deadlineStr}
                {daysLeft !== null && !isShipped && (
                  <span className="ml-1 font-normal text-[10px] text-[#9a9a95]">
                    {daysLeft < 0 ? `(просрочен ${Math.abs(daysLeft)} д.)` : daysLeft === 0 ? '(сегодня)' : `(${daysLeft} д.)`}
                  </span>
                )}
              </span>
            </div>
          )}
        </div>

        {/* Контроль срока убран (14.07): мешал — статус срока виден бейджем в шапке */}

        {/* Чертёж заказа (прикрепляется при запуске из просчётов или в цех-Заказах) */}
        {typeof pn.drawing_url === 'string' && pn.drawing_url && (
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-[#9a9a95] mb-1.5">Чертёж</p>
            {/* bucket приватный — грузим через прокси с подписанной ссылкой, не напрямую */}
            <a href={`/api/b2b/drawing/${order.id}`} target="_blank" rel="noreferrer" className="block">
              {/\.(png|jpe?g|webp|gif)(\?|$)/i.test(pn.drawing_url)
                ? /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={`/api/b2b/drawing/${order.id}`} alt="Чертёж" className="max-h-48 rounded-lg border border-[#e4e4e0] object-contain bg-white" />
                : <span className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[#e4e4e0] bg-white text-[12px] text-[#111110] hover:border-[#111110]">📐 Открыть чертёж (PDF)</span>}
            </a>
          </div>
        )}

        {/* Позиции */}
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-[#9a9a95] mb-1.5">Позиции</p>
          <div className="bg-white rounded-lg border border-[#e4e4e0] overflow-hidden">
            {items.map((item, idx) => {
              const svcs = Array.isArray(item.services) ? item.services as { name: string; cost: number }[] : []
              return (
                <div key={idx} className="px-3 py-1.5 border-b border-[#f8f8f7] last:border-0 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0 min-w-0">
                      <span className="text-[#c4c4be]">#{idx + 1}</span>
                      <span className="font-medium text-[#111110]">{materialLabelShort(item as { materialName?: string; category?: string; thickness?: number })}</span>
                      <span className="text-[#6b6b66]">{String(item.width ?? '')}×{String(item.height ?? '')} мм · {String(item.quantity ?? '')} шт.</span>
                      {!!item.hasTempering && (
                        <span className="text-[9px] font-medium text-amber-700 bg-amber-50 px-1 py-px rounded">Закалка</span>
                      )}
                      {svcs.map((svc, si) => (
                        <span key={si} className="text-[9px] text-blue-700 bg-blue-50 px-1 py-px rounded">
                          {svc.name} +{Number(svc.cost).toLocaleString('ru-RU')} ₽
                        </span>
                      ))}
                    </div>
                    <div className="text-right flex-shrink-0 whitespace-nowrap">
                      <span className="font-mono font-semibold text-[#111110]">{Number(item.saleIncVat ?? 0).toLocaleString('ru-RU')} ₽</span>
                      <span className="text-[9px] text-[#9a9a95] ml-1">{Number(item.totalAreaNet ?? 0).toLocaleString('ru-RU', { maximumFractionDigits: 3 })} м²</span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Редкое — свёрнуто (замер 07.10: номера правят разово, материал и отметки закупки — последний раз 30.06,
            рекламацию и логистику не заполняли ни разу). Записи на заказе не прячутся: см. claimEl/deliveryEl выше. */}
        <details className="group/more">
          <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden select-none inline-flex items-center gap-1 text-[11px] text-[#6b6b66] hover:text-[#111110]">
            <span className="text-[9px] transition-transform group-open/more:rotate-90">▶</span>
            Ещё: номера, материал, сводка{!hasClaim ? ', рекламация' : ''}{!hasDelivery ? ', отгрузка' : ''}
          </summary>
          <div className="mt-2 space-y-3 pl-3 border-l-2 border-[#ecece8]">
            {/* Номера заказа */}
            {editNumId === order.id ? (
              <div className="flex items-end gap-2 flex-wrap">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-[#9a9a95] mb-1">Наш номер</p>
                  <input
                    autoFocus
                    className="border border-[#e4e4e0] rounded-lg px-2.5 py-1.5 text-[12px] font-mono text-[#111110] outline-none focus:border-[#111110] bg-white w-32"
                    value={editCustomNum}
                    onChange={e => setEditCustomNum(e.target.value)}
                    placeholder="МГ-001"
                    onKeyDown={e => { if (e.key === 'Enter') saveNum(order.id); if (e.key === 'Escape') setEditNumId(null) }}
                  />
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-[#9a9a95] mb-1">№ клиента</p>
                  <input
                    className="border border-[#e4e4e0] rounded-lg px-2.5 py-1.5 text-[12px] font-mono text-[#111110] outline-none focus:border-[#111110] bg-white w-32"
                    value={editClientNum}
                    onChange={e => setEditClientNum(e.target.value)}
                    placeholder="необязательно"
                    onKeyDown={e => { if (e.key === 'Enter') saveNum(order.id); if (e.key === 'Escape') setEditNumId(null) }}
                  />
                </div>
                <button
                  onClick={() => saveNum(order.id)}
                  disabled={savingNum}
                  className="px-3 py-1.5 bg-[#111110] text-white text-[11px] font-medium rounded-lg hover:bg-[#2a2a28] disabled:opacity-40 transition-colors">
                  {savingNum ? '...' : 'Сохранить'}
                </button>
                <button onClick={() => setEditNumId(null)} className="px-3 py-1.5 text-[11px] text-[#9a9a95] hover:text-[#111110] transition-colors">
                  Отмена
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                {order.custom_number && (
                  isOwner ? (
                    <Link href={`/cfo/order-economics/${order.id}`} title="Открыть экономику заказа (себестоимость, расход, маржа)"
                      className="text-[13px] font-bold font-mono text-[#111110] underline decoration-dotted underline-offset-2 hover:text-blue-600">
                      {order.custom_number} <span className="text-[10px] font-sans opacity-50">↗ экономика</span>
                    </Link>
                  ) : (
                    <span className="text-[13px] font-bold font-mono text-[#111110]">{order.custom_number}</span>
                  )
                )}
                {order.client_order_number && (
                  <span className="text-[11px] font-mono text-[#6b6b66] bg-[#f0f0ec] px-1.5 py-0.5 rounded">кл. {order.client_order_number}</span>
                )}
                <button
                  onClick={() => startEditNum(order)}
                  className="text-[11px] text-[#9a9a95] hover:text-[#111110] underline underline-offset-2 transition-colors">
                  {order.custom_number ? 'Изменить номера' : '+ Добавить номер заказа'}
                </button>
                <button
                  onClick={() => generateNumber(order.id)}
                  disabled={generatingNum === order.id}
                  className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 hover:bg-blue-100 disabled:opacity-40 transition-colors">
                  {generatingNum === order.id ? '...' : '⚡ Сгенерировать номер'}
                </button>
              </div>
            )}

            {/* Статус материала */}
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-[#9a9a95] mb-1.5">Материал</p>
              <div className="flex items-center gap-2 flex-wrap">
                {(() => {
                  const status = (pn.material_status ?? 'not_checked') as MaterialStatus
                  // Fallback: неизвестное значение не должно ронять карточку (краш 004-1)
                  const meta = MATERIAL_STATUS_META[status] ?? MATERIAL_STATUS_META.not_checked
                  return (
                    <>
                      <span className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full border whitespace-nowrap ${meta.badge}`}>
                        {meta.label}
                      </span>
                      <select
                        value={status}
                        onChange={e => updateMaterialStatus(order.id, e.target.value as MaterialStatus)}
                        className="text-[11px] border border-[#e4e4e0] rounded-lg px-2 py-1 text-[#111110] outline-none focus:border-[#111110] bg-white cursor-pointer">
                        {(Object.entries(MATERIAL_STATUS_META) as [MaterialStatus, { label: string; badge: string }][]).map(([val, m]) => (
                          <option key={val} value={val}>{m.label}</option>
                        ))}
                      </select>
                    </>
                  )
                })()}
              </div>
              {pn.material_status_updated_at && (
                <p className="text-[10px] text-[#b0b0aa] mt-1">
                  Обновлено: {new Date(pn.material_status_updated_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                </p>
              )}
            </div>

            {/* ПРОИЗВОДСТВЕННАЯ СВОДКА — свёрнута по умолчанию (решение владельца 14.07) */}
            <details className="bg-white rounded-lg border border-[#e4e4e0] overflow-hidden group">
              <summary className="px-3 py-1.5 bg-[#f8f8f7] border-b border-[#e4e4e0] cursor-pointer list-none flex items-center gap-1.5">
                <span className="text-[10px] text-[#9a9a95] group-open:rotate-90 transition-transform">▸</span>
                <span className="text-[10px] font-semibold uppercase tracking-widest text-[#9a9a95]">Производственная сводка</span>
              </summary>
              <div className="px-3 py-2 space-y-1.5 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-[#9a9a95]">Площадь</span>
                  <span className="font-semibold text-[#111110]">{(order.total_area ?? 0).toLocaleString('ru-RU', { maximumFractionDigits: 3 })} м²</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#9a9a95]">Вес</span>
                  <span className="font-semibold text-[#111110]">{(order.total_weight ?? 0).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} кг</span>
                </div>
                {summary.rows.length > 0 && summary.totalSheets > 0 && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-[#9a9a95]">Листы</span>
                      <span className="font-semibold text-[#111110]">{summary.totalSheets} шт</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#9a9a95]">Стоимость листов</span>
                      <span className="font-mono font-semibold text-[#111110]">{fmt(summary.totalSheetCost)}</span>
                    </div>
                    {summary.totalTemperingCost > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#9a9a95]">Закалка</span>
                        <span className="font-mono font-semibold text-amber-700">{fmt(summary.totalTemperingCost)}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-[#f0f0ec] pt-1.5">
                      <span className="text-[#6b6b66] font-medium">Себестоимость материала</span>
                      <span className="font-mono font-semibold text-[#111110]">{fmt(summary.grandTotal)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between border-t border-[#e4e4e0] pt-1.5">
                  <span className="font-semibold text-[#111110]">Итого заказ</span>
                  <span className="font-mono font-bold text-[#111110]">{fmt(finalPrice)}</span>
                </div>
              </div>
              {/* Материалы (разбивка) */}
              {summary.rows.length > 0 && summary.totalSheets > 0 && (
                <div className="border-t border-[#f0f0ec] px-3 py-2 space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-[#9a9a95] mb-1">Материалы</p>
                  {summary.rows.map(row => (
                    <div key={row.matKey} className="flex items-center justify-between text-[11px]">
                      <span className="text-[#111110] font-medium">{row.matLabel}</span>
                      <span className="text-[#6b6b66] font-mono text-[10px]">
                        {row.sheetsNeeded} л. · {row.totalAreaNet.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} м²
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </details>

            {!hasClaim && claimEl}
            {!hasDelivery && deliveryEl}
          </div>
        </details>

        {userNotes && (
          <p className="text-[11px] text-[#6b6b66] italic">{userNotes}</p>
        )}

        {Array.isArray(pn.bulk_actions) && pn.bulk_actions.length > 0 && (() => {
          const last = pn.bulk_actions[pn.bulk_actions.length - 1]
          return (
            <p className="text-[10px] text-[#b0b0aa]">
              Массово отгружен: {new Date(last.created_at).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric' })} · {formatMonthKey(last.month_key)} · {last.created_by}
            </p>
          )
        })()}
      </div>
    )
  }

  return (
    <div className="max-w-[1100px] mx-auto px-4 py-5">

      {/* Шапка */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-[18px] font-semibold text-[#111110] tracking-tight">B2B Заказы</h1>
          <p className="text-[12px] text-[#8a8a85] mt-0.5">
            {filteredOrders.length < orders.length
              ? <>{filteredOrders.length} из {orders.length} заказов · {rub(filteredSum)} ₽ из {rub(totalSum)} ₽</>
              : <>{orders.length} заказов · {rub(totalSum)} ₽</>}
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-medium">
          <button type="button" onClick={() => toggleHeaderSlice('in_work')} aria-pressed={boardFilter === 'in_work'}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg whitespace-nowrap bg-red-50 text-red-600 cursor-pointer transition-all hover:brightness-95 ${boardFilter === 'in_work' ? 'ring-2 ring-offset-1 ring-red-400' : ''}`}
            title="Показать списком, сверху самые старые. Не начато + в процессе + к закалке + упаковка — всё, что ещё не упаковано целиком">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
            {inWorkCount} в работе
          </button>
          <button type="button" onClick={() => toggleHeaderSlice('packed')} aria-pressed={boardFilter === 'packed'}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg whitespace-nowrap bg-blue-50 text-blue-700 cursor-pointer transition-all hover:brightness-95 ${boardFilter === 'packed' ? 'ring-2 ring-offset-1 ring-blue-400' : ''}`}
            title="Показать списком. Упакованы целиком, ждут отгрузки">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
            {packedCount} упаковано
          </button>
          <button type="button" onClick={() => toggleHeaderSlice('shipped')} aria-pressed={stageFilter === 'shipped' && boardFilter === null}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg whitespace-nowrap bg-emerald-50 text-emerald-700 cursor-pointer transition-all hover:brightness-95 ${stageFilter === 'shipped' && boardFilter === null ? 'ring-2 ring-offset-1 ring-emerald-400' : ''}`}
            title="Показать списком">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            {shippedCount} отгружено
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => { const next = !productionDayMode; setProductionDayMode(next); if (!next) setShowOnlyNeedsControl(false) }}
            className={`text-[12px] font-medium px-3 py-1.5 rounded-lg border transition-colors ${
              productionDayMode
                ? 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700'
                : 'border-[#e4e4e0] text-[#6b6b66] hover:border-amber-500 hover:text-amber-700'
            }`}>
            🏭 Производственный день
          </button>
          <button
            disabled={selectedOrderIds.size === 0}
            onClick={() => setShowMaterialReq(true)}
            className="text-[12px] font-medium px-3 py-1.5 rounded-lg border border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110] hover:text-[#111110] disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
            📦 Материал{selectedOrderIds.size > 0 ? ` (${selectedOrderIds.size})` : ''}
          </button>
          <button
            disabled={selectedOrderIds.size === 0}
            onClick={() => window.open(`/b2b-orders/invoice?ids=${[...selectedOrderIds].join(',')}`, '_blank')}
            className="text-[12px] font-medium px-3 py-1.5 rounded-lg border border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110] hover:text-[#111110] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            title="Один счёт на выделенные заказы; плательщика выберете на странице счёта">
            🧾 Единый счёт{selectedOrderIds.size > 0 ? ` (${selectedOrderIds.size})` : ''}
          </button>
          <Link href="/calculator/b2b"
            className="bg-[#111110] text-white text-[12px] font-medium px-3 py-1.5 rounded-lg hover:bg-[#2a2a28] transition-colors">
            + Новый просчёт
          </Link>
        </div>
      </div>

      {/* Производственное табло */}
      <ProductionBoard
        orders={orders}
        activeFilter={boardFilter}
        onFilterChange={f => setBoardFilter(f)}
      />

      {/* Индикатор активного фильтра табло */}
      {boardFilter !== null && (
        <div className="flex items-center gap-2 mb-2 px-0.5">
          <span className="text-[11px] text-[#6b6b66]">
            Производство:
            <span className="font-semibold text-[#111110] ml-1">{BOARD_FILTER_LABELS[boardFilter]}</span>
          </span>
          <button
            onClick={() => setBoardFilter(null)}
            className="text-[11px] text-[#9a9a95] hover:text-red-600 transition-colors px-1.5 py-0.5 rounded hover:bg-red-50">
            × Сбросить
          </button>
        </div>
      )}

      {/* Панель фильтров */}
      <div className="bg-white border border-[#e4e4e0] rounded-xl px-4 py-3 mb-3 space-y-2.5">
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[160px]">
            <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#b4b4ae]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z"/>
            </svg>
            <input
              type="text"
              placeholder="Номер заказа…"
              value={search}
              onChange={e => changeSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-[12px] border border-[#e4e4e0] rounded-lg outline-none focus:border-[#111110] text-[#111110] placeholder:text-[#b4b4ae]"
            />
          </div>
          {/* Покупатель вводом в обоих алфавитах (О8), а не прокруткой списка из сотни имён. */}
          <div className="w-[240px]" aria-label="Покупатель">
            <ClientPicker
              options={clientPickerOpts}
              value={clientKey ? (clientOpts.findIndex(c => c.key === clientKey) + 1) || null : null}
              onChange={id => setClientKey(id ? clientOpts[id - 1]?.key ?? '' : '')}
              noneLabel="Все покупатели"
              placeholder="Покупатель: «шо», «гласс»…" />
          </div>
          <div className="flex items-center gap-1.5 text-[12px] text-[#8a8a85]">
            <span>с</span>
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
              className="border border-[#e4e4e0] rounded-lg px-2 py-1.5 text-[12px] text-[#111110] outline-none focus:border-[#111110]"/>
            <span>по</span>
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
              className="border border-[#e4e4e0] rounded-lg px-2 py-1.5 text-[12px] text-[#111110] outline-none focus:border-[#111110]"/>
          </div>
          {isFiltered && (
            <button
              onClick={() => { filtersBeforeSearch.current = null; setSearch(''); setClientKey(''); setStageFilter('all_active'); setDateFrom(''); setDateTo(''); setDeadlineFilter('all'); setBoardFilter(null); setFilter({ by: null, src: null }) }}
              className="text-[11px] text-[#8a8a85] hover:text-[#111110] px-2 py-1.5 rounded-lg hover:bg-[#f0f0ec] transition-colors whitespace-nowrap">
              Сбросить
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1 items-center">
          <span className="text-[10px] font-semibold uppercase tracking-widest text-[#b0b0aa] mr-1">Период:</span>
          {DAY_PRESETS.map(p => {
            const r = dayPresetRange(p.id, today)
            const on = dateFrom === r.from && dateTo === r.to
            return (
              <button key={p.id} onClick={() => { setDateFrom(on ? '' : r.from); setDateTo(on ? '' : r.to) }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all border select-none ${
                  on ? 'bg-[#111110] text-white border-[#111110]' : 'bg-white text-[#6b6b66] border-[#e4e4e0] hover:border-[#111110] hover:text-[#111110]'
                }`}>
                {p.label}
              </button>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-1 border-t border-[#f4f4f0] pt-2">
          {STAGE_FILTERS.map(f => (
            <button
              key={f.key}
              onClick={() => setStageFilter(f.key)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all border select-none ${
                stageFilter === f.key
                  ? 'bg-[#111110] text-white border-[#111110]'
                  : 'bg-white text-[#6b6b66] border-[#e4e4e0] hover:border-[#111110] hover:text-[#111110]'
              }`}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1 items-center border-t border-[#f4f4f0] pt-2">
          <span className="text-[10px] font-semibold uppercase tracking-widest text-[#b0b0aa] mr-1">Срок:</span>
          {DEADLINE_FILTER_OPTIONS.map(f => (
            <button
              key={f.key}
              onClick={() => setDeadlineFilter(f.key)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all border select-none ${
                deadlineFilter === f.key
                  ? 'bg-[#111110] text-white border-[#111110]'
                  : 'bg-white text-[#6b6b66] border-[#e4e4e0] hover:border-[#111110] hover:text-[#111110]'
              }`}>
              {f.label}
            </button>
          ))}
        </div>
        {/* Повторное нажатие снимает. Число — сколько останется в списке при этом этапе и сроке. */}
        {(facets.authors.length > 1 || filter.by) && (
          <div className="flex flex-wrap gap-1 items-center border-t border-[#f4f4f0] pt-2">
            <span className="text-[10px] font-semibold uppercase tracking-widest text-[#b0b0aa] mr-1">Просчитал:</span>
            {facets.authors.map(([name, n]) => (
              <button key={name} onClick={() => setFilter({ ...filter, by: filter.by === name ? null : name })}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all border select-none ${filter.by === name ? 'bg-[#111110] text-white border-[#111110]' : 'bg-white text-[#6b6b66] border-[#e4e4e0] hover:border-[#111110] hover:text-[#111110]'}`}>
                {name} <span className={filter.by === name ? 'text-white/70' : 'text-[#9a9a95]'}>{n}</span>
              </button>
            ))}
          </div>
        )}
        {(facets.sources.length > 0 || filter.src) && (
          <div className="flex flex-wrap gap-1 items-center border-t border-[#f4f4f0] pt-2">
            <span className="text-[10px] font-semibold uppercase tracking-widest text-[#b0b0aa] mr-1">Откуда:</span>
            {facets.sources.map(([src, n]) => (
              <button key={src} onClick={() => setFilter({ ...filter, src: filter.src === src ? null : src })}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all border select-none ${filter.src === src ? 'bg-[#111110] text-white border-[#111110]' : 'bg-white text-[#6b6b66] border-[#e4e4e0] hover:border-[#111110] hover:text-[#111110]'}`}>
                {sourceLabel(src)} <span className={filter.src === src ? 'text-white/70' : 'text-[#9a9a95]'}>{n}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Итог выборки: покупатель + период + поиск, отгруженные тоже. */}
      {isScoped && !productionDayMode && (
        <div className="bg-white border border-[#e4e4e0] rounded-xl px-4 py-3 mb-3">
          <div className="flex items-baseline justify-between gap-3 flex-wrap">
            <p className="text-[13px] text-[#111110]">
              <span className="text-[#8a8a85]">
                {pickedClient ? pickedClient.label : search.trim() ? `«${search.trim()}»` : 'Все покупатели'}
                {(dateFrom || dateTo) && <> · {dateFrom ? dateFrom.split('-').reverse().join('.') : '…'} — {dateTo ? dateTo.split('-').reverse().join('.') : '…'}</>}
                {filter.by && <> · просчитал {filter.by}</>}
                {filter.src && <> · {sourceLabel(filter.src)}</>}
                {': '}
              </span>
              <span className="font-semibold">заказано {scope.all.count} на {rub(scope.all.sum)} ₽</span>
            </p>
            {pickedClient?.clientId != null && (
              <Link href={`/b2b-crm/report?${new URLSearchParams({ client: String(pickedClient.clientId), ...(dateFrom ? { from: dateFrom } : {}), ...(dateTo ? { to: dateTo } : {}) })}`}
                className="text-[11px] text-[#0071e3] hover:underline whitespace-nowrap">Отчёт по клиенту →</Link>
            )}
          </div>
          <p className="text-[11px] text-[#6b6b66] mt-1">
            в работе {scope.active.count} · {rub(scope.active.sum)} ₽ · отгружено {scope.shipped.count} · {rub(scope.shipped.sum)} ₽
            <span className="text-[#c4c4be]"> | </span>
            {paidErr ? (
              <span className="text-red-600">оплата не загрузилась: {paidErr}</span>
            ) : !paidByOrderId ? (
              <span className="text-[#9a9a95]">оплата загружается…</span>
            ) : (
              <span title="По платежам из банка, кассы и отметок «Оплачен» (таблица payments), а не по галочкам в заказе">
                <span className="text-emerald-700">оплачено {scope.paid.count} · {rub(scope.paid.sum)} ₽</span>
                {scope.paidByMark.count > 0 && (
                  <span className="text-[#9a9a95]" title="«Оплачен» поставлен человеком, а в загруженных выписках банка денег за эти заказы нет: оплата на ИП, наличными — или отметка ошибочная. Подтвердится сама, когда платёж придёт выпиской.">
                    {' '}(из них только отметкой {scope.paidByMark.count} · {rub(scope.paidByMark.sum)} ₽)
                  </span>
                )}
                {scope.partial.count > 0 && <> · <span className="text-amber-700">частично {scope.partial.count} · {rub(scope.partial.sum)} ₽</span></>}
                {' · '}<span className={scope.unpaid.count ? 'text-red-600' : ''}>без платежей {scope.unpaid.count} · {rub(scope.unpaid.sum)} ₽</span>
                {scope.ownCost.count > 0 && <> · <span className="text-[#3a55a0]" title="Переделки по нашей вине: заказ и его сумма есть, клиенту не выставляются и в долг не входят">за счёт M GLASS {scope.ownCost.count} · {rub(scope.ownCost.sum)} ₽</span></>}
              </span>
            )}
          </p>
          {scope.all.count !== filteredOrders.length && (
            <p className="text-[11px] text-[#9a9a95] mt-1">Ниже в списке {filteredOrders.length} из них — по выбранному этапу и сроку.</p>
          )}
        </div>
      )}

      {/* Результат */}
      <div ref={listTopRef} className="scroll-mt-4" />
      {productionDayMode ? (() => {
        const groups = productionDayGroups
        const totalCritical = groups.overdue.length + groups.today.length + groups.tomorrow.length + groups.ready.length
        const needsControlCount =
          groups.overdue.filter(requiresDeadlineControl).length +
          groups.today.filter(requiresDeadlineControl).length +
          groups.tomorrow.filter(requiresDeadlineControl).length
        const displayGroups = showOnlyNeedsControl
          ? {
              overdue:  groups.overdue.filter(requiresDeadlineControl),
              today:    groups.today.filter(requiresDeadlineControl),
              tomorrow: groups.tomorrow.filter(requiresDeadlineControl),
              ready:    [] as Order[],
            }
          : groups
        const sections = [
          { emoji: '🔥', label: 'Просрочено',        key: 'overdue',   orders: displayGroups.overdue,   color: 'text-red-600',     hdr: 'bg-red-50/50' },
          { emoji: '🟠', label: 'Срок сегодня',      key: 'today',     orders: displayGroups.today,     color: 'text-amber-700',   hdr: 'bg-amber-50/50' },
          { emoji: '🟡', label: 'Срок завтра',       key: 'tomorrow',  orders: displayGroups.tomorrow,  color: 'text-yellow-700',  hdr: 'bg-yellow-50/50' },
          { emoji: '✅', label: 'Готово / упаковано', key: 'ready',     orders: displayGroups.ready,     color: 'text-emerald-700', hdr: 'bg-emerald-50/50' },
        ] as const
        if (totalCritical === 0) {
          return (
            <div className="bg-white border border-[#e4e4e0] rounded-xl p-12 text-center">
              <p className="text-[15px] font-medium text-emerald-700">✅ На сегодня критичных B2B-заказов нет</p>
            </div>
          )
        }
        if (showOnlyNeedsControl && needsControlCount === 0) {
          return (
            <div className="bg-white border border-[#e4e4e0] rounded-xl p-10 text-center">
              <p className="text-[14px] font-medium text-emerald-700">✅ Все срочные заказы уже взяты в контроль</p>
            </div>
          )
        }
        return (
          <div className="space-y-3">
            {/* Сводка */}
            <div className="bg-white border border-[#e4e4e0] rounded-xl px-4 py-2.5 flex flex-wrap gap-5 text-[12px] items-center">
              <span className="text-[11px] font-semibold uppercase tracking-widest text-[#b0b0aa]">Сегодня</span>
              <span><span className="text-[#9a9a95]">Просрочено:</span><span className="font-bold text-red-600 ml-1">{groups.overdue.length}</span></span>
              <span><span className="text-[#9a9a95]">Сегодня:</span><span className="font-bold text-amber-700 ml-1">{groups.today.length}</span></span>
              <span><span className="text-[#9a9a95]">Завтра:</span><span className="font-bold text-yellow-700 ml-1">{groups.tomorrow.length}</span></span>
              <span><span className="text-[#9a9a95]">Готово:</span><span className="font-bold text-emerald-700 ml-1">{groups.ready.length}</span></span>
              <span>
                <span className="text-[#9a9a95]">Требуют контроля:</span>
                <span className={`font-bold ml-1 ${needsControlCount > 0 ? 'text-red-600' : 'text-emerald-600'}`}>{needsControlCount}</span>
              </span>
              <button
                onClick={() => setShowOnlyNeedsControl(v => !v)}
                className={`ml-auto text-[11px] font-medium px-2.5 py-1 rounded-lg border transition-colors ${
                  showOnlyNeedsControl
                    ? 'bg-red-600 text-white border-red-600 hover:bg-red-700'
                    : 'bg-white text-[#6b6b66] border-[#e4e4e0] hover:border-red-400 hover:text-red-600'
                }`}>
                ⚠️ Требуют контроля
              </button>
            </div>
            {/* Группы */}
            {(() => {
              function renderPdRow(order: Order) {
                const pn = order.parsedNotes
                const isOpen = expanded === order.id
                const finalPrice = getFinalPrice(order)
                const ds = getDeadlineStatus(order)
                const payStatus = getOrderPayStatus(order)
                const dc = pn.deadline_control
                return (
                  <div key={order.id}>
                    <div
                      className="px-4 py-2.5 flex items-start justify-between gap-3 hover:bg-[#fafaf9] transition-colors cursor-pointer"
                      onClick={() => setExpanded(isOpen ? null : order.id)}>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {order.client_id != null && pointClients.has(order.client_id) && <PointBadge />}{order.source === 'partner' && <span title="Посчитал клиент в кабинете — перепроверьте позиции перед запуском" className="text-[10px] font-semibold px-1.5 py-px rounded-full bg-[#eef4ff] text-[#2b5fd9] flex-shrink-0">Из кабинета</span>}
                          <span className="text-[13px] font-bold font-mono text-[#111110] bg-[#f0f0ec] px-2 py-px rounded flex-shrink-0">
                            {order.custom_number?.trim() || `00${order.id}`}
                          </span>
                          {order.client_order_number && (
                            <span className="text-[10px] font-mono text-[#6b6b66] bg-[#f8f8f5] border border-[#e4e4e0] px-1.5 py-px rounded flex-shrink-0">
                              кл.{order.client_order_number}
                            </span>
                          )}
                          <span className="text-[13px] font-semibold text-[#111110]">{order.client_name}</span>
                          <span className={`text-[10px] font-medium px-1.5 py-px rounded-full ${DEADLINE_BADGE[ds.status]}`}>
                            {ds.label}
                          </span>
                          {(dc?.next_action || dc?.reason) && (
                            <span className="text-[9px] font-medium px-1.5 py-px rounded-full bg-[#f0f0ec] text-[#6b6b66] flex-shrink-0">📝 Контроль</span>
                          )}
                          {(() => { const pb = PAY_BADGE[payStatus]; const oc = ownCostRemakeOf(order.parsedNotes); const who = oc ? { label: '', title: ownCostRemakeLabel(oc) } : paidWho[order.id]; return pb ? (
                            <span title={who?.title} className={`text-[9px] font-medium px-1.5 py-px rounded-full flex-shrink-0 ${pb.cls}`}>{pb.label}{who?.label ? ` · ${who.label}` : ''}</span>
                          ) : null })()}
                          {requiresDeadlineControl(order) && (
                            <>
                              <span className="text-[9px] font-medium px-1.5 py-px rounded-full bg-red-50 text-red-600 border border-red-100 flex-shrink-0">⚠️ Нет контроля</span>
                              <button
                                onClick={e => { e.stopPropagation(); quickPatchDc(order.id, { next_check_date: tomorrowDateStr() }) }}
                                disabled={dcSaving === order.id}
                                className="text-[9px] font-medium px-1.5 py-px rounded-full bg-amber-50 text-amber-700 border border-amber-200 flex-shrink-0 hover:bg-amber-100 transition-colors disabled:opacity-50">
                                {dcSaving === order.id ? '...' : '📅 завтра'}
                              </button>
                            </>
                          )}
                        </div>
                        {dc && (dc.next_action || dc.responsible || dc.next_check_date) && (
                          <div className="mt-1 text-[10px] text-[#6b6b66] flex flex-wrap gap-x-3 gap-y-0.5">
                            {dc.next_action && <span>→ {dc.next_action}</span>}
                            {dc.responsible && <span className="font-medium text-[#111110]">{dc.responsible}</span>}
                            {dc.next_check_date && (
                              <span>📅 {new Date(dc.next_check_date + 'T00:00:00').toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit' })}</span>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {msgRowButton(order)}
                        {updRowChip(order)}
                        {!pn.stages?.shipped && lastStageLabel(pn.stages) && (
                          <span className="text-[10px] text-[#9a9a95]">{lastStageLabel(pn.stages)}</span>
                        )}
                        <span className="text-[12px] font-semibold font-mono text-[#111110]">{fmt(finalPrice)}</span>
                        <svg className={`w-3 h-3 text-[#c4c4be] flex-shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5l7 7-7 7" />
                        </svg>
                      </div>
                    </div>
                    {isOpen && renderOrderBody(order)}
                  </div>
                )
              }
              return sections.map(sec => (
                <div key={sec.key} className="bg-white border border-[#e4e4e0] rounded-xl overflow-hidden">
                  <div className={`px-4 py-2 flex items-center gap-1.5 border-b border-[#f0f0ec] ${sec.hdr}`}>
                    <span className="text-[13px] font-bold text-[#111110]">{sec.emoji} {sec.label} —</span>
                    <span className={`text-[13px] font-bold ${sec.color}`}>{sec.orders.length}</span>
                  </div>
                  {sec.orders.length === 0 ? (
                    <p className="px-4 py-3 text-[12px] text-[#b0b0aa]">Нет заказов</p>
                  ) : sec.key === 'overdue' ? (
                    (() => {
                      const byMonth = new Map<string, Order[]>()
                      for (const o of sec.orders) {
                        const mk = getOrderMonthKey(o)
                        const existing = byMonth.get(mk)
                        if (existing) existing.push(o)
                        else byMonth.set(mk, [o])
                      }
                      const sortedMonths = [...byMonth.keys()].sort((a, b) => b.localeCompare(a))
                      return (
                        <div className="divide-y divide-[#f0f0ec]">
                          {sortedMonths.map(monthKey => {
                            const monthOrders = byMonth.get(monthKey)!
                            const monthLabel = formatMonthKey(monthKey)
                            return (
                              <div key={monthKey}>
                                <div className="px-4 py-2 bg-red-50/40 flex items-center gap-2">
                                  <span className="text-[11px] font-semibold text-red-700">{monthLabel}</span>
                                  <span className="text-[11px] text-red-400">— {monthOrders.length} зак.</span>
                                  {/* Раньше здесь ставилась сегодняшняя дата всему месяцу: у прошлых отгрузок —
                                      неверная дата, после включения серии — риск второго УПД. Разбор — с датой по заказу. */}
                                  <Link href="/b2b-today/shipments"
                                    title="Разбор отгрузок: у каждого заказа своя дата — по умолчанию день упаковки"
                                    className="ml-auto text-[10px] font-medium px-2.5 py-1 rounded-lg border border-red-200 text-red-700 bg-white hover:bg-red-50 transition-colors">
                                    Разобрать отгрузки с датами →
                                  </Link>
                                </div>
                                <div className="divide-y divide-[#f8f8f7]">
                                  {monthOrders.map(renderPdRow)}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )
                    })()
                  ) : (
                    <div className="divide-y divide-[#f8f8f7]">
                      {sec.orders.map(renderPdRow)}
                    </div>
                  )}
                </div>
              ))
            })()}
          </div>
        )
      })() : isFiltered ? (
        <div>
          <p className="text-[11px] text-[#8a8a85] mb-2 px-1">
            {filteredOrders.length === 0 ? 'Заказов не найдено' : `Найдено: ${filteredOrders.length} заказов на ${rub(filteredSum)} ₽`}
            {boardFilter === 'in_work' && filteredOrders.length > 0 && ` · сверху самые старые, первый — ${daysInWorkLabel(daysInWork(launchDayOf(filteredOrders[0]), today))}`}
          </p>
          {filteredOrders.length === 0 ? (
            <div className="bg-white border border-[#e4e4e0] rounded-xl p-10 text-center text-[13px] text-[#8a8a85]">
              {boardFilter !== null            ? `Нет заказов в категории "${BOARD_FILTER_LABELS[boardFilter]}"` :
               deadlineFilter === 'overdue'  ? 'Просроченных заказов нет' :
               deadlineFilter === 'today'    ? 'Заказов со сроком сегодня нет' :
               deadlineFilter === 'tomorrow' ? 'Заказов со сроком завтра нет' :
               deadlineFilter === 'normal'   ? 'Заказов в нормальном сроке нет' :
               deadlineFilter === 'ready'    ? 'Готовых заказов нет' :
               deadlineFilter === 'shipped'  ? 'Отгруженных заказов нет' :
               deadlineFilter === 'unknown'  ? 'Заказов без определённого срока нет' :
               'Нет заказов по выбранным фильтрам'}
              {scopeOrders.length > 0 && (
                <button type="button" onClick={() => { setStageFilter('all'); setDeadlineFilter('all'); setBoardFilter(null) }}
                  className="block mx-auto mt-3 text-[#111110] underline">Показать во всех заказах: {scopeOrders.length}</button>
              )}
              {search.trim() !== '' && scopeOrders.length === 0 && (
                <div className="mt-3 max-w-xl mx-auto"><OrderLookup query={search} title="Вне этого списка: архив, просчёты, старые заказы" /></div>
              )}
            </div>
          ) : (
            <div className="bg-white border border-[#e4e4e0] rounded-xl overflow-hidden divide-y divide-[#f8f8f7]">
              {filteredOrders.map(order => {
                const pn = order.parsedNotes
                const isShipped = !!pn.stages?.shipped
                const finalPrice = getFinalPrice(order)
                const launchedDate = pn.launched_at ? fmtDate(pn.launched_at) : fmtDate(order.created_at)
                const ds = getDeadlineStatus(order)
                const payStatus = getOrderPayStatus(order)
                const isOpen = expanded === order.id

                return (
                  <div key={order.id} className={`border-l-4 ${isShipped ? 'border-l-emerald-500' : 'border-l-red-400'}`}>
                    <div className="px-4 py-2.5 cursor-pointer hover:bg-[#fafaf9] transition-colors"
                      onClick={() => setExpanded(isOpen ? null : order.id)}>
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={selectedOrderIds.has(order.id)}
                          onChange={() => toggleOrderSelection(order.id)}
                          onClick={e => e.stopPropagation()}
                          className="flex-shrink-0 cursor-pointer accent-[#111110] w-3.5 h-3.5 mt-[3px]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {isOwner ? (
                              <Link href={`/cfo/order-economics/${order.id}`} onClick={e => e.stopPropagation()}
                                title="Экономика заказа: себестоимость, расход, маржа"
                                className="text-[13px] font-bold text-[#111110] bg-[#f0f0ec] px-2 py-px rounded font-mono flex-shrink-0 hover:bg-blue-50 hover:text-blue-700 transition-colors">
                                {order.custom_number?.trim() || `00${order.id}`}<span className="ml-1 text-[10px] font-sans opacity-40">↗</span>
                              </Link>
                            ) : (
                              <span className="text-[13px] font-bold text-[#111110] bg-[#f0f0ec] px-2 py-px rounded font-mono flex-shrink-0">
                                {order.custom_number?.trim() || `00${order.id}`}
                              </span>
                            )}
                            {order.client_order_number && (
                              <span className="text-[10px] text-[#6b6b66] bg-[#f8f8f5] border border-[#e4e4e0] px-1.5 py-px rounded font-mono flex-shrink-0">
                                кл.{order.client_order_number}
                              </span>
                            )}
                            {order.client_id != null && pointClients.has(order.client_id) && <PointBadge />}{order.source === 'partner' && <span title="Посчитал клиент в кабинете — перепроверьте позиции перед запуском" className="text-[10px] font-semibold px-1.5 py-px rounded-full bg-[#eef4ff] text-[#2b5fd9] flex-shrink-0">Из кабинета</span>}
                            <span className="text-[13px] font-semibold text-[#111110] truncate">{order.client_name}</span>
                            {ds.status !== 'normal' && ds.status !== 'unknown' && (
                              <span className={`text-[10px] font-medium px-1.5 py-px rounded-full flex-shrink-0 ${DEADLINE_BADGE[ds.status]}`}>
                                {ds.label}
                              </span>
                            )}
                            {(pn.deadline_control?.next_action || pn.deadline_control?.reason) && (
                              <span className="text-[9px] font-medium px-1.5 py-px rounded-full bg-[#f0f0ec] text-[#6b6b66] flex-shrink-0">📝 Контроль</span>
                            )}
                            {(() => { const pb = PAY_BADGE[payStatus]; const oc = ownCostRemakeOf(order.parsedNotes); const who = oc ? { label: '', title: ownCostRemakeLabel(oc) } : paidWho[order.id]; return pb ? (
                              <span title={who?.title} className={`text-[9px] font-medium px-1.5 py-px rounded-full flex-shrink-0 ${pb.cls}`}>{pb.label}{who?.label ? ` · ${who.label}` : ''}</span>
                            ) : null })()}
                          </div>
                          <p className="text-[11px] text-[#9a9a95] mt-0.5">
                            {boardFilter === 'in_work' && <span className="font-semibold text-[#111110]">{daysInWorkLabel(daysInWork(launchDayOf(order), today))} · </span>}
                            {launchedDate}
                            {' · '}{order.items.length} поз.
                            {(order.total_area ?? 0) > 0 && ` · ${order.total_area.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} м²`}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {msgRowButton(order)}
                        {updRowChip(order)}
                        {(() => {
                          // A23: компактный признак долга в свёрнутой строке — молчит без платежей
                          const rem = orderRemainder(order)
                          if (!rem.outstanding) return null
                          return (
                            <span title={`Оплачено ${fmt(rem.paid)} из ${fmt(rem.total)}`}
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full whitespace-nowrap ${isShipped ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-700'}`}>
                              {isShipped ? '⚠️' : ''} −{fmt(rem.remainder)}
                            </span>
                          )
                        })()}
                        <span className="text-[13px] font-semibold text-[#111110] font-mono">{fmt(finalPrice)}</span>
                        {canDelete && (
                          <button
                            onClick={e => { e.stopPropagation(); setDeletingId(order.id) }}
                            title="Удалить заказ"
                            className="p-1 rounded text-[#d4d4ce] hover:text-red-500 hover:bg-red-50 transition-colors">
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                          </button>
                        )}
                        <svg className={`w-3 h-3 text-[#c4c4be] flex-shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5l7 7-7 7" />
                        </svg>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {visibleStages(pn.stages).map(stage => {
                        const doneDate = pn.stages?.[stage.key]
                        const done = !!doneDate
                        return (
                          <button
                            key={stage.key}
                            onClick={e => { e.stopPropagation(); toggleStage(order.id, stage.key) }}
                            title={stageTitle(stage.key, doneDate, pn.payment_source, 'Отметить')}
                            className={`flex flex-col items-center px-2 py-0.5 rounded text-[10px] font-medium transition-all border select-none ${
                              done
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white text-[#9a9a95] border-[#e4e4e0] hover:border-[#111110] hover:text-[#111110]'
                            }`}>
                            {stage.label}
                            {done && doneDate && (
                              <span className="text-[8px] font-normal opacity-60 leading-none">
                                {new Date(doneDate).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit' })}
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                    </div>
                    {isOpen && renderOrderBody(order)}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        monthGroups.length === 0 ? (
          <div className="bg-white border border-[#e4e4e0] rounded-xl p-10 text-center text-[13px] text-[#8a8a85]">
            Заказов пока нет
          </div>
        ) : (
          <div className="space-y-2">
            {yearGroups.map(yg => {
              const yearOpen = expandedYears.has(yg.year)
              return (
                <div key={yg.year} className="bg-white border border-[#e4e4e0] rounded-xl overflow-hidden">
                  <button
                    className="w-full px-4 py-3 flex items-center justify-between transition-colors text-left bg-[#fafaf9] hover:bg-[#f0f0ec]"
                    onClick={() => toggleYear(yg.year)}>
                    <div className="flex items-center gap-2">
                      <h2 className="text-[15px] font-bold text-[#111110]">{yg.year === 0 ? 'Без даты запуска' : `${yg.year} год`}</h2>
                      <span className="text-[11px] text-[#9a9a95]">{yg.count} заказов · {yg.months.length} мес.</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[13px] font-semibold font-mono text-[#111110]">{yg.total.toLocaleString('ru-RU')} ₽</span>
                      <svg className={`w-4 h-4 transition-transform flex-shrink-0 text-[#c4c4be] ${yearOpen ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5l7 7-7 7" />
                      </svg>
                    </div>
                  </button>
                  {yearOpen && (
                    <div className="border-t border-[#f0f0ec] p-2 space-y-2">
                      {yg.months.map(group => {
              const isMonthOpen = expandedMonths.has(group.key)
              return (
                <div key={group.key} className={`bg-white border rounded-xl overflow-hidden ${group.noLaunch ? 'border-amber-300' : 'border-[#e4e4e0]'}`}>
                  <button
                    className={`w-full px-4 py-2.5 flex items-center justify-between transition-colors text-left ${group.noLaunch ? 'bg-amber-50 hover:bg-amber-100' : 'hover:bg-[#fafaf9]'}`}
                    onClick={() => toggleMonth(group.key)}>
                    <div className="flex items-center gap-2">
                      <h2 className={`text-[13px] font-bold ${group.noLaunch ? 'text-amber-800' : 'text-[#111110]'}`}>{group.label}</h2>
                      <span className={`text-[11px] ${group.noLaunch ? 'text-amber-700' : 'text-[#9a9a95]'}`}>{group.orders.length} заказов</span>
                      {group.noLaunch && (
                        <span className="text-[10px] font-medium text-amber-700">— нужно проставить дату запуска</span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`text-[13px] font-semibold font-mono ${group.noLaunch ? 'text-amber-800' : 'text-[#111110]'}`}>
                        {group.total.toLocaleString('ru-RU')} ₽
                      </span>
                      <svg className={`w-3.5 h-3.5 transition-transform flex-shrink-0 ${group.noLaunch ? 'text-amber-600' : 'text-[#c4c4be]'} ${isMonthOpen ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5l7 7-7 7" />
                      </svg>
                    </div>
                  </button>

                  {isMonthOpen && (
                    <div className="border-t border-[#f0f0ec] divide-y divide-[#f8f8f7]">
                      {group.orders.map((order, orderIdx) => {
                        const isOpen = expanded === order.id
                        const pn = order.parsedNotes
                        const quoteDate = fmtDate(order.created_at)
                        const launchIso = effectiveLaunchDate(order)
                        const launchedDate = launchIso ? fmtDate(launchIso) : null
                        const createdByName = getCreatedByName(order)
                        const launchedByName = getLaunchedByName(order)
                        const isShipped = !!pn.stages?.shipped
                        const ds = getDeadlineStatus(order)
                        const payStatus = getOrderPayStatus(order)
                        const finalPrice = getFinalPrice(order)
                        const lastDoneIdx = STAGES.map((s, i) => pn.stages?.[s.key] ? i : -1).reduce((max, i) => Math.max(max, i), -1)

                        return (
                          <div key={order.id} className={`border-l-4 ${isShipped ? 'border-l-emerald-500' : 'border-l-red-400'}`}>
                            <div
                              className="w-full px-4 py-2 flex items-center justify-between gap-3 hover:bg-[#fafaf9] transition-colors cursor-pointer"
                              onClick={() => setExpanded(isOpen ? null : order.id)}>
                              <div className="flex items-center gap-2 flex-1 min-w-0">
                                <span onClick={e => e.stopPropagation()} className="flex-shrink-0 flex items-center">
                                  <input
                                    type="checkbox"
                                    checked={selectedOrderIds.has(order.id)}
                                    onChange={() => toggleOrderSelection(order.id)}
                                    className="cursor-pointer accent-[#111110] w-3.5 h-3.5"
                                  />
                                </span>
                                {/* Порядковый номер запуска в месяце: список идёт с новых, номер — с первого запуска. */}
                                <span className="text-[10px] font-bold text-[#d4d4ce] flex-shrink-0 w-4 text-right">{group.orders.length - orderIdx}</span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    {isOwner ? (
                                      <Link href={`/cfo/order-economics/${order.id}`} onClick={e => e.stopPropagation()}
                                        title="Экономика заказа: себестоимость, расход, маржа"
                                        className="text-[15px] font-bold font-mono text-[#111110] bg-[#f0f0ec] px-2 py-0.5 rounded flex-shrink-0 hover:bg-blue-50 hover:text-blue-700 transition-colors">
                                        {order.custom_number?.trim() || `00${order.id}`}<span className="ml-1 text-[10px] font-sans opacity-40">↗</span>
                                      </Link>
                                    ) : (
                                      <span className="text-[15px] font-bold font-mono text-[#111110] bg-[#f0f0ec] px-2 py-0.5 rounded flex-shrink-0">
                                        {order.custom_number?.trim() || `00${order.id}`}
                                      </span>
                                    )}
                                    {order.client_order_number && (
                                      <span className="text-[10px] font-mono text-[#6b6b66] bg-[#f8f8f5] border border-[#e4e4e0] px-1.5 py-px rounded flex-shrink-0">
                                        кл.{order.client_order_number}
                                      </span>
                                    )}
                                    {order.client_id != null && pointClients.has(order.client_id) && <PointBadge />}{order.source === 'partner' && <span title="Посчитал клиент в кабинете — перепроверьте позиции перед запуском" className="text-[10px] font-semibold px-1.5 py-px rounded-full bg-[#eef4ff] text-[#2b5fd9] flex-shrink-0">Из кабинета</span>}
                                    <p className="text-[14px] font-bold text-[#111110]">{order.client_name}</p>
                                    {ds.status !== 'normal' && ds.status !== 'unknown' && (
                                      <span className={`text-[10px] font-medium px-1.5 py-px rounded-full ${DEADLINE_BADGE[ds.status]}`}>
                                        {ds.label}
                                      </span>
                                    )}
                                    {(pn.deadline_control?.next_action || pn.deadline_control?.reason) && (
                                      <span className="text-[9px] font-medium px-1.5 py-px rounded-full bg-[#f0f0ec] text-[#6b6b66]">📝 Контроль</span>
                                    )}
                                    {(() => { const pb = PAY_BADGE[payStatus]; const oc = ownCostRemakeOf(order.parsedNotes); const who = oc ? { label: '', title: ownCostRemakeLabel(oc) } : paidWho[order.id]; return pb ? (
                                      <span title={who?.title} className={`text-[9px] font-medium px-1.5 py-px rounded-full flex-shrink-0 ${pb.cls}`}>{pb.label}{who?.label ? ` · ${who.label}` : ''}</span>
                                    ) : null })()}
                                    {lastDoneIdx >= 0 && !isShipped && (
                                      <span className="text-[10px] text-[#9a9a95]">· {STAGES[lastDoneIdx].label}</span>
                                    )}
                                  </div>
                                  <p className="text-[10px] text-[#9a9a95] flex flex-wrap items-center gap-x-2">
                                    <span>#{order.id}</span>
                                    <span>создан {quoteDate}</span>
                                    {launchedDate
                                      ? <span>· запуск {launchedDate}</span>
                                      : <span className="text-amber-600 font-medium">· запуск: не запущен</span>}
                                    <span>· {(order.items as unknown[]).length} поз.</span>
                                    <span>· Просчитал: <span className="text-[#6b6b66] font-medium">{createdByName ?? '—'}</span></span>
                                    <span>· Запустил: <span className="text-[#6b6b66] font-medium">{launchedByName ?? '—'}</span></span>
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 flex-shrink-0">
                                {msgRowButton(order)}
                                {updRowChip(order)}
                                <div className="text-right">
                                  <p className="text-[13px] font-semibold text-[#111110]">{fmt(finalPrice)}</p>
                                  {(order.discount_percent ?? 0) > 0 && (
                                    <p className="text-[10px] text-emerald-600">−{order.discount_percent}%</p>
                                  )}
                                </div>
                                {canDelete && (
                                  <button
                                    onClick={e => { e.stopPropagation(); setDeletingId(order.id) }}
                                    title="Удалить заказ"
                                    className="p-1 rounded text-[#d4d4ce] hover:text-red-500 hover:bg-red-50 transition-colors">
                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                  </button>
                                )}
                                <svg className={`w-3 h-3 text-[#c4c4be] flex-shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5l7 7-7 7" />
                                </svg>
                              </div>
                            </div>

                            {isOpen && renderOrderBody(order)}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )
      )}

      {/* Material Requirement Modal */}
      {showMaterialReq && (() => {
        const groups    = computeMaterialRequirement(selectedOrderIds, orders, materials, variantsByMaterialId)
        const totalArea = groups.reduce((s, g) => s + g.areaM2, 0)
        const totalWeight = groups.reduce((s, g) => s + g.weightKg, 0)
        const totalCost = groups.reduce((s, g) => s + (g.estimatedCost ?? 0), 0)
        const hasCost   = groups.some(g => g.estimatedCost != null)
        return (
          <div
            className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
            onClick={() => setShowMaterialReq(false)}>
            <div
              className="bg-white rounded-2xl w-full max-w-5xl max-h-[90vh] overflow-hidden flex flex-col shadow-2xl"
              onClick={e => e.stopPropagation()}>

              {/* Header */}
              <div className="px-5 py-4 border-b border-[#e4e4e0] flex items-center justify-between flex-shrink-0">
                <div>
                  <h2 className="text-[16px] font-semibold text-[#111110]">Ориентировочная потребность материала</h2>
                  <p className="text-[12px] text-[#9a9a95] mt-0.5">Выбрано заказов: {selectedOrderIds.size}</p>
                </div>
                <button onClick={() => setShowMaterialReq(false)} className="text-[#c4c4be] hover:text-[#111110] text-[20px] leading-none px-1">✕</button>
              </div>

              {groups.length === 0 ? (
                <div className="p-10 text-center text-[13px] text-[#9a9a95]">В выбранных заказах нет позиций</div>
              ) : (
                <>
                  {/* Totals */}
                  <div className="px-5 py-3 bg-[#fafaf9] border-b border-[#e4e4e0] flex flex-wrap gap-6 flex-shrink-0 text-[12px]">
                    <div>
                      <span className="text-[#9a9a95]">Всего м²: </span>
                      <span className="font-semibold">{totalArea.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}</span>
                    </div>
                    <div>
                      <span className="text-[#9a9a95]">Всего кг: </span>
                      <span className="font-semibold">{totalWeight.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}</span>
                    </div>
                    {hasCost && (() => {
                      // Группы без цены закупки молча выпадали из суммы — теперь видно,
                      // по скольким группам она посчитана (аудит итогов, A10).
                      const withCost = groups.filter(g => g.estimatedCost != null).length
                      return (
                        <div>
                          <span className="text-[#9a9a95]">Ориент. стоимость: </span>
                          <span className="font-semibold text-[#111110]">{totalCost.toLocaleString('ru-RU')} ₽</span>
                          {withCost < groups.length && (
                            <span className="text-[#9a9a95]"> · по {withCost} из {groups.length} групп (у остальных нет цены закупки)</span>
                          )}
                        </div>
                      )
                    })()}
                    <div>
                      <span className="text-[#9a9a95]">Групп материалов: </span>
                      <span className="font-semibold">{groups.length}</span>
                    </div>
                  </div>

                  {/* Warning */}
                  <div className="mx-5 mt-3 mb-1 flex-shrink-0 px-3 py-2.5 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-800 flex items-start gap-2">
                    <span className="flex-shrink-0 mt-0.5">⚠</span>
                    <span>Расчёт ориентировочный: листы считаются по площади с учётом отхода, без точной раскладки деталей на листе. Стоимость считается по целым листам — для маленьких заказов может отображаться минимум 1 лист. Для точного раскроя используйте раздел <b>B2B Раскрой</b>.</span>
                  </div>

                  {/* Table */}
                  <div className="overflow-auto flex-1">
                    <div className="overflow-x-auto">
                    <table className="w-full text-[12px]">
                      <thead className="bg-[#fafaf9] border-b border-[#e4e4e0] sticky top-0 z-10">
                        <tr>
                          <th className="text-left px-3 py-2.5 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Материал</th>
                          <th className="text-right px-3 py-2.5 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Толщина</th>
                          <th className="text-right px-3 py-2.5 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Формат листа</th>
                          <th className="text-right px-3 py-2.5 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">м² деталей</th>
                          <th className="text-right px-3 py-2.5 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Отход %</th>
                          <th className="text-right px-3 py-2.5 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Листов к закупке</th>
                          <th className="text-right px-3 py-2.5 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Вес кг</th>
                          <th className="text-right px-3 py-2.5 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Стоимость листов</th>
                          <th className="text-left px-3 py-2.5 text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Заказы</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f4f4f0]">
                        {groups.map(g => (
                          <tr key={g.materialKey} className={`hover:bg-[#fafaf9] ${g.unmatched ? 'bg-amber-50/30' : ''}`}>
                            <td className="px-3 py-2.5 min-w-[160px]">
                              <p className="font-medium text-[#111110]">{materialWithKind(g)}</p>
                              {g.category && <p className="text-[10px] text-[#9a9a95]">{g.category}</p>}
                              {g.unmatched && (
                                <p className="text-[10px] text-amber-700 mt-0.5">⚠ Не найден в справочнике</p>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-[#6b6b66] whitespace-nowrap">{g.thickness} мм</td>
                            <td className="px-3 py-2.5 text-right font-mono text-[11px] text-[#6b6b66] whitespace-nowrap">
                              {g.sheetWidth && g.sheetHeight ? (
                                <span>
                                  {g.sheetWidth}×{g.sheetHeight}
                                  {g.sheetFormatSource === 'material_fallback' && (
                                    <span className="ml-1 text-[9px] text-amber-600 font-normal">базовый</span>
                                  )}
                                </span>
                              ) : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#111110]">
                              {g.areaM2.toLocaleString('ru-RU', { maximumFractionDigits: 3 })}
                            </td>
                            <td className="px-3 py-2.5 text-right text-[#6b6b66]">{g.wastePercent}%</td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#111110]">
                              {g.sheetsCount != null ? g.sheetsCount : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-[#6b6b66]">
                              {g.weightKg.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                              {g.estimatedCost != null
                                ? <span className="font-semibold text-[#111110]">{g.estimatedCost.toLocaleString('ru-RU')} ₽</span>
                                : <span className="text-[#c4c4be]">—</span>}
                            </td>
                            <td className="px-3 py-2.5 min-w-[120px]">
                              <div className="flex flex-wrap gap-1">
                                {g.orderNums.map((n, i) => (
                                  <span key={i} className="text-[10px] font-mono bg-[#f0f0ec] px-1.5 py-px rounded whitespace-nowrap">{n}</span>
                                ))}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                  </div>

                  {/* Footer */}
                  <div className="px-5 py-3 border-t border-[#e4e4e0] flex items-center justify-between flex-shrink-0">
                    <button
                      onClick={() => setShowMaterialReq(false)}
                      className="text-[12px] text-[#9a9a95] hover:text-[#111110] transition-colors px-3 py-1.5">
                      Закрыть
                    </button>
                    <button
                      onClick={() => handleCreatePurchaseOrder(groups)}
                      disabled={creatingPurchaseOrder || groups.length === 0 || selectedOrderIds.size === 0}
                      className="text-[12px] font-medium px-4 py-2 rounded-lg bg-[#111110] text-white hover:bg-[#2a2a28] disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                      {creatingPurchaseOrder ? 'Создаём...' : '📋 Передать в закупку'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )
      })()}

      {/* Чем оплатили: от ответа зависит, выписывать ли УПД (Б5) */}
      {payAsk && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-xl">
            <h2 className="text-[16px] font-semibold text-[#111110] mb-1">Чем оплатили заказ {payAsk.label}?</h2>
            <p className="text-[13px] text-[#6b6b66] mb-5">
              На расчётный счёт — бухгалтерия выпишет УПД. Наличными — УПД не выписывается.
            </p>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => { const id = payAsk.id; setPayAsk(null); void applyPayment(id, 'paid', 'Перевод') }}
                className="py-2.5 rounded-lg bg-[#111110] text-white text-[13px] font-medium hover:bg-[#2a2a28] transition-colors">
                На расчётный счёт
              </button>
              <button
                onClick={() => { const id = payAsk.id; setPayAsk(null); void applyPayment(id, 'paid', 'Наличные') }}
                className="py-2.5 rounded-lg border border-[#e4e4e0] text-[13px] font-medium text-[#111110] hover:bg-[#f8f8f7] transition-colors">
                Наличными
              </button>
              <button
                onClick={() => setPayAsk(null)}
                className="py-2 text-[12px] text-[#9a9a95] hover:text-[#111110] transition-colors">
                Отмена
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Диалог архивирования */}
      {deletingId !== null && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-xl">
            <h2 className="text-[16px] font-semibold text-[#111110] mb-1">Архивировать заказ?</h2>
            <p className="text-[13px] text-[#6b6b66] mb-5">Заказ будет скрыт из списка. Данные сохранятся в базе.</p>
            <div className="flex gap-2">
              <button
                onClick={() => setDeletingId(null)}
                className="flex-1 py-2.5 rounded-lg border border-[#e4e4e0] text-[13px] font-medium text-[#6b6b66] hover:bg-[#f8f8f7] transition-colors">
                Отмена
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="flex-1 py-2.5 rounded-lg bg-[#111110] text-white text-[13px] font-medium hover:bg-[#2a2a28] disabled:opacity-40 transition-colors">
                {deleting ? 'Архивирование...' : 'Архивировать'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
