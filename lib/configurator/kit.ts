import { calcFinancialModel } from '@/lib/pricing/financialModel'
import { buildFromModel, type Assembly } from '@/components/configurator/scene/assembly'
import type { MModel } from '@/lib/configurator/arrangement'
import { inferShape } from '@/lib/configurator/hardwareShapes'
import { partForItem } from '@/lib/configurator/parts/registry'
import { hingeCount } from '@/lib/configurator/hinges'
import type { PriceByColor, BarStock, CatalogRef, Tier } from '@/lib/configurator/pricing'

// Прайс ПО МОДЕЛЯМ. Два уровня, чтобы цену позиции вбивать один раз:
//   Библиотека (на тариф) — позиция: наименование, роль, цены по цветам, ссылка на справочник.
//   Комплект модели (на модель × тариф) — слоты ролей со ссылками на позиции: порядок, ★ по
//   умолчанию, правило количества. Удалил роль из модели — библиотека не тронута.
// Количество каждой роли даёт ГЕОМЕТРИЯ (buildFromModel уже знает, что kp002 — к стене,
// kp006 — к стеклу, и сколько петель нужно по ширине/высоте двери).

// ── Роли ──────────────────────────────────────────────────────────
// Правило: позиции, работающие ОДНОВРЕМЕННО — разные роли (крепёж к стене + к стеклу + угловой).
// Позиции НА ВЫБОР — одна роль с несколькими записями (петля Balge или FDP-115).
export const ROLES = [
  'hinge', 'handle', 'handle-slide', 'roller',
  'mount-wall', 'mount-glass', 'mount-corner', 'mount-diag45', 'mount-stabilizer', 'connector',
  'cap', 'cap-end', 'seal-magnet', 'seal-bottom', 'seal-hinge',
  'profile', 'profile-wall', 'profile-floor', 'profile-top', 'profile-vertical',
  'tube', 'tube-diag45', 'tube-stabilizer',
] as const
export type RoleId = typeof ROLES[number]

export type RoleMeta = { label: string; kind: 'piece' | 'bar'; hint: string }
export const ROLE_META: Record<RoleId, RoleMeta> = {
  'hinge':        { label: 'Петли',                 kind: 'piece', hint: '2 или 3 — по ширине и высоте двери' },
  'handle':       { label: 'Ручка распашной',       kind: 'piece', hint: 'скоба / кноб — на дверь' },
  'handle-slide': { label: 'Ручка раздвижной',      kind: 'piece', hint: 'купе / врезная — на створку' },
  'roller':       { label: 'Ролики',                kind: 'piece', hint: 'каретки раздвижной створки' },
  'mount-wall':   { label: 'Крепление к стене',     kind: 'piece', hint: 'труба 30×10 → стена' },
  'mount-glass':  { label: 'Крепление к стеклу',    kind: 'piece', hint: 'держатель стекла на трубе' },
  'mount-corner': { label: 'Крепление угловое',     kind: 'piece', hint: 'Г-образное, труба → стекло' },
  'mount-diag45': { label: 'Крепление 45°',         kind: 'piece', hint: 'штанга «люкс» под 45° — два крепления' },
  'mount-stabilizer': { label: 'Крепление стабилизатора', kind: 'piece', hint: 'стабилизационная штанга' },
  'connector':    { label: 'Соединитель трубы',     kind: 'piece', hint: 'стык труб под углом' },
  'cap':          { label: 'Заглушка профиля',      kind: 'bar',   hint: 'погонная — только в проёме двери (стационар закрывает полость стеклом)' },
  'cap-end':      { label: 'Заглушка торцевая',     kind: 'piece', hint: 'только вручную — обычно стационар; задай количество' },
  'seal-magnet':  { label: 'Уплотнитель магнитный', kind: 'bar',   hint: 'притвор двери — по высоте двери' },
  'seal-bottom':  { label: 'Уплотнитель нижний',    kind: 'bar',   hint: 'низ створки — по ширине двери' },
  'seal-hinge':   { label: 'Уплотнитель петлевой',  kind: 'bar',   hint: 'стык со стационаром — по высоте двери' },
  'profile':      { label: 'Профиль',               kind: 'bar',   hint: 'по стене и по полу — хлысты' },
  'profile-wall': { label: 'Профиль по стене',      kind: 'bar',   hint: 'вертикаль у стены' },
  'profile-floor':{ label: 'Профиль по полу',       kind: 'bar',   hint: 'нижняя обвязка' },
  'profile-top':  { label: 'Профиль верхний',       kind: 'bar',   hint: 'верх — потолочный вариант и обвязка по периметру' },
  'profile-vertical': { label: 'Профиль вертикальный', kind: 'bar', hint: 'свободная вертикаль — только по периметру' },
  'tube':         { label: 'Труба / штанга',        kind: 'bar',   hint: '30×10 перпендикулярно — длина от глубины поддона' },
  'tube-diag45':  { label: 'Штанга 45°',            kind: 'bar',   hint: 'вариант «люкс»' },
  'tube-stabilizer': { label: 'Стабилизационная штанга', kind: 'bar', hint: 'распорка' },
}
export const isRole = (v: string): v is RoleId => (ROLES as readonly string[]).includes(v)

// Крупные блоки комплекта: владелец мыслит «труба», «крепление трубы», «уплотнители»,
// а роль — это уже подгруппа внутри блока (крепление к стене / к стеклу / угловое).
export const ROLE_GROUPS: { id: string; title: string; roles: RoleId[] }[] = [
  { id: 'glass-hw', title: 'Петли и ручки', roles: ['hinge', 'handle', 'handle-slide', 'roller'] },
  { id: 'tube', title: 'Труба / штанга', roles: ['tube', 'tube-diag45', 'tube-stabilizer'] },
  { id: 'mounts', title: 'Крепление трубы', roles: ['mount-wall', 'mount-glass', 'mount-corner', 'mount-diag45', 'mount-stabilizer', 'connector'] },
  { id: 'profile', title: 'Профиль', roles: ['profile', 'profile-wall', 'profile-floor', 'profile-top', 'profile-vertical'] },
  { id: 'caps', title: 'Заглушки', roles: ['cap', 'cap-end'] },
  { id: 'seals', title: 'Уплотнители', roles: ['seal-magnet', 'seal-hinge', 'seal-bottom'] },
]
// П-профиль у нас один и тот же на все стороны — по стене, по полу, по верху.
// Поэтому по умолчанию в комплекте ОДИН слот «Профиль», и все куски сторон уходят
// в общий раскрой (из одного хлыста кроятся и стойка, и низ). Развести стороны по
// разным артикулам можно — достаточно завести отдельный слот стороны.
export const PROFILE_SIDES: RoleId[] = ['profile-wall', 'profile-floor', 'profile-top', 'profile-vertical']

