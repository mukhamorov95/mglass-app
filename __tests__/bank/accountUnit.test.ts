import { describe, it, expect } from 'vitest'
import { pickUnit, unitMismatch, unitOfAccount } from '@/lib/bank/accountUnit'

describe('чья выписка — по номеру счёта', () => {
  it('40802 — ИП, 40702 — ООО, прочее — неизвестно', () => {
    expect(unitOfAccount('40802810000000000001')).toBe('ip')
    expect(unitOfAccount('40702810000000000001')).toBe('ooo')
    expect(unitOfAccount('30233810642000600001')).toBeNull()
    expect(unitOfAccount(null)).toBeNull()
  })
  it('выписка ООО под переключателем ИП — отказ с подсказкой; совпало или неизвестно — без отказа', () => {
    expect(unitMismatch(['40702810000000000001'], 'ip')).toMatch(/счёта ООО .*выбрано ИП.*Переключите на ООО/)
    expect(unitMismatch(['40802810000000000001'], 'ooo')).toMatch(/счёта ИП/)
    expect(unitMismatch(['40702810000000000001'], 'ooo')).toBeNull()
    expect(unitMismatch(['30233810642000600001'], 'ip')).toBeNull()
    expect(unitMismatch([], 'ip')).toBeNull()
  })
})

describe('чей файл при загрузке в одно окно (Б10)', () => {
  it('юнит берётся из счёта, а не из выбора на экране', () => {
    const r = pickUnit(['40702810400000012345'], 'ip')
    expect(r).toEqual({ ok: true, unit: 'ooo', fromFile: true, account: '40702810400000012345' })
  })

  it('счёт ИП опознаётся так же', () => {
    const r = pickUnit(['40802810700001234567'], 'ooo')
    expect(r.ok && r.unit).toBe('ip')
  })

  it('счёт не опознан — остаётся выбор человека, и это помечено', () => {
    const r = pickUnit(['30101810200000000593'], 'ip')
    expect(r).toEqual({ ok: true, unit: 'ip', fromFile: false, account: '30101810200000000593' })
  })

  it('пустой список счетов — тоже выбор человека, а не отказ', () => {
    const r = pickUnit([], 'ooo')
    expect(r.ok && r.unit).toBe('ooo')
    expect(r.ok && r.fromFile).toBe(false)
  })

  it('в файле оба счёта — отказ: иначе половина строк легла бы не туда', () => {
    const r = pickUnit(['40802810700001234567', '40702810400000012345'], 'ip')
    expect(r.ok).toBe(false)
  })
})
