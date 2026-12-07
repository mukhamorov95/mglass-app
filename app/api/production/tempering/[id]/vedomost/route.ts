import { NextRequest, NextResponse } from 'next/server'
import { requirePageAccess } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'
import { patchXlsx } from '@/lib/production/xlsxCells'
import { buildVedomost, vedomostCells, vedomostFileName, MAX_LINES, type VedomostInput } from '@/lib/production/temperVedomost'

// Заявка на закалку в бланке подрядчика: ?preview=1 — что попадёт и что нет (JSON),
// без preview — готовый .xlsx.
//
// Бланк лежит в приватном бакете, а не в репозитории: репозиторий публичный, а в файле
// закупочные цены подрядчика. Мы заполняем только B..F, его формулы считают остальное.

const PAGE = '/production-app/tempering'
const BUCKET = 'tempering-templates'
const TEMPLATE = 'blank.xlsx'
const SHEET = 'Бланк'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requirePageAccess(PAGE)
  if (guard instanceof NextResponse) return guard

  const { id } = await params
  const batchId = Number(id)
  if (!batchId) return NextResponse.json({ error: 'Неверный id листа' }, { status: 400 })

  const svc = createServiceClient()

  const [{ data: batch }, { data: rows }] = await Promise.all([
    svc.from('tempering_batches').select('id, batch_date, status').eq('id', batchId).maybeSingle(),
    svc.from('tempering_batch_items')
      .select('order_no, material, thickness, width, height, qty')
      .eq('batch_id', batchId),
  ])
  if (!batch) return NextResponse.json({ error: 'Лист не найден' }, { status: 404 })

  const input: VedomostInput[] = (rows ?? []).map(r => {
    const x = r as { order_no: string | null; material: string | null; thickness: number | null; width: number | null; height: number | null; qty: number }
    return {
      orderNo: (x.order_no ?? '').trim() || '—',
      material: x.material, thickness: x.thickness,
      width: x.width, height: x.height, qty: Number(x.qty) || 0,
    }
  })

  const built = buildVedomost(input)
  // № заявки ставит человек: свою серию приложение не начинает (решение владельца).
  const noRaw = req.nextUrl.searchParams.get('no')
  const requestNo = noRaw && /^\d{1,6}$/.test(noRaw.trim()) ? Number(noRaw.trim()) : null
  const meta = { requestNo, day: String(batch.batch_date) }

  if (req.nextUrl.searchParams.get('preview') === '1') {
    return NextResponse.json({
      ok: true,
      lines: built.lines,
      skipped: built.skipped,
      overflow: built.overflow,
      maxLines: MAX_LINES,
      pieces: built.lines.reduce((s, l) => s + l.qty, 0),
      fileName: vedomostFileName(meta),
    })
  }

  if (built.lines.length === 0) {
    return NextResponse.json({ error: 'В заявку не попала ни одна строка', skipped: built.skipped }, { status: 409 })
  }

  const dl = await svc.storage.from(BUCKET).download(TEMPLATE)
  if (dl.error || !dl.data) {
    return NextResponse.json({ error: `Бланк подрядчика не найден в хранилище (${BUCKET}/${TEMPLATE})` }, { status: 500 })
  }

  let file: Uint8Array
  try {
    file = patchXlsx(new Uint8Array(await dl.data.arrayBuffer()), SHEET, vedomostCells(built.lines, meta))
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Не удалось заполнить бланк' }, { status: 500 })
  }

  const name = vedomostFileName(meta)
  return new NextResponse(file as unknown as BodyInit, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'no-store',
      // Пропущенные строки — в заголовке: файл скачался, а предупреждение не потерялось.
      'X-Vedomost-Skipped': String(built.skipped.length),
      'X-Vedomost-Overflow': String(built.overflow),
    },
  })
}