// Куски для bar-роли: общий «Профиль» собирает стороны, у которых нет своего слота.
export function piecesForRole(q: KitQuantities, kit: ModelKit, role: RoleId): number[] {
  // Низ только под неподвижными стёклами — вариант модели (решение 3 маршрута); без него
  // профиль идёт сквозным и под дверью, как раньше.
  const src = kit.floorProfile === 'fixed-only' && q.fixedFloor ? { ...q.barPieces, ...q.fixedFloor } : q.barPieces
  const own = src[role] ?? []
  if (role !== 'profile') return own
  const sides = PROFILE_SIDES.filter(r => !kit.slots.some(sl => sl.role === r))
  return [...own, ...sides.flatMap(r => src[r] ?? [])]
}

export const groupOfRole = (role: RoleId) => ROLE_GROUPS.find(g => g.roles.includes(role)) ?? ROLE_GROUPS[0]

// Форма для 3D по роли — чтобы у крепления не подставлялась петля просто потому,
// что название не разобралось.
const ROLE_SHAPE: Partial<Record<RoleId, string>> = {
  hinge: 'hinge-glass', handle: 'handle-bar', 'handle-slide': 'handle-inset', roller: 'roller',
  'mount-wall': 'mount-wall', 'mount-glass': 'mount-glass', 'mount-corner': 'mount-corner',
  'mount-diag45': 'mount-corner', 'mount-stabilizer': 'mount-wall', connector: 'connector',
  cap: 'cap', 'cap-end': 'cap',
}
export const autoShapeForRole = (name: string, role: RoleId): string => {
  // Есть паспорт этого артикула — сцена рисует его, а не общую форму роли (Ш4).
  const part = partForItem(name, role)
  if (part) return part.id
  const byName = inferShape(name)
  // inferShape по умолчанию отдаёт петлю — для не-петлевой роли это враньё, берём роль.
  const fallback = ROLE_SHAPE[role]
  if (byName === 'hinge-glass' && fallback && role !== 'hinge') return fallback
  return byName
}

// Точка установки из геометрии → роль. Геометрия называет фурнитуру артикулами,
// прайс мыслит ролями; эта таблица — единственный переводчик между контурами.
const PLACEMENT_ROLE: Record<string, RoleId> = {
  balge: 'hinge', dessau: 'hinge', sd210: 'handle', kupe: 'handle-slide', roller: 'roller',
  kp002: 'mount-wall', kp006: 'mount-glass', kp001: 'mount-corner', connector: 'connector', cap: 'cap',
}

// Геометрия может пометить узел явно (`spec`) — тогда роль берётся оттуда: у вариантов
// одной модели (труба 90° / 45° / стабилизатор / в потолок) артикулы разные, и по общему
// kind их не развести. Нет spec — работает старый фолбэк по kind/model.
const specRole = (spec: string | undefined, fallback: RoleId): RoleId =>
  spec && isRole(spec) ? spec : fallback

// Узел сцены → роль комплекта. Та же логика, что в подсчёте количеств ниже: клик по
// детали и строка прайса обязаны сойтись на одной роли, иначе разметка врёт.
export function nodeRole(n: { spec?: string; model?: string; metalKind?: string }): RoleId | null {
  const fallback = n.model
    ? PLACEMENT_ROLE[n.model]
    : (n.metalKind === 'rail' ? 'tube' : 'profile') as RoleId
  if (!n.spec && !fallback) return null
  return specRole(n.spec, fallback)
}

// Название позиции справочника → роль (подсказка при вставке; правится вручную).
export function inferRole(text: string): RoleId | null {
  const t = (text || '').toLowerCase()
  if (/уплотнител|шлегель|профиль.?уплотн/.test(t)) {
    if (/магнит/.test(t)) return 'seal-magnet'
    if (/нижн|низ |порог/.test(t)) return 'seal-bottom'
    return 'seal-hinge'
  }
  if (/заглушк|колпач/.test(t)) return /торцев|торец|заглушка на срез/.test(t) ? 'cap-end' : 'cap'
  if (/ролик|каретк/.test(t)) return 'roller'
  if (/соедин|коннектор/.test(t)) return 'connector'
  if (/петл|навес|hinge/.test(t)) return 'hinge'
  // «держатель стекла» и «крепление трубы к стеклу» — РАЗНЫЕ узлы: первый держит
  // полотно на трубе, второй пристыковывает трубу к перпендикулярному стеклу.
  if (/держател.*стекл/.test(t)) return 'mount-glass'
  if (/г-?образн|углов/.test(t)) return 'mount-corner'
  if (/(крепл|крепёж|крепеж).*труб.*стекл/.test(t)) return 'mount-corner'
  if (/(держател|крепл|крепёж|крепеж).*(стекл)/.test(t)) return 'mount-glass'
  if (/(держател|крепл|крепёж|крепеж).*(стен)/.test(t)) return 'mount-wall'
  if (/купе|врезн|утоплен/.test(t)) return 'handle-slide'
  if (/ручк|скоб|кноб|поручень/.test(t)) return 'handle'
  if (/труб|штанг/.test(t)) return 'tube'
  if (/профил/.test(t)) return 'profile'
  return null
}

// Длина хлыста из названия поставщика: «…прозрачный 2.2 м», «…, 1 м, для п-образного…».
// Уплотнители и заглушка продаются погонно — считать их штуками значит врать себе в цене.
export function parseLengthMm(text: string): number {
  const m = (text || '').replaceAll(',', '.').match(/(\d+(?:\.\d+)?)\s*м(?![а-яёa-z])/i)
  return m ? Math.round(parseFloat(m[1]) * 1000) : 0
}

// ── Библиотека позиций (на тариф) ─────────────────────────────────
export type LibraryItem = {
  id: string
  name: string
  role: RoleId
  prices?: PriceByColor      // piece: ₽/шт по цвету
  stocks?: BarStock[]        // bar: хлысты (длина + цена по цвету)
  ref?: CatalogRef           // провенанс: строка справочника поставщика
  shape?: string             // форма для 3D (переопределяет авто по названию)
  image?: string             // фото с сайта поставщика — видно, что именно ставим
  specs?: Record<string, string>   // характеристики с карточки: сечение, длина, угол
}
export type Library = { items: LibraryItem[] }

// ── Комплект модели (на модель × тариф) ───────────────────────────
export type QtyRule =
  | { mode: 'role' }                                        // сколько нужно модели по роли слота
  | { mode: 'fixed'; n: number }
  | { mode: 'per'; of: RoleId; k: number }                  // k × количество другой роли
  | { mode: 'client'; options: number[]; def: number }      // выбор клиента (петель 2 или 3)
