import { describe, it, expect, vi } from 'vitest'
import { FIRST_STAGE } from '@/lib/crmStages'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/crm/siteDealOwner', () => ({ assignSiteDeal: vi.fn() }))
vi.mock('@/lib/crm/dealTasksSync', () => ({ syncNextContact: vi.fn() }))

import { linkSiteLead, sourceLabel } from '@/lib/configurator/leadDeal'
import { assignSiteDeal } from '@/lib/crm/siteDealOwner'

function fakeDb(deal: { dealId: number; created: boolean; ready?: boolean }, ownerReady = true) {
  const prepare = vi.fn().mockResolvedValue({
    data: { deal_id: deal.dealId, task_id: 53, created: deal.created, ready: deal.ready ?? false },
  })
  const finish = vi.fn().mockResolvedValue({ data: ownerReady })
  const rpc = vi.fn((name: string, args: unknown) => name === 'prepare_site_lead_crm'
    ? { single: () => prepare(args) }
    : finish(args))
  return { rpc, svc: { rpc } as never }
}

describe('linkSiteLead — заявка с сайта в CRM приложения', () => {
  const lead = { phone: '+7 (999) 123-45-67', source: 'site-pro' }

  it('квиз передаёт атомарной связке правильные этап, подписи и следующий шаг', async () => {
    const { rpc, svc } = fakeDb({ dealId: 501, created: true })
    expect(await linkSiteLead(svc, 15, lead)).toEqual({ dealId: 501, created: true, ready: true })
    expect(rpc).toHaveBeenNthCalledWith(1, 'prepare_site_lead_crm', {
      p_id: 15, p_phone_key: '9991234567', p_stage: FIRST_STAGE, p_title: 'Заявка с mglass.pro',
      p_label: 'Сайт mglass.pro · квиз', p_task_title: 'Связаться по заявке с сайта',
    })
    expect(assignSiteDeal).toHaveBeenCalledWith(svc, 501)
    expect(rpc).toHaveBeenNthCalledWith(2, 'finish_site_lead_crm', { p_id: 15 })
  })

  it('повтор использует существующую сделку и не обещает готовность без ответственного', async () => {
    const { rpc, svc } = fakeDb({ dealId: 77, created: false }, false)
    expect(await linkSiteLead(svc, 16, lead)).toEqual({ dealId: 77, created: false, ready: false })
    expect(assignSiteDeal).toHaveBeenCalledWith(svc, 77)
    expect(rpc).toHaveBeenNthCalledWith(2, 'finish_site_lead_crm', { p_id: 16 })
  })

  it('виджет передаёт свой заголовок, источник и задачу на обратный звонок', async () => {
    const { rpc, svc } = fakeDb({ dealId: 501, created: true })
    await linkSiteLead(svc, 17, { ...lead, source: 'widget-zerkala' })
    expect(rpc).toHaveBeenNthCalledWith(1, 'prepare_site_lead_crm', {
      p_id: 17, p_phone_key: '9991234567', p_stage: FIRST_STAGE, p_title: 'Просят перезвонить — заявка с сайта',
      p_label: 'Сайт зеркал · «Перезвоните мне»', p_task_title: 'Перезвонить: клиент оставил номер на сайте',
    })
  })

  it('подписи источников', () => {
    expect(sourceLabel('configurator-3d')).toBe('Сайт · 3D-конструктор')
    expect(sourceLabel('zerkala')).toBe('Сайт · zerkala')
  })
})
