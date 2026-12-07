import { describe, expect, it } from 'vitest'
import { missingForStage } from '@/lib/crm/stageRequirements'
import { WON_STAGE } from '@/lib/crm/appDeals'

// Названия и регистр — как в воронке amo на 07.12.
const STAGES = ['получена новая заявка', 'Проработка', 'Разговор состоялся', 'Долгострой', 'замер назначен', 'Замер проведен', 'Кп отправлено', 'Счет выставлен - ждем оплату', 'отложенный спрос', WON_STAGE]
const empty = { product: null, address: null, price: null }
const full = { product: 'Душевая', address: 'ул. Пример, 1', price: 120000 }

describe('missingForStage', () => {
  it('до порога ничего не требуется', () => {
    expect(missingForStage('Проработка', STAGES, empty)).toEqual([])
  })
  it('правило действует на пороге и дальше, регистр этапа не важен', () => {
    expect(missingForStage('Разговор состоялся', STAGES, empty)).toEqual(['изделие'])
    expect(missingForStage('Замер проведен', STAGES, empty)).toEqual(['изделие', 'адрес объекта'])
    expect(missingForStage('Счет выставлен - ждем оплату', STAGES, empty)).toEqual(['изделие', 'адрес объекта', 'бюджет'])
  })
  it('«Успешно реализовано» требует всё; парковки — ничего', () => {
    expect(missingForStage(WON_STAGE, STAGES, { ...full, price: 0 })).toEqual(['бюджет'])
    expect(missingForStage('Долгострой', STAGES, empty)).toEqual([])
    expect(missingForStage('отложенный спрос', STAGES, empty)).toEqual([])
  })
  it('всё заполнено — проходит', () => {
    expect(missingForStage(WON_STAGE, STAGES, full)).toEqual([])
  })
})