export type KitEntry = { itemId: string; qty: QtyRule; primary?: boolean }
export type KitSlot = {
  role: RoleId
  title?: string
  select: 'one' | 'all'      // 'one' — клиент выбирает вариант; 'all' — работают все записи
  entries: KitEntry[]
}
export type ModelKit = {
  slots: KitSlot[]
  // Своя маржа модели: стационарная стенка и душевая под ключ не обязаны иметь одну.
  // Пусто → маржа тарифа из financial_settings.
  margin?: number
  // Роли, которые геометрия требует, а в изделии их осознанно НЕТ (владелец так собирает).
  // Без этого списка удалённая роль вечно висела бы предупреждением «нет позиции».
  excluded?: RoleId[]
  // Нижний профиль: 'through' — сквозной по всей стенке и под дверью (как рисует 3D);
  // 'fixed-only' — только под неподвижными стёклами, как собирает владелец (заказ 0245).
  // Пусто = 'through'. Решение 3 маршрута SHOWROOM_COST_ROUTE.
  floorProfile?: 'through' | 'fixed-only'
  // Цель «остаётся с заказа», % чека — своя у модели (решение владельца 7, 02.10).
  // Пусто → 100 − средние переменные плана CFO. По ней «Расчёт» считает цену для цели.
  target?: number
}

// Комплект из базы → ModelKit. Литерал обязан перечислить ВСЕ поля типа: getKit отдавал
// только slots, и маржа модели с исключёнными ролями молча терялись — в цене и при
// следующем сохранении из админки (она пишет все комплекты тарифа разом).
export function normalizeKit(raw: unknown): ModelKit | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!Array.isArray(r.slots)) return null
  const fields: { [K in keyof Required<ModelKit>]: ModelKit[K] | undefined } = {
    slots: r.slots as KitSlot[],
    margin: typeof r.margin === 'number' && Number.isFinite(r.margin) && r.margin > 0 && r.margin < 100 ? r.margin : undefined,
    excluded: Array.isArray(r.excluded)
      ? [...new Set(r.excluded.filter((x): x is RoleId => typeof x === 'string' && isRole(x)))]
      : undefined,
    floorProfile: r.floorProfile === 'fixed-only' || r.floorProfile === 'through' ? r.floorProfile : undefined,
    target: typeof r.target === 'number' && Number.isFinite(r.target) && r.target > 0 && r.target < 100 ? r.target : undefined,
  }
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as ModelKit
}

export const DEFAULT_QTY: QtyRule = { mode: 'role' }
export const emptyKit = (): ModelKit => ({ slots: [] })
export const emptyLibrary = (): Library => ({ items: [] })

// ── Количества из геометрии ───────────────────────────────────────
// Запас заглушки по ширине двери: полость профиля в проёме перекрывается с небольшим
// напуском, чтобы не было щели по краям.
export const CAP_MARGIN_MM = 50

export type KitQuantities = {
  thickness: number
  sections: number
  glassM2: number
  doorWidths: number[]           // ширины проёмов — по ним считается погонная заглушка
  profilePieces: number[]        // куски профиля, мм (сводно — для раскроя и совместимости)
  tubePieces: number[]
  barPieces: Record<string, number[]>   // куски по КАЖДОЙ bar-роли
  // Те же роли, если низ профиля режется только под неподвижными стёклами (дверной проём
  // вырезан). Есть только у моделей с распашной дверью над нижним профилем.
  fixedFloor?: Record<string, number[]>
  roleQty: Record<RoleId, number>
  hingeDoors?: { w: number; h: number }[]   // двери на петлях, мм — для числа петель по паспорту выбранной петли
  swingDoors: number
  slideDoors: number
}

const round2 = (n: number) => Math.round(n * 100) / 100
const mm = (m: number) => Math.round(m * 1000)

function doorCounts(model?: MModel): { swing: number; slide: number } {
  if (!model) return { swing: 0, slide: 0 }
  let swing = 0, slide = 0
  for (const r of model.runs) for (const s of r.segs) {
    if (s.t === 'door') swing++
    else if (s.t === 'slide') slide++
  }
  return { swing, slide }
}

// Проём распашной двери на нижнем профиле: отрезок вдоль оси профиля, мм от его центра.
// Дверь в геометрии цены приоткрыта, поэтому проём восстанавливается от петлевой кромки:
// она стоит на линии профиля, закрытое полотно идёт от неё на ширину двери.
const ON_LINE_M = 0.03
const MIN_FLOOR_PIECE_MM = 30
function doorGaps(assembly: Assembly, m: Assembly['metal'][number]): [number, number][] {
  const dir: [number, number] = [Math.cos(m.rotY), -Math.sin(m.rotY)]
  const half = m.size[0] / 2
  const gaps: [number, number][] = []
  for (const g of assembly.glass) {
    if (g.role !== 'door' || !assembly.hardware.some(h => h.key.startsWith(`${g.key}-h`))) continue  // только распашные
    const L = g.size[0]
    const od: [number, number] = [Math.cos(g.rotY), -Math.sin(g.rotY)]
    const ph: [number, number] = [g.pos[0] - (L / 2) * od[0], g.pos[2] - (L / 2) * od[1]]
    const rx = ph[0] - m.pos[0], rz = ph[1] - m.pos[2]
    const along = rx * dir[0] + rz * dir[1]
    const across = Math.abs(rx * dir[1] - rz * dir[0])
    if (across > ON_LINE_M || Math.abs(along) > half + ON_LINE_M) continue
    const sign = od[0] * dir[0] + od[1] * dir[1] >= 0 ? 1 : -1
    const a = Math.max(-half, Math.min(along, along + sign * L)), b = Math.min(half, Math.max(along, along + sign * L))
    if (b > a) gaps.push([a, b])
  }
  return gaps
}
function cutGaps(lenM: number, gaps: [number, number][]): number[] {
  let segs: [number, number][] = [[-lenM / 2, lenM / 2]]
  for (const [a, b] of gaps) segs = segs.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, a], [b, y]] as [number, number][]))
  return segs.map(([x, y]) => mm(y - x)).filter(l => l >= MIN_FLOOR_PIECE_MM)
}

