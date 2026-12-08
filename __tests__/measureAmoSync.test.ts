import { describe, expect, it } from 'vitest'
import { ADDRESS_FIELD, fieldByName, measureStageIds, planMeasureSync, type AmoStatusEvent, type ExistingRequest } from '@/lib/measure/amoSync'

const PIPE = 100
const stages = measureStageIds({ id: PIPE, _embedded: { statuses: [
  { id: 1, name: 'Разговор состоялся', sort: 10 }, { id: 2, name: 'Замер назначен', sort: 20 },
  { id: 3, name: 'Замер проведен', sort: 30 }, { id: 4, name: 'КП отправлено', sort: 40 },
  { id: 142, name: 'Успешно реализовано', sort: 10000 }, { id: 143, name: 'Закрыто и не реализовано', sort: 11000 },
] } })
const ev = (id: string, lead: number, status: number, at: number, pipe = PIPE): AmoStatusEvent =>
  ({ id, entity_id: lead, created_at: at, value_after: [{ lead_status: { id: status, pipeline_id: pipe } }] })
const req = (p: Partial<ExistingRequest> & { id: number }): ExistingRequest =>
  ({ amo_lead_id: 7, amo_event_id: null, amo_done_event_id: null, status: 'new', ...p })

describe('measureStageIds', () => {
  it('находит этапы по имени, «ё» не важна', () => {
    expect([...stages.assigned]).toEqual([2])
    expect([...stages.done].sort((a, b) => a - b)).toEqual([3, 4, 142])
    expect([...stages.measured]).toEqual([3])
  })
})

describe('planMeasureSync', () => {
  it('«Замер назначен» → новая заявка', () => {
    const a = planMeasureSync([ev('e1', 7, 2, 10)], [], stages)
    expect(a).toEqual([expect.objectContaining({ kind: 'create', leadId: 7, eventId: 'e1', doneEventId: null, isRepeat: false })])
  })

  it('повторный прогон того же события ничего не делает', () => {
    expect(planMeasureSync([ev('e1', 7, 2, 10)], [req({ id: 1, amo_event_id: 'e1' })], stages)).toEqual([])
  })

  it('другая воронка и другие этапы не трогаются', () => {
    expect(planMeasureSync([ev('e1', 7, 2, 10, 999), ev('e2', 7, 1, 11)], [], stages)).toEqual([])
  })

  it('открытая заявка есть — вторую не создаём, «проведён» закрывает её', () => {
    const a = planMeasureSync([ev('e2', 7, 2, 20), ev('e3', 7, 3, 30)], [req({ id: 5, amo_event_id: 'e1', status: 'scheduled' })], stages)
    expect(a).toEqual([{ kind: 'close', requestId: 5, leadId: 7, doneEventId: 'e3', doneAt: 30 }])
  })

  it('назначен и проведён в одном окне — одна проведённая заявка', () => {
    const a = planMeasureSync([ev('e1', 7, 2, 10), ev('e2', 7, 3, 20)], [], stages)
    expect(a).toEqual([expect.objectContaining({ kind: 'create', eventId: 'e1', doneEventId: 'e2', assignedAt: 10, doneAt: 20 })])
  })

  it('сделку двинули дальше «Замер проведён» — открытая заявка закрывается', () => {
    const a = planMeasureSync([ev('e4', 7, 4, 40)], [req({ id: 5, amo_event_id: 'e1', status: 'new' })], stages)
    expect(a).toEqual([{ kind: 'close', requestId: 5, leadId: 7, doneEventId: 'e4', doneAt: 40 }])
  })

  it('сделка ушла в КП без заявки — замер не выдумываем', () => {
    expect(planMeasureSync([ev('e4', 8, 4, 40), ev('e5', 8, 142, 50)], [], stages)).toEqual([])
  })

  it('после закрытия следующие этапы ничего не делают', () => {
    expect(planMeasureSync([ev('e1', 7, 2, 10), ev('e3', 7, 3, 20), ev('e4', 7, 4, 30)], [], stages))
      .toEqual([expect.objectContaining({ kind: 'create', eventId: 'e1', doneEventId: 'e3' })])
  })

  it('«проведён» без заявки — создаём сразу проведённой', () => {
    const a = planMeasureSync([ev('e9', 8, 3, 20)], [], stages)
    expect(a).toEqual([expect.objectContaining({ kind: 'create', leadId: 8, eventId: null, doneEventId: 'e9', doneAt: 20 })])
  })

  it('замерщик сам отметил проведённым — дубль не рождаем', () => {
    expect(planMeasureSync([ev('e3', 7, 3, 30)], [req({ id: 5, amo_event_id: 'e1', status: 'done' })], stages)).toEqual([])
  })

  it('после проведённого новый «назначен» — повторный замер', () => {
    const a = planMeasureSync([ev('e5', 7, 2, 50)], [req({ id: 5, amo_event_id: 'e1', amo_done_event_id: 'e3', status: 'done' })], stages)
    expect(a).toEqual([expect.objectContaining({ kind: 'create', isRepeat: true, repeatOf: 5 })])
  })

  it('отказ по сделке отменяет открытую заявку', () => {
    const a = planMeasureSync([ev('e6', 7, 143, 60)], [req({ id: 5, amo_event_id: 'e1', status: 'new' })], stages)
    expect(a).toEqual([{ kind: 'cancel', requestId: 5, leadId: 7, at: 60 }])
  })

  it('назначили и тут же отказ — заявку не создаём', () => {
    expect(planMeasureSync([ev('e1', 7, 2, 10), ev('e2', 7, 143, 20)], [], stages)).toEqual([])
  })
})

describe('поля сделки', () => {
  it('адрес — поле со словом «адрес», но не почта', () => {
    const list = [
      { field_name: 'Эл. адрес', values: [{ value: 'a@b.ru' }] },
      { field_name: 'Адрес объекта', values: [{ value: 'Москва, ул. Ленина, 1' }] },
    ]
    expect(fieldByName(list, ADDRESS_FIELD)).toBe('Москва, ул. Ленина, 1')
  })
})
