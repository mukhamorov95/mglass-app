// Правка отдельных ячеек в готовом .xlsx без перерисовки книги.
//
// Зачем так, а не через библиотеку чтения-записи: бланк подрядчика — ЕГО документ.
// В нём свои формулы, стили, объединения, выпадающие списки и условия поставки внизу.
// Любая библиотека, которая читает книгу в свою модель и пишет заново, часть этого
// теряет молча — подрядчик получит сломанный бланк. Поэтому распаковываем zip, меняем
// только нужные ячейки в XML листа и запаковываем обратно: всё, чего мы не коснулись,
// остаётся побайтово тем же.
//
// Чистая логика: ни Supabase, ни React.
import { unzipSync, zipSync } from 'fflate'

export type CellValue = number | string | null   // null — очистить ячейку

const esc = (s: string) => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;')

/** A → 1, B → 2, AA → 27. Нужно, чтобы вставить новую ячейку в правильное место строки. */
export function colIndex(ref: string): number {
  const letters = ref.replace(/[0-9]/g, '')
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n
}

const rowOf = (ref: string) => Number(ref.replace(/[^0-9]/g, ''))

/**
 * Дата как её хранит Excel: дней с 30.12.1899. Берём UTC-полночь, иначе в московском
 * часовом поясе дата уезжает на день назад.
 */
export function excelSerialDate(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return Math.round((Date.UTC(y, (m || 1) - 1, d || 1) - Date.UTC(1899, 11, 30)) / 86400000)
}

function cellXml(ref: string, style: string, v: CellValue): string {
  const s = style ? ` s="${style}"` : ''
  if (v === null || v === '') return `<c r="${ref}"${s}/>`
  if (typeof v === 'number') {
    return Number.isFinite(v) ? `<c r="${ref}"${s}><v>${v}</v></c>` : `<c r="${ref}"${s}/>`
  }
  // inlineStr, а не общая таблица строк: не трогаем sharedStrings.xml и не сбиваем
  // индексы остальных ячеек книги.
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`
}

function styleOf(cell: string): string {
  const m = cell.match(/\ss="(\d+)"/)
  return m ? m[1] : ''
}

/** Заменить или вставить одну ячейку в XML листа. */
function putCell(xml: string, ref: string, v: CellValue): string {
  const existing = new RegExp(`<c r="${ref}"(?:\\s[^>]*?)?(?:/>|>[\\s\\S]*?</c>)`)
  const found = xml.match(existing)
  if (found) {
    // Ячейка с формулой не наша: подменять её значением — молча сломать бланк.
    if (/<f[\s>]/.test(found[0])) return xml
    return xml.replace(existing, cellXml(ref, styleOf(found[0]), v))
  }
  if (v === null || v === '') return xml   // нечего очищать

  const r = rowOf(ref)
  const rowRe = new RegExp(`<row r="${r}"(?:\\s[^>]*?)?>([\\s\\S]*?)</row>`)
  const rowM = xml.match(rowRe)
  if (!rowM) return xml   // строки нет — в бланке они все есть, выдумывать не станем

  const want = colIndex(ref)
  const inner = rowM[1]
  const cells = [...inner.matchAll(/<c r="([A-Z]+\d+)"/g)]
  const after = cells.find(c => colIndex(c[1]) > want)
  const nextInner = after
    ? inner.slice(0, after.index!) + cellXml(ref, '', v) + inner.slice(after.index!)
    : inner + cellXml(ref, '', v)
  return xml.replace(rowRe, rowM[0].replace(inner, nextInner))
}

/**
 * Пересчёт при открытии. Кэшированные значения формул в шаблоне остались от прошлой
 * заявки; мы их не считаем сами (это их формулы, их прайс), а просим Excel пересчитать
 * всё при открытии. Без этого подрядчик увидит старые суммы.
 */
function forceRecalc(xml: string): string {
  if (/<calcPr[^>]*\/>/.test(xml)) {
    return xml.replace(/<calcPr([^>]*)\/>/, (_m, attrs: string) =>
      `<calcPr${attrs.replace(/\sfullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`)
  }
  return xml.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>')
}

const dec = (b: Uint8Array) => new TextDecoder().decode(b)
const enc = (s: string) => new TextEncoder().encode(s)

/** Путь к XML листа по его имени на ярлыке. */
export function sheetPath(files: Record<string, Uint8Array>, sheetName: string): string | null {
  const wb = files['xl/workbook.xml'] ? dec(files['xl/workbook.xml']) : ''
  const m = wb.match(new RegExp(`<sheet[^>]*name="${sheetName}"[^>]*>`))
  if (!m) return null
  const rid = m[0].match(/r:id="([^"]+)"/)?.[1]
  if (!rid) return null
  const rels = files['xl/_rels/workbook.xml.rels'] ? dec(files['xl/_rels/workbook.xml.rels']) : ''
  const target = rels.match(new RegExp(`<Relationship[^>]*Id="${rid}"[^>]*Target="([^"]+)"`))?.[1]
  if (!target) return null
  return target.startsWith('/') ? target.slice(1) : `xl/${target}`
}

export function patchXlsx(buf: Uint8Array, sheetName: string, cells: Record<string, CellValue>): Uint8Array {
  const files = unzipSync(buf)
  const path = sheetPath(files, sheetName)
  if (!path || !files[path]) throw new Error(`Лист «${sheetName}» в шаблоне не найден`)

  let xml = dec(files[path])
  for (const [ref, v] of Object.entries(cells)) xml = putCell(xml, ref, v)
  files[path] = enc(xml)

  if (files['xl/workbook.xml']) files['xl/workbook.xml'] = enc(forceRecalc(dec(files['xl/workbook.xml'])))

  return zipSync(files, { level: 6 })
}
