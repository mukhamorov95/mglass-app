import { describe, expect, it } from 'vitest'
import { appDealCard, appStageId, appTaskState, parseNewDeal, WON_STAGE, type AppDealRow } from '@/lib/crm/appDeals'
import { LOST, WON } from '@/lib/crm/pipelineBoard'

const STAGES = ['Назначен ответственный', 'Проработка', 'замер назначен']
const NOW = Date.parse('2026-12-07T09:00:00Z')

describe('новая сделка в приложении', () => {
  it('тег источника обязателен', () => {
    expect(parseNewDeal({ client_name: 'Анна', tags: [] }, STAGES)).toEqual({ ok: false, error: 'Выберите, откуда пришла заявка' })
    expect(parseNewDeal({ client_name: 'Анна', tags: ['что-то'] }, STAGES).ok).toBe(false)
  })

  it('нужно имя или телефон; телефон — от 10 цифр', () => {
    expect(parseNewDeal({ tags: ['Авито'] }, STAGES).ok).toBe(false)
    expect(parseNewDeal({ phone: '12345', tags: ['Авито'] }, STAGES).ok).toBe(false)
  })

  it('этап по умолчанию — первый, бюджет — число, название собирается само', () => {
    const r = parseNewDeal({ client_name: ' Анна ', phone: '+7 916 123-45-67', tags: ['Авито', 'Авито'], product: 'Душевая', price: '150 000' }, STAGES)
    expect(r).toEqual({ ok: true, deal: { client_name: 'Анна', phone: '+7 916 123-45-67', title: 'Душевая · Анна', product: 'Душевая', price: 150000, tags: ['Авито'], stage: 'Назначен ответственный', comment: null } })
  })

  it('неизвестный этап не принимается', () => {
    expect(parseNewDeal({ client_name: 'А', tags: ['Сайт'], stage: 'Выдуманный' }, STAGES).ok).toBe(false)
  })
})

describe('сделка приложения в воронке', () => {
  const statuses = [{ id: 1, name: 'Проработка' }, { id: 2, name: 'Замер назначен' }, { id: WON, name: 'реализовано успешно' }, { id: LOST, name: 'не реализовано' }]
  it('колонка по названию этапа без регистра; отказ и успех — системные колонки', () => {
    expect(appStageId({ stage: 'замер назначен', lost_at: null, won_at: null }, statuses)).toBe(2)
    expect(appStageId({ stage: 'Проработка', lost_at: '2026-12-01', won_at: null }, statuses)).toBe(LOST)
    expect(appStageId({ stage: WON_STAGE, lost_at: null, won_at: '2026-12-01' }, statuses)).toBe(WON)
    expect(appStageId({ stage: 'Нет такого', lost_at: null, won_at: null }, statuses)).toBeNull()
  })

  it('следующий контакт: нет / просрочен / сегодня по Москве / позже', () => {
    expect(appTaskState(null, NOW)).toBe('none')
    expect(appTaskState('2026-12-06', NOW)).toBe('late')
    expect(appTaskState('2026-12-07', NOW)).toBe('today')
    expect(appTaskState('2026-12-08', NOW)).toBe('future')
  })

  it('карточка ведёт в карточку сделки приложения, источник — из тегов', () => {
    const row: AppDealRow = {
      id: 9, title: null, client_name: 'Анна', phone: '8 (916) 123-45-67', stage: 'Проработка', price: '0', product: null,
      tags: ['Дизайнер'], source: null, manager_id: 'u1', created_at: '2026-12-07T08:00:00Z', updated_at: '2026-12-07T08:00:00Z',
      stage_changed_at: null, next_contact_at: null, lost_at: null, lost_reason: null, won_at: null,
    }
    const c = appDealCard(row, 1, new Map([['u1', 'Яна']]), NOW)
    expect(c).toMatchObject({ origin: 'app', url: '/crm/deal/9', name: 'Анна', price: null, source: 'Дизайнер', responsible: 'Яна', phones: ['9161234567'], taskState: 'none' })
  })
})