export function computeKitQuantities(assembly: Assembly, thickness: number, model?: MModel, capMargin = CAP_MARGIN_MM): KitQuantities {
  const glassM2 = round2(assembly.glass.reduce((s, g) => s + g.size[0] * g.size[1], 0))

  // Кусок металла → своя bar-роль. Стойка меряется по высоте, остальное по длине.
  // Параллельно — те же куски с вырезанным проёмом двери у нижнего профиля (fixedFloor).
  const barPieces: Record<string, number[]> = {}
  const altPieces: Record<string, number[]> = {}
  const touched = new Set<string>()
  for (const m of assembly.metal) {
    const spec = (m as { spec?: string }).spec
    const fallback: RoleId = m.kind === 'rail' ? 'tube' : 'profile'
    const role = specRole(spec, fallback)
    const len = mm(m.kind === 'post' ? m.size[1] : m.size[0])
    if (len <= 0) continue
    ;(barPieces[role] ??= []).push(len)
    const isFloor = m.kind === 'profile' && m.pos[1] < 0.05
    const gaps = isFloor ? doorGaps(assembly, m) : []
    if (gaps.length) touched.add(role)
    ;(altPieces[role] ??= []).push(...(gaps.length ? cutGaps(m.size[0], gaps) : [len]))
  }
  const fixedFloor = touched.size ? Object.fromEntries([...touched].map(r => [r, altPieces[r]])) : undefined
  const profilePieces = ROLES.filter(r => r.startsWith('profile')).flatMap(r => barPieces[r] ?? [])
  const tubePieces = ROLES.filter(r => r.startsWith('tube')).flatMap(r => barPieces[r] ?? [])

  const roleQty = Object.fromEntries(ROLES.map(r => [r, 0])) as Record<RoleId, number>
  for (const h of assembly.hardware) {
    // Вторая половина сквозной детали (двусторонняя ручка) — только вид: одна
    // позиция прайса, две нарисованные половины.
    if ((h as { mirrorOf?: string }).mirrorOf) continue
    const spec = (h as { spec?: string }).spec
    const fallback = PLACEMENT_ROLE[h.model]
    if (!spec && !fallback) continue
    roleQty[specRole(spec, fallback)] += 1
  }
  // Погонные позиции меряются длиной, а не штуками.
  // Заглушка — НЕ по всей длине профиля: под стационаром полость закрыта самим стеклом,
  // заглушка нужна только в проёме двери (ширина двери с запасом), снизу и, если есть
  // верхний профиль, сверху. У стационарной модели без двери заглушка не нужна вовсе.
  const doors = assembly.glass.filter(g => g.role === 'door')
  const { swing, slide } = doorCounts(model)
  const swingDoors = swing || (roleQty.hinge > 0 ? 1 : 0)
  const slideDoors = slide || (roleQty.roller > 0 ? 1 : 0)
  const doorWidths = doors.map(d => mm(d.size[0]))
  const hasTopProfile = (barPieces['profile-top']?.length ?? 0) > 0
  if (doorWidths.length && profilePieces.length) {
    barPieces.cap = doorWidths.flatMap(w => hasTopProfile ? [w + capMargin, w + capMargin] : [w + capMargin])
  }
  // Раздвижная модель: крепление к стене и к стеклу ВХОДЯТ в раздвижной комплект
  // (ролики/трек), отдельно не требуются — обнуляем, чтобы не висели дырой.
  const isSliding = slideDoors > 0 && swingDoors === 0
  if (isSliding) { roleQty['mount-wall'] = 0; roleQty['mount-glass'] = 0 }

  // Уплотнители по створке: вертикальные (магнитный/петлевой) по высоте — доступны и на
  // распашной, и на раздвижной; НИЖНИЙ — только на РАСПАШНЫЕ двери, на раздвижные не
  // ставится (решение владельца). Что войдёт в изделие — решает Вера составом ролей.
  if (doors.length) {
    const vertical = doors.map(d => mm(d.size[1]))
    barPieces['seal-magnet'] = vertical
    barPieces['seal-hinge'] = [...vertical]
    if (!isSliding) barPieces['seal-bottom'] = doors.map(d => mm(d.size[0]))
  }
  // Торцевая заглушка НЕ автоматическая: ставится только в стационаре, и то не всегда
  // (решение владельца). Геометрия её не требует — Вера добавляет роль и задаёт количество
  // вручную там, где нужно («задать своё N»). Остаётся 0, если её не задали.
  for (const r of ROLES) if (ROLE_META[r].kind === 'bar') roleQty[r] = (barPieces[r] ?? []).length

  // Двери, на которых геометрия поставила петли: по ним цена пересчитает петли по паспорту
  // позиции комплекта — геометрия для цены строится без выбора клиента.
  const hingeDoors = doors
    .filter(d => assembly.hardware.some(h => h.key.startsWith(`${d.key}-h`) && /^-h\d+$/.test(h.key.slice(d.key.length))))
    .map(d => ({ w: mm(d.size[0]), h: mm(d.size[1]) }))
  return { thickness, sections: assembly.glass.length, glassM2, doorWidths, profilePieces, tubePieces, barPieces, ...(fixedFloor ? { fixedFloor } : {}), roleQty, ...(hingeDoors.length ? { hingeDoors } : {}), swingDoors, slideDoors }
}

// ── Раскрой хлыстов ───────────────────────────────────────────────
// Куски режутся из хлыстов: из трёхметрового можно выкроить стойку и кусок вниз.
// Ищем набор хлыстов минимальной СТОИМОСТИ (не минимального метража — хлысты разной цены).
export type Stock = { len: number; price: number }
export type BarPlan = { len: number; price: number; pieces: number[]; rest: number }
export type BarResult = { cost: number; plan: BarPlan[]; bars: Record<number, number>; oversize: number[] }

// Погонные материалы (заглушка, уплотнитель) можно набрать из нескольких хлыстов —
// стык не виден и не мешает. Жёсткие профиль и труба стыковать нельзя: если кусок
// длиннее любого хлыста, это ошибка комплектации, а не повод молча посчитать один.
const SPLICEABLE: RoleId[] = ['cap', 'seal-magnet', 'seal-bottom', 'seal-hinge']
export const canSplice = (role: RoleId) => SPLICEABLE.includes(role)

// Кусок длиннее самого длинного хлыста → набираем несколькими: пока остаток не
// перекрыт, берём самый выгодный по цене за миллиметр, последним — самый дешёвый
// из тех, что закрывают остаток.
function spliceCover(piece: number, stocks: Stock[], kerf: number): Stock[] {
  const out: Stock[] = []
  let rest = piece
  let guard = 0
  while (rest > 0 && guard++ < 100) {
    const fits = stocks.filter(s => s.len >= rest)
    const s = fits.length
      ? fits.reduce((a, b) => (b.price < a.price ? b : a))
      : stocks.reduce((a, b) => (b.price / b.len < a.price / a.len ? b : a))
    out.push(s)
    rest -= s.len - (rest > s.len ? kerf : 0)
  }
  return out
}

function packWith(pieces: number[], stocks: Stock[], kerf: number, pick: (need: number) => Stock | undefined): BarPlan[] | null {
  const plan: BarPlan[] = []
  for (const p of [...pieces].sort((a, b) => b - a)) {
    // 1) кладём в уже открытый хлыст (First-Fit Decreasing) — так остаток идёт в дело
    const open = plan.find(b => b.rest >= p + (b.pieces.length ? kerf : 0))
    if (open) {
      open.rest -= p + (open.pieces.length ? kerf : 0)
      open.pieces.push(p)
      continue
    }
    const s = pick(p)
    if (!s) return null                                   // кусок длиннее любого хлыста
    plan.push({ len: s.len, price: s.price, pieces: [p], rest: s.len - p })
  }
  return plan
}

