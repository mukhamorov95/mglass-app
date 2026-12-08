import { describe, it, expect } from 'vitest'
import { buildDraft, managerPatch, cancelPatch, stageText, decisionMessage, type Me, type Approver, type IntakeReq } from '@/lib/finplan/intake'
import { reservesByFund } from '@/lib/finplan/requests'
import { canAccessRoute } from '@/lib/getRole'

const worker: Me = { id: 'u-worker', role: 'production', name: 'Никита' }
const boss: Approver = { id: 'u-boss', name: 'Влад', role: 'admin', active: true }
const today = '2026-12-08' // вторник; среда недели — 09.12
const draft = { amount: '12 500,50', justification: 'Диски для станка', counterparty: 'Инструмент-М', approver_id: 'u-boss' }

describe('подача заявки сотрудником', () => {
  it('уходит руководителю без фонда и без недели', () => {
    const d = buildDraft(draft, worker, boss, today)
    expect(d.ok).toBe(true)
    if (!d.ok) return
    expect(d.row).toMatchObject({ status: 'manager', fund_id: null, amount: 12500.5, approver_id: 'u-boss', week_end: null, created_by: 'u-worker', unit: 'ooo' })
    expect(d.notifyApprover).toBe(true)
  })
  it('без руководителя, самому себе или партнёру — нельзя', () => {
    expect(buildDraft(draft, worker, null, today)).toMatchObject({ ok: false })
    expect(buildDraft(draft, worker, { ...boss, id: 'u-worker' }, today)).toMatchObject({ ok: false })
    expect(buildDraft(draft, worker, { ...boss, role: 'partner' }, today)).toMatchObject({ ok: false })
    expect(buildDraft(draft, worker, { ...boss, active: false }, today)).toMatchObject({ ok: false })
    expect(buildDraft(draft, { ...worker, role: 'partner' }, boss, today)).toMatchObject({ ok: false })
  })
  it('сумма, обоснование и дата проверяются', () => {
    expect(buildDraft({ ...draft, amount: '0' }, worker, boss, today)).toMatchObject({ ok: false })
    expect(buildDraft({ ...draft, justification: 'да' }, worker, boss, today)).toMatchObject({ ok: false })
    expect(buildDraft({ ...draft, desired_date: '2026-12-01' }, worker, boss, today)).toMatchObject({ ok: false })
  })
  it('CFO и владелец — сразу в финотдел на неделю этой среды', () => {
    const d = buildDraft({ ...draft, approver_id: '' }, { id: 'u-cfo', role: 'cfo', name: 'CFO' }, null, today)
    expect(d.ok && d.row).toMatchObject({ status: 'pending', week_end: '2026-12-09', approver_id: 'u-cfo', fund_id: null })
    expect(d.ok && d.notifyApprover).toBe(false)
  })
})

const req: IntakeReq = { id: 7, status: 'manager', approver_id: 'u-boss', created_by: 'u-worker', fund_id: null, decision: null }
const bossMe: Me = { id: 'u-boss', role: 'admin', name: 'Влад' }

describe('шаг руководителя', () => {
  it('согласовал — в финотдел на неделю дня согласования', () => {
    const p = managerPatch(req, bossMe, true, '', '2026-12-10') // четверг → неделя до ср 16.12
    expect(p.ok && p.patch).toMatchObject({ status: 'pending', week_end: '2026-12-16', manager_by: 'Влад' })
  })
  it('отказ — только с причиной', () => {
    expect(managerPatch(req, bossMe, false, '', today)).toMatchObject({ ok: false, status: 400 })
    expect(managerPatch(req, bossMe, false, 'дорого, ищи дешевле', today)).toMatchObject({ ok: true, patch: { status: 'rejected', manager_comment: 'дорого, ищи дешевле' } })
  })
  it('чужой руководитель и повторное решение не проходят', () => {
    expect(managerPatch(req, { ...bossMe, id: 'u-other' }, true, '', today)).toMatchObject({ ok: false, status: 403 })
    expect(managerPatch({ ...req, status: 'pending' }, bossMe, true, '', today)).toMatchObject({ ok: false, status: 409 })
  })
})

describe('отмена автором', () => {
  it('до решения комитета — можно, после — нет; чужую — нельзя', () => {
    expect(cancelPatch(req, worker)).toMatchObject({ ok: true })
    expect(cancelPatch({ ...req, status: 'approved', decision: 'full' }, worker)).toMatchObject({ ok: false, status: 409 })
    expect(cancelPatch(req, bossMe)).toMatchObject({ ok: false, status: 403 })
  })
})

describe('где заявка и сообщение о решении', () => {
  const base = { id: 7, amount: 12500.5, counterparty: 'Инструмент-М', approved_amount: null, fund_id: null, approver_name: 'Влад', week_end: '2026-12-09' }
  it('этапы словами', () => {
    expect(stageText({ ...base, status: 'manager' })).toMatch(/Влад/)
    expect(stageText({ ...base, status: 'pending' })).toMatch(/разносит/)
    expect(stageText({ ...base, status: 'pending', fund_id: 3 })).toMatch(/комитет/)
  })
  it('сообщение только о конечных решениях; частичное — с суммой', () => {
    expect(decisionMessage({ ...base, status: 'pending' })).toBeNull()
    expect(decisionMessage({ ...base, status: 'approved', fund_id: 3, approved_amount: 10000 })).toMatch(/частично — 10\s000/)
    expect(decisionMessage({ ...base, status: 'rejected', manager_comment: 'дорого' })).toMatch(/дорого/)
  })
})

describe('заявки без фонда не трогают деньги фондов', () => {
  it('резерв считает только заявки с фондом', () => {
    const reqs = [
      { id: 1, fund_id: null, amount: 500, approved_amount: null, status: 'pending', week_end: '2026-12-09', closed_at: null },
      { id: 2, fund_id: 4, amount: 300, approved_amount: 300, status: 'approved', week_end: '2026-12-09', closed_at: null },
    ]
    expect([...reservesByFund(reqs, [], new Set(['2026-12-09']))]).toEqual([[4, 300]])
  })
})

describe('доступ к «Моим заявкам»', () => {
  it('открыт сотрудникам, закрыт партнёру', () => {
    for (const r of ['manager', 'production', 'measurer', 'office', 'logist', 'buyer', 'accountant', 'cfo', 'commercial', 'seo']) expect(canAccessRoute(r, '/requests'), r).toBe(true)
    expect(canAccessRoute('partner', '/requests')).toBe(false)
    expect(canAccessRoute('installer', '/api/finplan/my-requests')).toBe(true)
    expect(canAccessRoute('partner', '/api/finplan/my-requests')).toBe(false)
  })
})
