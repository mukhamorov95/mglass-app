import { describe, it, expect } from 'vitest'
import { parseSpec } from '@/lib/b2b/parseSpec'
import { lineGaps, specGaps } from '@/lib/b2b/quoteSpec'

// Фразы повторяют форму настоящих обращений с Авито — порядок слов, единицы, опечатки, —
// но числа и состав изменены: переписка клиентов в публичный репозиторий не кладётся.

const one = (t: string) => parseSpec(t).spec.lines[0]

describe('размеры', () => {
  it('миллиметры через «х»', () => {
    const l = one('стекло 4мм размером 820х460 мм')
    expect([l.widthMm?.value, l.heightMm?.value]).toEqual([820, 460])
  })

  it('«на» и сантиметры с дробью переводятся в миллиметры', () => {
    // «142.5 на 53» — это сантиметры: дробная часть без единиц их выдаёт.
    const l = one('нужно стекло 138.5 на 47')
    expect([l.widthMm?.value, l.heightMm?.value]).toEqual([1385, 470])
  })

  it('звёздочка и латинская x тоже размеры', () => {
    expect(one('1100*640').widthMm?.value).toBe(1100)
    expect(one('900x450').widthMm?.value).toBe(900)
  })

  it('диаметр даёт квадратный габарит — калькулятор считает по нему', () => {
    const l = one('изготовление зеркал диаметром 139мм')
    expect([l.widthMm?.value, l.heightMm?.value]).toEqual([139, 139])
  })

  it('Ø и ∅ — оба знака диаметра', () => {
    expect(one('зеркало Ø600').widthMm?.value).toBe(600)
    expect(one('зеркало ∅600').widthMm?.value).toBe(600)
  })
})

describe('толщина', () => {
  it('«толщина N мм» и «стекло Nмм»', () => {
    expect(one('полка 700х120, толщина 6 мм').thicknessMm?.value).toBe(6)
    expect(one('стекло 5мм 900х600').thicknessMm?.value).toBe(5)
  })

  it('сантиметры: «толщиной 1,5 см» — это 15 мм', () => {
    expect(one('полка 700х120 толщиной 1,5 см').thicknessMm?.value).toBe(15)
  })

  it('крупное число рядом с «мм» — это размер, а не толщина', () => {
    // «3075х1800мм» не должно стать толщиной 1800 мм.
    const r = parseSpec('закалённое стекло 8мм, размер 3075х1800мм')
    expect(r.spec.lines[0].thicknessMm?.value).toBe(8)
  })

  it('толщин несколько — считаем и говорим об этом, а не выбираем молча', () => {
    const r = parseSpec('стекло 4мм 800х600 и стекло 6мм 900х700')
    expect(r.thicknessCount).toBe(2)
  })
})

describe('количество', () => {
  it('берётся ближайшее слева: своё у каждой позиции', () => {
    const r = parseSpec('Полки (7шт) 760х140мм. Дверки (2шт) 1410х380мм.')
    expect(r.spec.lines.map(l => l.quantity?.value)).toEqual([7, 2])
  })

  it('далёкое «шт» к позиции не приклеивается', () => {
    const r = parseSpec('нужно 5 шт. ' + 'и ещё отдельный разговор про другое. '.repeat(5) + '800х600')
    expect(r.spec.lines[0].quantity).toBeNull()
  })

  it('количество не названо — это не пробел, подставится 1 шт', () => {
    expect(lineGaps(one('стекло 4мм 800х600'))).toEqual([])
  })
})