// Точный раскрой для небольшого числа кусков: перебор с отсечением по цене. Эвристики выше
// берут хлыст под кусок по одному правилу и не смешивают длины с умом: М7 заказа 0245
// (куски 2200, 2200, 1469, 916) они кроили 3 × 3 м, а дешевле 2 × 2,2 м + 1 × 3 м.
// Ищем только план строго дешевле эвристик; потолок узлов держит время в миллисекундах.
const EXACT_MAX_PIECES = 12
const EXACT_MAX_NODES = 200_000
function exactPack(pieces: number[], stocks: Stock[], kerf: number, upper: number): BarPlan[] | null {
  const sorted = [...pieces].sort((a, b) => b - a)
  const minRate = Math.min(...stocks.map(s => s.price / s.len))
  const tail = sorted.map((_, i) => sorted.slice(i).reduce((a, p) => a + p, 0))
  const bars: BarPlan[] = []
  let cur = 0
  let bestCost = upper
  let best: BarPlan[] | null = null
  let nodes = 0
  const walk = (i: number) => {
    if (++nodes > EXACT_MAX_NODES) return
    if (i === sorted.length) {
      if (cur < bestCost - 1e-9) { bestCost = cur; best = bars.map(b => ({ ...b, pieces: [...b.pieces] })) }
      return
    }
    const free = bars.reduce((a, b) => a + b.rest, 0)
    if (cur + Math.max(0, tail[i] - free) * minRate >= bestCost - 1e-9) return
    const p = sorted[i]
    const seen = new Set<string>()
    for (const b of bars) {
      const need = p + (b.pieces.length ? kerf : 0)
      const sig = `${b.len}:${b.rest}`
      if (b.rest < need || seen.has(sig)) continue     // одинаковые открытые хлысты взаимозаменяемы
      seen.add(sig)
      b.rest -= need; b.pieces.push(p)
      walk(i + 1)
      b.pieces.pop(); b.rest += need
    }
    for (const st of stocks) {
      if (st.len < p) continue
      bars.push({ len: st.len, price: st.price, pieces: [p], rest: st.len - p })
      cur += st.price
      walk(i + 1)
      cur -= st.price
      bars.pop()
    }
  }
  walk(0)
  return best
}

export function planBars(pieces: number[], stocks: Stock[], kerf = 0, splice = false): BarResult {
  const empty: BarResult = { cost: 0, plan: [], bars: {}, oversize: [] }
  const usable = stocks.filter(s => s.len > 0 && s.price > 0).sort((a, b) => a.len - b.len)
  if (pieces.length === 0 || usable.length === 0) return empty

  const longest = usable[usable.length - 1].len
  const oversize = pieces.filter(p => p > longest)
  if (oversize.length > 0 && splice) {
    // Длинные куски набираем стыковкой, короткие — обычным раскроем.
    const spliced = oversize.flatMap(p => spliceCover(p, usable, kerf))
    const rest = planBars(pieces.filter(p => p <= longest), usable, kerf)
    const plan = [...spliced.map(s => ({ len: s.len, price: s.price, pieces: [s.len], rest: 0 })), ...rest.plan]
    const bars: Record<number, number> = {}
    for (const b of plan) bars[b.len] = (bars[b.len] ?? 0) + 1
    return { cost: cost(plan), plan, bars, oversize: [] }
  }

  const candidates: BarPlan[][] = []
  // (а) только один тип хлыста — по каждому типу отдельно
  for (const s of usable) {
    const p = packWith(pieces, usable, kerf, need => (s.len >= need ? s : undefined))
    if (p) candidates.push(p)
  }
  // (б) под каждый кусок — самый дешёвый хлыст, куда он влезает
  const cheapestFit = packWith(pieces, usable, kerf, need => [...usable].filter(s => s.len >= need).sort((a, b) => a.price - b.price)[0])
  if (cheapestFit) candidates.push(cheapestFit)
  // (в) под каждый кусок — самый выгодный по цене за миллиметр
  const bestRate = packWith(pieces, usable, kerf, need => [...usable].filter(s => s.len >= need).sort((a, b) => a.price / a.len - b.price / b.len)[0])
  if (bestRate) candidates.push(bestRate)
  // (г) кусок длиннее любого хлыста — считаем по самому длинному, чтобы не потерять деньги
  if (candidates.length === 0) {
    const longest = usable[usable.length - 1]
    const plan = pieces.map(p => ({ len: longest.len, price: longest.price, pieces: [p], rest: 0 }))
    candidates.push(plan)
  }

  let best = candidates.reduce((a, b) => (cost(b) < cost(a) ? b : a))
  if (oversize.length === 0 && pieces.length <= EXACT_MAX_PIECES && usable.length > 1) {
    best = exactPack(pieces, usable, kerf, cost(best)) ?? best
  }
  const bars: Record<number, number> = {}
  for (const b of best) bars[b.len] = (bars[b.len] ?? 0) + 1
  return { cost: cost(best), plan: best, bars, oversize }
}
const cost = (plan: BarPlan[]) => plan.reduce((s, b) => s + b.price, 0)

// ── Расчёт по комплекту модели ────────────────────────────────────
export type KitLine = {
  role: RoleId
  itemId: string
  label: string
  qty: number
  unit: 'шт' | 'хлыст'
  unitPrice: number
  total: number
  plan?: BarPlan[]
  chosen?: boolean          // выбранный клиентом вариант в слоте 'one'
  ref?: CatalogRef          // артикул, поставщик и дата цены — для менеджера
  chromeFallback?: boolean  // у позиции нет цены выбранного цвета, взята цена хрома
}
export type KitPriceResult = {
  glassCost: number
  lines: KitLine[]
  hardwareCost: number
  materialsCost: number
  itemPrice: number
  sections: number
  installBase: number       // монтаж по секциям без надбавок
  installExtra: number      // надбавки монтажа
  installCost: number       // база + надбавки
  deliveryCost: number
  deliveryZone: string      // какая зона применена
  liftCost: number
  total: number
  marginPct: number
  taxPct: number
  marginSource: 'модель' | 'тариф'
  belowMin: boolean            // маржа ниже минимально допустимой — продавать нельзя
  missing: { role: RoleId; label: string; reason: 'нет позиции' | 'нет цены' | 'кусок длиннее хлыста' }[]
  complete: boolean
}

// Зона доставки: базовая цена + добавка за километр за МКАД. Выбор зоны у менеджера;
// клиенту по умолчанию Москва. Первая зона, чей maxKm ≥ введённого километража, и берётся.
export type DeliveryZone = { id: string; label: string; base: number; perKm?: number; maxKm?: number }
// Надбавка за монтаж: за секцию (сложная стена — плитка/камень) или разовая за заказ
// (подъём по лестнице, нестандарт). Не зашиты — владелец правит в админке.
export type InstallSurcharge = { id: string; label: string; kind: 'per-section' | 'per-order'; amount: number }

