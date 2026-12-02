// Д5 (docs/intake/INTAKE_ROUTE.md): состав по умолчанию берётся из корпуса просчётов,
// а не из числа в коде. Подставляется СОСТАВ, не цена — цену по-прежнему считает код.
//
// Замер корпуса за 180 дней (02.12.2026) показал ровно одно правило, которое проходит
// порог: закалка. Для каждой пары «материал × толщина» на 6/8/10 мм она стоит в 91–100 %
// позиций, а на 4 мм — в 0 %. Остальное (фацет, отверстия, вырезы, фигурные изделия,
// макет, крупногабарит) — свойство конкретного чертежа: ни одна услуга не добирает даже
// до 60 %. Поэтому движок считает доли по всему составу, но подставляет только то, что
// порог прошло, и всегда называет знаменатель: подстановка без «в N из M» — это догадка,
// выданная за правило.

export const CORPUS_MIN_SAMPLE = 30   // меньше — одна позиция делает «100 % правило»
export const CORPUS_ON_PCT     = 90   // стоит почти всегда → ставим
export const CORPUS_OFF_PCT    = 10   // почти никогда → снимаем

export type CorpusPosition = {
  materialId: number | null
  thickness: number | null
  hasTempering?: boolean | null
  /** Только настоящие строки справочника: у вырезов, отверстий и надбавок id отрицательный. */
  serviceIds?: number[]
}

export type CorpusDefault = {
  materialId: number
  thickness: number
  /** Сколько похожих позиций легло в основу — знаменатель, который показывается человеку. */
  n: number
  tempering: { verdict: 'on' | 'off' | 'unknown'; used: number; sharePct: number }
  /** Услуги, прошедшие порог. На корпусе 02.12.2026 пусто — и это честный ответ. */
  services: { id: number; used: number; sharePct: number }[]
}

const key = (m: number, t: number) => `${m}|${t}`
const pct = (part: number, whole: number) => whole > 0 ? Math.round(part / whole * 1000) / 10 : 0

/**
 * Считает состав по умолчанию по корпусу. Ключ — пара «материал × толщина»: один и тот
 * же материал в 4 и в 8 мм живёт по разным правилам (закалка).
 */
export function buildCorpusDefaults(positions: CorpusPosition[]): CorpusDefault[] {
  const groups = new Map<string, { materialId: number; thickness: number; n: number; temper: number; svc: Map<number, number> }>()

  for (const p of positions) {
    const m = Number(p.materialId)
    const t = Number(p.thickness)
    if (!Number.isFinite(m) || !Number.isFinite(t) || m <= 0 || t <= 0) continue
    const k = key(m, t)
    let g = groups.get(k)
    if (!g) { g = { materialId: m, thickness: t, n: 0, temper: 0, svc: new Map() }; groups.set(k, g) }
    g.n += 1
    if (p.hasTempering) g.temper += 1
    // Один и тот же id в позиции дважды — всё равно одна позиция: иначе доля перевалит 100 %.
    for (const id of new Set(p.serviceIds ?? [])) {
      if (!Number.isFinite(id) || id <= 0) continue
      g.svc.set(id, (g.svc.get(id) ?? 0) + 1)
    }
  }

  const out: CorpusDefault[] = []
  for (const g of groups.values()) {
    if (g.n < CORPUS_MIN_SAMPLE) continue
    const share = pct(g.temper, g.n)
    out.push({
      materialId: g.materialId,
      thickness: g.thickness,
      n: g.n,
      tempering: {
        verdict: share >= CORPUS_ON_PCT ? 'on' : share <= CORPUS_OFF_PCT ? 'off' : 'unknown',
        used: g.temper,
        sharePct: share,
      },
      services: [...g.svc.entries()]
        .map(([id, used]) => ({ id, used, sharePct: pct(used, g.n) }))
        .filter(s => s.sharePct >= CORPUS_ON_PCT)
        .sort((a, b) => b.sharePct - a.sharePct),
    })
  }
  return out.sort((a, b) => b.n - a.n)
}

export function findCorpusDefault(
  defaults: CorpusDefault[] | null | undefined,
  materialId: number | null | undefined,
  thickness: number | null | undefined,
): CorpusDefault | null {
  if (!defaults || materialId == null || thickness == null) return null
  return defaults.find(d => d.materialId === Number(materialId) && d.thickness === Number(thickness)) ?? null
}

/**
 * Подпись для экрана: правило вместе со знаменателем. null — правила нет, и экран
 * не говорит ничего: «по умолчанию» без числа — это та же немая подстановка.
 */
export function temperingHint(d: CorpusDefault | null): string | null {
  if (!d || d.tempering.verdict === 'unknown') return null
  const what = d.tempering.verdict === 'on' ? 'стоит' : 'не стоит'
  const used = d.tempering.verdict === 'on' ? d.tempering.used : d.n - d.tempering.used
  return `закалка ${what} в ${used} из ${d.n} похожих позиций`
}
