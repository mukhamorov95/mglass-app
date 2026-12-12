import { describe, expect, it } from 'vitest'
import { kpDealId, reopenedKpDealId, validKpDealId } from '@/lib/kp/dealLink'

describe('связь черновика КП со сделкой', () => {
  it('берёт выбранную сделку из карточки, а не другую сделку по ответу ensure', () => {
    expect(kpDealId(42, { created: true, dealId: 55 })).toBe(42)
  })
  it('берёт явно созданную сделку из ответа калькулятору, но не кандидата по телефону или адресу', () => {
    expect(kpDealId(null, { created: true, dealId: 55 })).toBe(55)
    expect(kpDealId(null, { created: false, ambiguous: true, exactAddressMatch: 55, candidates: [{ id: 55 }] })).toBeNull()
    expect(kpDealId(null, { created: false, dealId: 55 })).toBeNull()
    expect(kpDealId(null)).toBeNull()
  })
  it('переносит сделку при переоткрытии из карточки, а не из истории расчётов', () => {
    expect(reopenedKpDealId(917, 42)).toBe(42)
    expect(reopenedKpDealId(917, null)).toBeNull()
    expect(reopenedKpDealId(null, 42)).toBeNull()
  })
  it('не принимает некорректный id; не подменяет его другой сделкой', () => {
    for (const id of [-1, 0, 0.1, '42', Infinity, 2 ** 53, undefined]) expect(validKpDealId(id)).toBe(false)
    expect(kpDealId(-1, { created: true, dealId: 55 })).toBeNull()
  })
})