export type KitRates = {
  glassPerM2: Record<string, number>
  installPerSection: number
  deliveryMoscow: number
  liftPerFloor: number
  kerf?: number             // ширина пропила, мм
  capMargin?: number        // запас заглушки по ширине двери, мм
  deliveryZones?: DeliveryZone[]      // зоны доставки; пусто → только Москва (deliveryMoscow)
  installSurcharges?: InstallSurcharge[]  // надбавки монтажа
}
export type KitOptions = {
  glassType?: string
  finishId?: string
  withDelivery?: boolean
  floors?: number
  choice?: Partial<Record<RoleId, string>>   // выбранная клиентом позиция в слоте
  qtyChoice?: Partial<Record<RoleId, number>> // выбранное клиентом количество (петли 2/3)
  zoneId?: string          // зона доставки; нет → Москва
  km?: number              // километраж за МКАД — уточняет цену внутри зоны
  installFactors?: string[] // id выбранных надбавок монтажа (сложная стена, лестница, нестандарт)
  // Готовая себестоимость стекла. Кабинет менеджера считает её раскроем B2B-калькулятора
  // (толщина, тип, отход) и передаёт сюда числом — раскрой остаётся в одном месте,
  // второй реализации в конфигураторе не заводим. Не передано → плоская ставка за м²,
  // как на сайте, где габаритов стёкол вводить некому.
  glassCostOverride?: number
  hingesPerDoor?: number   // петель на дверь не меньше этого (выбор клиента по подсказке); паспорт главнее
}

const priceOf = (it: LibraryItem, finishId: string) => it.prices?.[finishId] ?? it.prices?.chrome ?? 0

// Метки строки для менеджера; в цену не входят и complete не меняют. «Цена хрома» —
// не пропуск, а подмена: сумма есть, но чёрный бывает дороже (перепись закупки 01.10).
const lineMeta = (ref: CatalogRef | undefined, chromeFallback: boolean): Pick<KitLine, 'ref' | 'chromeFallback'> =>
  ({ ...(ref ? { ref } : {}), ...(chromeFallback ? { chromeFallback: true } : {}) })

// Петли «по роли» — по паспорту нагрузки выбранной позиции (решение 2, 02.10): та же функция,
// что ставит петли в 3D. Явный выбор количества (режим client, qtyChoice) — главнее.
function hingeQty(it: LibraryItem, rule: QtyRule, q: KitQuantities, opts: KitOptions): number {
  const kgPer2 = rule.mode === 'role' ? partForItem(`${it.name} ${it.ref?.base ?? ''}`, 'hinge')?.load?.kgPer2 : undefined
  if (!kgPer2 || !q.hingeDoors?.length) return resolveQty(rule, 'hinge', q, opts)
  // Клиент добавил петлю по подсказке (третья при подходе к пределу паспорта): меньше паспорта не ставим.
  const want = Math.max(0, Math.floor(opts.hingesPerDoor ?? 0))
  return q.hingeDoors.reduce((s, d) => s + Math.max(hingeCount(d.w / 1000, d.h / 1000, q.thickness, kgPer2), want), 0)
}

// Паспорт выбранной в комплекте петли: кг на две петли. Нет паспорта — null.
export function chosenHingeKgPer2(lib: Library, kit: ModelKit, opts: KitOptions = {}): number | null {
  const slot = kit.slots.find(s => s.role === 'hinge')
  if (!slot) return null
  const byId = new Map(lib.items.map(i => [i.id, i]))
  const entries = slot.entries.filter(e => byId.has(e.itemId))
  const e = entries.find(x => x.itemId === opts.choice?.hinge) ?? entries.find(x => x.primary) ?? entries[0]
  if (!e || e.qty.mode !== 'role') return null
  const it = byId.get(e.itemId)!
  return partForItem(`${it.name} ${it.ref?.base ?? ''}`, 'hinge')?.load?.kgPer2 ?? null
}

export function resolveQty(rule: QtyRule, role: RoleId, q: KitQuantities, opts: KitOptions): number {
  switch (rule.mode) {
    case 'fixed': return Math.max(0, rule.n)
    case 'per': return Math.max(0, Math.round(rule.k * (q.roleQty[rule.of] ?? 0)))
    case 'client': {
      const want = opts.qtyChoice?.[role]
      return want != null && rule.options.includes(want) ? want : rule.def
    }
    default: return q.roleQty[role] ?? 0
  }
}

// Резолв хлыстовых позиций комплекта: какая позиция играет каждую bar-роль, её хлысты
// (цена в выбранном цвете) и куски раскроя. Один источник для computeKitPrice и для
// общего раскроя на заказ (П7) — чтобы обе стороны кроили одинаково.
export type BarConsumption = { role: RoleId; itemId: string; name: string; stocks: Stock[]; splice: boolean; pieces: number[] }
// Куски bar-роли с учётом ПРАВИЛА КОЛИЧЕСТВА, заданного Верой у записи. По умолчанию
// (mode role) — точные куски геометрии (лучший раскрой). Фикс/выбор клиента: N кусков
// характерной длины (высота створки) — чтобы Вера могла задать «магнитный = 1» на угловой,
// где геометрия по-створочно дала бы 2. Owner: состав и количество определяет менеджер.
export function barPiecesFor(role: RoleId, kit: ModelKit, q: KitQuantities, rule: QtyRule, opts: KitOptions = {}): number[] {
  const geom = piecesForRole(q, kit, role)
  if (rule.mode === 'role') return geom
  const rep = geom.length ? Math.max(...geom) : 0
  if (rep <= 0) return geom            // нечем задать длину — оставляем как есть
  let n = geom.length
  if (rule.mode === 'fixed') n = Math.max(0, rule.n)
  else if (rule.mode === 'per') n = Math.max(0, Math.round(rule.k * (q.roleQty[rule.of] ?? 0)))
  else if (rule.mode === 'client') { const w = opts.qtyChoice?.[role]; n = w != null && rule.options.includes(w) ? w : rule.def }
  return Array.from({ length: n }, () => rep)
}

export function barConsumption(
  q: KitQuantities, lib: Library, kit: ModelKit, finishId: string, opts: KitOptions = {},
): BarConsumption[] {
  const byId = new Map(lib.items.map(i => [i.id, i]))
  const out: BarConsumption[] = []
  for (const slot of kit.slots) {
    if (ROLE_META[slot.role].kind !== 'bar') continue
    const entries = slot.entries.filter(e => byId.has(e.itemId))
    if (entries.length === 0) continue
    const active = slot.select === 'one'
      ? [entries.find(e => e.itemId === opts.choice?.[slot.role]) ?? entries.find(e => e.primary) ?? entries[0]]
      : entries
    for (const e of active) {
      const it = byId.get(e.itemId)!
      const pieces = barPiecesFor(slot.role, kit, q, e.qty, opts)
      if (pieces.length === 0) continue
      const stocks: Stock[] = (it.stocks ?? [])
        .map(st => ({ len: st.len, price: st.prices?.[finishId] ?? st.prices?.chrome ?? 0 }))
        .filter(st => st.len > 0 && st.price > 0)
      if (stocks.length === 0) continue
      out.push({ role: slot.role, itemId: it.id, name: it.name, stocks, splice: canSplice(slot.role), pieces })
    }
  }
  return out
}

