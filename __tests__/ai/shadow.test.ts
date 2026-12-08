import { describe, it, expect } from 'vitest'
import { shadowHistory } from '@/lib/avito/shadow'

describe('shadowHistory', () => {
  it('реплики менеджера и бота — наша сторона, остальное — клиент', () => {
    expect(shadowHistory(['КЛИЕНТ: Здравствуйте', 'МЕНЕДЖЕР: Добрый день!', 'БОТ: Подскажите размеры', 'КЛИЕНТ: 90х190'])).toEqual([
      { from: 'client', text: 'Здравствуйте' },
      { from: 'manager', text: 'Добрый день!' },
      { from: 'manager', text: 'Подскажите размеры' },
      { from: 'client', text: '90х190' },
    ])
  })
})