describe('ловушки, найденные на настоящих заявках', () => {
  it('единица после пары важнее дробной части: «239,4 × 149,4 мм» — миллиметры', () => {
    const l = one('стекло 4 мм, размер 239,4 × 149,4 мм')
    expect([l.widthMm?.value, l.heightMm?.value]).toEqual([239, 149])
  })

  it('«37х40 см» — сантиметры, хотя дроби нет', () => {
    const l = one('стоимость стекла 4мм, прозрачное 37х40 см')
    expect([l.widthMm?.value, l.heightMm?.value]).toEqual([370, 400])
  })

  it('толщина 1,5 мм не округляется до двух', () => {
    expect(one('зеркала диаметром 139мм. Толщина 1.5мм').thicknessMm?.value).toBe(1.5)
  })

  it('«12 стекол размером …» — это двенадцать штук', () => {
    expect(one('12 стекол размером 500х500 мм, толщиной 4 мм').quantity?.value).toBe(12)
  })

  it('диаметр отверстия не становится отдельной деталью', () => {
    const r = parseSpec('стекло 5 мм 1000*680 — 200 штук, в каждом отверстие диаметром 60 мм')
    expect(r.spec.lines).toHaveLength(1)
    expect(r.spec.lines[0].quantity?.value).toBe(200)
  })

  it('материал берётся названный первым, а не стоящий выше в списке', () => {
    // Триплекс здесь назван как запасной вариант, просят осветлённое.
    const l = one('лучше осветлённое, 4 мм, 800х600; если делаете триплекс вместо закалки — напишите цену')
    expect(l.material?.value).toBe('осветлённое')
  })

  it('словесное количество считается: «Одно стекло» не берёт соседнее «2 стекла»', () => {
    // Границы слова `\b` в JS не работают с кириллицей — из-за этого позиция
    // забирала количество у предыдущей строки перечня.
    const r = parseSpec('1. 2 стекла 1200*600 2. Одно стекло 1176*476. Толщина 10 мм')
    expect(r.spec.lines.map(l => l.quantity?.value)).toEqual([2, 1])
  })
})

describe('когда разбору нельзя верить', () => {
  it('диапазон «от и до» — это не размер', () => {
    const r = parseSpec('раскрой стекла 6 мм: шесть прямоугольников от 481×169 до 1221×598 мм')
    expect(r.doubts.join(' ')).toContain('диапазон')
  })

  it('«примерно» и чертёж поднимают сомнение', () => {
    expect(parseSpec('стекло 8 мм, размер примерно 1000 × 500 мм').doubts.join(' ')).toContain('примерно')
    expect(parseSpec('9 деталей 6 мм 800х600 по DXF').doubts.join(' ')).toContain('чертеж')
  })

  it('обычная заявка сомнений не вызывает', () => {
    expect(parseSpec('матовое стекло 4 мм 205х265, 6 штук').doubts).toEqual([])
  })
})

describe('материал и обработка', () => {
  it('матовое не подменяется осветлённым, когда сказано и то и другое', () => {
    expect(one('закалённое 8мм матовое белое осветлённое 3000х1800').material?.value).toBe('матовое')
  })

  it('зеркало отличается от стекла', () => {
    expect(one('зеркало 1800х500').material?.value).toBe('зеркало')
    expect(one('стекло 1800х500').material?.value).toBe('прозрачное')
  })

  it('закалка, фацет и отверстия замечаются', () => {
    const l = one('калёное стекло 8 мм 700х500, фацет, 3 отверстия')
    expect(l.tempered?.value).toBe(true)
    expect(l.facet?.value).toBe(true)
    expect(l.holes?.value).toBe(3)
  })

  it('кромка: полировка, шлифовка и отказ от обработки', () => {
    expect(one('стекло 4мм 800х600 с полировкой').edge?.value).toBe('polished')
    expect(one('стекло 4мм 800х600, шлифованный край').edge?.value).toBe('ground')
    expect(one('стекло 4мм 800х600 без обработки').edge?.value).toBe('none')
  })
})

describe('когда разбирать нечего', () => {
  it('приветствие — ни одной позиции и честный признак', () => {
    const r = parseSpec('Здравствуйте')
    expect(r.nothingToParse).toBe(true)
    expect(r.spec.lines).toEqual([])
  })

  it('материал без размера — позиция есть, не хватает размера', () => {
    const r = parseSpec('нужно закалённое стекло 8 мм')
    expect(r.nothingToParse).toBe(false)
    expect(specGaps(r.spec)).toEqual(['size'])
  })
})

describe('перечисление позиций', () => {
  it('пять позиций списком разбираются по отдельности', () => {
    const r = parseSpec(
      'рассчитать резку: 1. 2 стекла 1100*550 2. 2 стекла 550*430 3. одно стекло 1080*430 ' +
      '4. рёбра 2 шт. 1080*40 5. поперечины 3 шт. 430*90. Толщина стекла 10 мм',
    )
    expect(r.spec.lines).toHaveLength(5)
    expect(r.spec.lines.every(l => l.thicknessMm?.value === 10)).toBe(true)
    expect(r.spec.lines[3].quantity?.value).toBe(2)
    expect(r.spec.lines[4].quantity?.value).toBe(3)
  })
})