export function computeKitPrice(
  q: KitQuantities,
  lib: Library,
  kit: ModelKit,
  rates: KitRates,
  finance: { marginPct: number; taxPct: number; minMarginPct?: number },
  opts: KitOptions = {},
): KitPriceResult {
  const glassType = opts.glassType ?? 'clear'
  const finishId = opts.finishId ?? 'chrome'
  const byId = new Map(lib.items.map(i => [i.id, i]))

  const glassRate = rates.glassPerM2[glassType] ?? rates.glassPerM2.clear ?? 0
  const glassCost = opts.glassCostOverride != null && opts.glassCostOverride >= 0
    ? Math.round(opts.glassCostOverride)
    : Math.round(q.glassM2 * glassRate)

  const lines: KitLine[] = []
  const missing: KitPriceResult['missing'] = []

  for (const slot of kit.slots) {
    const meta = ROLE_META[slot.role]
    const need = meta.kind === 'bar' ? piecesForRole(q, kit, slot.role).length : (q.roleQty[slot.role] ?? 0)
    const entries = slot.entries.filter(e => byId.has(e.itemId))
    // Слот не нужен этой модели (геометрия не даёт количества) — молча пропускаем.
    if (need <= 0 && !slot.entries.some(e => e.qty.mode === 'fixed')) continue
    if (entries.length === 0) { missing.push({ role: slot.role, label: meta.label, reason: 'нет позиции' }); continue }

    // 'one' — считается ровно одна запись: выбор клиента → ★ по умолчанию → первая по порядку.
    const active = slot.select === 'one'
      ? [entries.find(e => e.itemId === opts.choice?.[slot.role]) ?? entries.find(e => e.primary) ?? entries[0]]
      : entries

    let paid = false
    for (const e of active) {
      const it = byId.get(e.itemId)!
      // У хлыстовой роли «количество» — это куски раскроя. Считать их через roleQty нельзя:
      // общий слот «Профиль» собирает куски сторон (profile-wall/floor), а под своим
      // ключом у него пусто — позиция молча выпадала из спецификации как «нет цены».
      const pieces = meta.kind === 'bar' ? barPiecesFor(slot.role, kit, q, e.qty, opts) : []
      const qty = meta.kind === 'bar' ? pieces.length : slot.role === 'hinge' ? hingeQty(it, e.qty, q, opts) : resolveQty(e.qty, slot.role, q, opts)
      if (qty <= 0) continue
      if (meta.kind === 'bar') {
        const stocks: Stock[] = (it.stocks ?? [])
          .map(s => ({ len: s.len, price: s.prices?.[finishId] ?? s.prices?.chrome ?? 0 }))
          .filter(s => s.len > 0 && s.price > 0)
        if (stocks.length === 0 || pieces.length === 0) continue
        const r = planBars(pieces, stocks, rates.kerf ?? 0, canSplice(slot.role))
        if (r.cost <= 0) continue
        paid = true
        if (r.oversize.length) missing.push({ role: slot.role, label: meta.label, reason: 'кусок длиннее хлыста' })
        const used = (it.stocks ?? []).filter(st => r.plan.some(b => b.len === st.len))
        lines.push({
          role: slot.role, itemId: it.id, label: it.name, qty: r.plan.length, unit: 'хлыст',
          unitPrice: Math.round(r.cost / Math.max(1, r.plan.length)), total: r.cost, plan: r.plan,
          chosen: slot.select === 'one',
          ...lineMeta(used.find(st => st.ref)?.ref ?? it.ref, used.some(st => !(Number(st.prices?.[finishId]) > 0))),
        })
      } else {
        const unitPrice = priceOf(it, finishId)
        if (unitPrice <= 0) continue
        paid = true
        lines.push({
          role: slot.role, itemId: it.id, label: it.name, qty, unit: 'шт',
          unitPrice, total: Math.round(qty * unitPrice), chosen: slot.select === 'one',
          ...lineMeta(it.ref, !(Number(it.prices?.[finishId]) > 0)),
        })
      }
    }
    if (!paid) missing.push({ role: slot.role, label: meta.label, reason: 'нет цены' })
  }

  // Роль нужна модели, а слота под неё в комплекте вообще нет — это дыра, а не «удалил намеренно»:
  // молчать нельзя, иначе изделие уедет клиенту дешевле себестоимости.
  const hasCommonProfile = kit.slots.some(s => s.role === 'profile')
  for (const role of ROLES) {
    if ((q.roleQty[role] ?? 0) <= 0) continue
    if (kit.slots.some(s => s.role === role)) continue
    if (kit.excluded?.includes(role)) continue                      // владелец сказал: в этой модели не используется
    if (hasCommonProfile && PROFILE_SIDES.includes(role)) continue   // сторона идёт общим профилем
    missing.push({ role, label: ROLE_META[role].label, reason: 'нет позиции' })
  }

  const hardwareCost = lines.reduce((s, l) => s + l.total, 0)
  const materialsCost = glassCost + hardwareCost
  // Маржа модели важнее маржи тарифа; налог всегда общий (это не предмет торга).
  const marginPct = Number.isFinite(kit.margin) && (kit.margin as number) > 0 ? (kit.margin as number) : finance.marginPct
  const fm = calcFinancialModel({ directCost: materialsCost, marginPercent: marginPct, taxPercent: finance.taxPct })
  const itemPrice = fm?.finalPrice ?? 0
  const installBase = rates.installPerSection * q.sections
  const surcharges = rates.installSurcharges ?? []
  const chosen = new Set(opts.installFactors ?? [])
  const installExtra = surcharges
    .filter(s => chosen.has(s.id))
    .reduce((sum, s) => sum + (s.kind === 'per-section' ? s.amount * q.sections : s.amount), 0)
  const installCost = installBase + installExtra

  // Доставка: зона по id (внутри — база + добавка за км за МКАД), иначе Москва.
  const zones = rates.deliveryZones ?? []
  const zone = zones.find(z => z.id === opts.zoneId)
  let deliveryCost = 0
  let deliveryZone = 'Москва'
  if (opts.withDelivery !== false) {
    if (zone) {
      const km = Math.max(0, opts.km ?? 0)
      deliveryCost = Math.round(zone.base + (zone.perKm ? zone.perKm * km : 0))
      deliveryZone = zone.label
    } else {
      deliveryCost = rates.deliveryMoscow
    }
  }
  const liftCost = (opts.floors ?? 0) * rates.liftPerFloor

  return {
    glassCost, lines, hardwareCost, materialsCost, itemPrice,
    sections: q.sections, installBase, installExtra, installCost, deliveryCost, deliveryZone, liftCost,
    total: itemPrice + installCost + deliveryCost + liftCost,
    marginPct, taxPct: finance.taxPct,
    marginSource: marginPct === finance.marginPct ? 'тариф' : 'модель',
    belowMin: marginPct < (finance.minMarginPct ?? 0),
    // Цена изделия 0 при живой себестоимости — формула невозможна (маржа + налог ≥ 100%):
    // без этого клиент увидел бы ценой один монтаж с доставкой.
    missing, complete: missing.length === 0 && itemPrice > 0,
  }
}

