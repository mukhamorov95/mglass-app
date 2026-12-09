import { describe, it, expect } from 'vitest'
import { claimView, claimLabel, normDocNo, validateClaim, parseClaimAmount, hasClaim } from '@/lib/accounting/paymentClaim'

const claim = { no: '1007', date: '2026-11-17', amount: 10071 }

describe('платёжка со слов клиента (Б4)', () => {
  it('номер сравнивается без № и ведущих нулей', () => {
    expect(normDocNo('№ 0001007')).toBe('1007')
    expect(normDocNo('1007')).toBe(normDocNo(' №1007 '))
    expect(normDocNo(null)).toBe('')
  })

  it('пока такой платёжки нет в выписке — «со слов клиента»', () => {
    const v = claimView(claim, [])
    expect(v.state).toBe('claimed')
    expect(claimLabel(v)).toContain('со слов клиента')
  })

  it('та же платёжка пришла в выписке — подтверждена', () => {
    const v = claimView(claim, [{ doc_no: '№ 1007', op_date: '2026-11-18', amount: 10071 }])
    expect(v.state).toBe('confirmed')
    expect(v.bank?.date).toBe('2026-11-18')
    expect(claimLabel(v)).toContain('подтверждена выпиской')
  })

  it('частичная оплата той же платёжкой всё равно подтверждение: судит номер, не сумма', () => {
    expect(claimView(claim, [{ doc_no: '1007', op_date: '2026-11-18', amount: 5000 }]).state).toBe('confirmed')
  })

  it('деньги по счёту пришли другим документом — повод спросить клиента', () => {
    const v = claimView(claim, [{ doc_no: '2048', op_date: '2026-11-19', amount: 10071 }])
    expect(v.state).toBe('other')
    expect(claimLabel(v)).toContain('другой документ')
  })

  it('файл без реквизитов и пустая строка различаются', () => {
    expect(claimView({ no: null, date: null, amount: null, hasFile: true }, []).state).toBe('file')
    expect(claimView({ no: null, date: null, amount: null }, []).state).toBe('none')
    expect(claimLabel(claimView({ no: null, date: null, amount: null }, []))).toBe(null)
    expect(hasClaim({ no: '', date: null, amount: null })).toBe(false)
  })

  it('ввод клиента проверяется до записи', () => {
    const today = '2026-12-09'
    expect(validateClaim({ no: '1007', date: '2026-11-17', amount: '10 071,50' }, today)).toBe(null)
    expect(validateClaim({ date: '2026-12-10' }, today)).toContain('будущем')
    expect(validateClaim({ amount: '0' }, today)).toContain('больше нуля')
    expect(validateClaim({ no: 'x'.repeat(21) }, today)).toContain('20 знаков')
    expect(validateClaim({ date: '17.11.2026' }, today)).toContain('формате')
  })

  it('сумма разбирается так, как её пишут люди', () => {
    expect(parseClaimAmount('10 071,50')).toBe(10071.5)
    expect(parseClaimAmount('10071 ₽')).toBe(10071)
    expect(parseClaimAmount('')).toBe(null)
    expect(parseClaimAmount('-5')).toBe(null)
  })
})
