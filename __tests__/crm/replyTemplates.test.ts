import { describe, expect, it } from 'vitest'
import { fillTemplate } from '@/lib/crm/templates'

describe('fillTemplate', () => {
  it('подставляет имя клиента', () => {
    expect(fillTemplate('Здравствуйте, {имя}! Пришлите размеры', { client: 'Дарья Иванова' })).toBe('Здравствуйте, Дарья! Пришлите размеры')
  })
  it('без имени убирает обращение вместе с запятой', () => {
    expect(fillTemplate('Здравствуйте, {имя}! Пришлите размеры', { client: null })).toBe('Здравствуйте! Пришлите размеры')
    expect(fillTemplate('Здравствуйте, {имя}!', { client: '+7 903 000-00-00' })).toBe('Здравствуйте!')
    expect(fillTemplate('Здравствуйте, {имя}!', { client: 'Без имени' })).toBe('Здравствуйте!')
  })
  it('подставляет менеджера', () => {
    expect(fillTemplate('Это {менеджер} из M-Glass', { manager: 'Яна' })).toBe('Это Яна из M-Glass')
  })
})