// ── Что показать клиенту как ВЫБОР (без себестоимости) ────────────
export const inferShapeOf = (it: LibraryItem) => it.shape || autoShapeForRole(it.name, it.role)

export type KitChoiceOption = { itemId: string; name: string; shape: string; primary: boolean }
export type KitChoices = {
  variants: { role: RoleId; label: string; options: KitChoiceOption[] }[]
  // Форма КАЖДОЙ роли, что реально стоит в комплекте, даже когда выбора у клиента нет:
  // без этого 3D не знало, что в модели кноб, и рисовало скобу по умолчанию.
  forms: { role: RoleId; itemId: string; name: string; shape: string }[]
  quantities: { role: RoleId; label: string; options: number[]; def: number }[]
}
export function kitChoices(lib: Library, kit: ModelKit, q: KitQuantities): KitChoices {
  const byId = new Map(lib.items.map(i => [i.id, i]))
  const variants: KitChoices['variants'] = []
  const quantities: KitChoices['quantities'] = []
  const forms: KitChoices['forms'] = []
  for (const slot of kit.slots) {
    if ((q.roleQty[slot.role] ?? 0) <= 0) continue
    const opts = slot.entries
      .map(e => { const it = byId.get(e.itemId); return it ? { itemId: it.id, name: it.name, shape: inferShapeOf(it), primary: !!e.primary } : null })
      .filter((o): o is KitChoiceOption => o !== null)
    // Что стоит по умолчанию: помеченная владельцем ★, иначе первая позиция слота.
    const eff = opts.find(o => o.primary) ?? opts[0]
    if (eff) forms.push({ role: slot.role, itemId: eff.itemId, name: eff.name, shape: eff.shape })
    if (slot.select === 'one' && opts.length > 1) {
      // ★ по умолчанию идёт первой в списке у клиента, дальше — заданный владельцем порядок
      const ordered = [...opts].sort((a, b) => Number(b.primary) - Number(a.primary))
      variants.push({ role: slot.role, label: slot.title || ROLE_META[slot.role].label, options: ordered })
    }
    const client = slot.entries.find(e => e.qty.mode === 'client')
    if (client && client.qty.mode === 'client') {
      quantities.push({ role: slot.role, label: slot.title || ROLE_META[slot.role].label, options: client.qty.options, def: client.qty.def })
    }
  }
  return { variants, quantities, forms }
}

export type KitStore = { library: Library; kits: Record<string, ModelKit>; rates: KitRates }
export const kitKey = (tier: Tier, code: string) => `${tier}:${code}`

// ── Стартовое заполнение ──────────────────────────────────────────
// Роли, которые модель реально требует: строим её в средних размерах и смотрим,
// что даёт геометрия. Это же определяет набор слотов в новом комплекте.
export function requiredRoles(model: MModel): RoleId[] {
  const c = model.constraints
  const mid = ([a, b]: [number, number]) => Math.round((a + b) / 200) * 100
  const dims = {
    width: mid(c.width), height: Math.min(2000, c.height[1]),
    width2: c.needsWidth2 && c.width2 ? mid(c.width2) : undefined,
    doorWidth: c.doorWidth ? mid(c.doorWidth) : undefined,
  }
  const q = computeKitQuantities(buildFromModel(model, dims, model.thickness[0] ?? 8), model.thickness[0] ?? 8, model)
  return ROLES.filter(r => (q.roleQty[r] ?? 0) > 0)
}

// Комплект по умолчанию: слот на каждую требуемую роль, внутри — позиции библиотеки
// с этой ролью (первая ★). Роль без позиций даёт пустой слот — владелец увидит дыру.
export function defaultKitFor(model: MModel, lib: Library): ModelKit {
  const roles = requiredRoles(model).map(r => (PROFILE_SIDES.includes(r) ? 'profile' : r))
  return {
    slots: [...new Set(roles)].map(role => ({
      role,
      select: 'one' as const,
      entries: lib.items.filter(i => i.role === role).map((i, idx) => ({
        itemId: i.id, qty: DEFAULT_QTY, ...(idx === 0 ? { primary: true } : {}),
      })),
    })),
  }
}

// Перенос старой схемы (общие подгруппы на тариф) в библиотеку позиций.
// Роль берём от подгруппы, уточняем по названию: старый общий «крепёж» распадается
// на крепление к стене / к стеклу / угловое, «уплотнители» — на магнитный/нижний/петлевой.
const LEGACY_GROUP_ROLE: Record<string, RoleId> = {
  hinges: 'hinge', handles: 'handle', rollers: 'roller', profiles: 'profile',
  tubes: 'tube', mounts: 'mount-wall', caps: 'cap', seals: 'seal-hinge',
}
export function libraryFromUnitPrices(up: UnitPricesLike): Library {
  const items: LibraryItem[] = []
  for (const g of up.groups ?? []) {
    const fallback = LEGACY_GROUP_ROLE[g.id] ?? (g.kind === 'bar' ? 'profile' : 'cap')
    for (const it of g.items ?? []) {
      const guessed = inferRole(it.name)
      // подсказка по названию побеждает только внутри того же вида (piece/bar)
      const role = guessed && ROLE_META[guessed].kind === ROLE_META[fallback].kind ? guessed : fallback
      const piece = it as { key: string; name: string; prices?: PriceByColor; ref?: CatalogRef; shape?: string }
      const bar = it as { key: string; name: string; stocks?: BarStock[] }
      // Позиция была штучной, а роль оказалась погонной (уплотнители, заглушка профиля):
      // цена превращается в хлыст, длина — из полного названия поставщика.
      const toBar = ROLE_META[role].kind === 'bar' && g.kind === 'piece'
      const len = toBar ? (parseLengthMm(piece.ref?.label ?? '') || parseLengthMm(it.name)) : 0
      items.push({
        id: piece.key, name: it.name, role,
        ...(g.kind === 'bar' ? { stocks: bar.stocks ?? [] }
          : toBar ? { stocks: [{ len, prices: piece.prices ?? {} }] }
          : { prices: piece.prices ?? {} }),
        ...(piece.ref ? { ref: piece.ref } : {}),
        ...(piece.shape ? { shape: piece.shape } : {}),
      })
    }
  }
  return { items }
}
type UnitPricesLike = {
  groups?: { id: string; kind: 'piece' | 'bar'; items?: { key: string; name: string }[] }[]
}
