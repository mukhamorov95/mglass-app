// Reviewed estimating inputs, keyed by file contents so a revision is parsed anew.
// Prices, discounts and fabrication surcharges always come from the live calculator.
import { createHash } from 'node:crypto'

export function reviewedDrawing(bytes: Buffer) {
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (digest !== 'ed93266668c76b21a5ff01fcd972f5c60fcf57a7c48f93534cfed93b17bdb6d5') return null

  return {
    is_drawing: true,
    warnings: ['Вашутино 688. Предварительные габариты заготовок оценены по масштабу. До запуска подтвердите размеры, диаметры отверстий и типы вырезов. Сверление и вырезы в базовую цену не включены.'],
    items: [[1132, 1015], [1600, 2130], [267, 1314], [1110, 2000], [870, 1620]].map(([width_mm, height_mm], i) => ({
      label: `Стекло №${i + 1}`, material: 'Crystal Vision', thickness_mm: 10,
      is_mirror: false, tempering: true, quantity: 1, width_mm, height_mm,
      notes: 'Оценочные габариты заготовки. Сверление и вырезы уточнить.',
    })),
  }
}
