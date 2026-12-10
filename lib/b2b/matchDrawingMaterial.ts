import type { B2BMaterial } from '../types'

export function matchDrawingMaterial(mats: B2BMaterial[], thickness: number, matStr: string, isMirror?: boolean): B2BMaterial | null {
  if (!mats.length) return null
  const th = thickness > 0 ? thickness : 8
  let pool = mats.filter(m => m.thickness === th)
  if (!pool.length) return null
  // Тип детали: зеркало vs стекло — сначала сужаем пул, чтобы не подставить стекло вместо зеркала.
  const isMir = (m: B2BMaterial) => /зеркал/i.test(m.category + ' ' + m.name)
  if (isMirror === true) { const mp = pool.filter(isMir); if (mp.length) pool = mp }
  else if (isMirror === false) { const gp = pool.filter(m => !isMir(m)); if (gp.length) pool = gp }
  const s = (matStr || '').toLowerCase()
  const has = (...kw: string[]) => kw.some(k => s.includes(k))
  const nm = (m: B2BMaterial) => (m.category + ' ' + m.name).toLowerCase()
  const byName = (...kw: string[]) => pool.find(m => kw.some(k => nm(m).includes(k))) ?? null
  const normalize = (value: string) => value.toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]/g, '')
  const exact = pool.find(m => normalize(m.name) === normalize(matStr))
  if (exact) return exact
  if (normalize(matStr).includes('crystalvision')) {
    return pool.find(m => normalize(m.name).includes('crystalvision') &&
      (isMirror === undefined || isMir(m) === isMirror)) ?? null
  }
  if (has('зеркал', 'mirror'))                     return byName('зеркал') ?? pool[0]
  if (has('бронз', 'графит'))                      return byName('бронз', 'графит', 'тонир') ?? pool[0]
  if (has('сатин', 'матов', 'matt', 'frost'))      return byName('сатин', 'матов') ?? pool[0]
  if (has('тонир', 'tint'))                        return byName('тонир', 'бронз') ?? pool[0]
  if (has('осветл', 'ультра', 'опти'))  return byName('осветл', 'crystalvision', 'опти')
  if (has('рифл', 'узор', 'декор', 'мору'))         return byName('рифл', 'декор', 'мору') ?? pool[0]
  // «прозрачное» или материал не указан → простое прозрачное (без рифления/декора/тонировки)
  const plain = (m: B2BMaterial) => !/рифл|декор|сатин|матов|бронз|тонир|мору|зеркал/i.test(nm(m))
  return pool.find(m => /прозрачн|clear|м1/i.test(nm(m)) && plain(m))
      ?? pool.find(plain)
      ?? pool[0] ?? mats[0] ?? null
}
