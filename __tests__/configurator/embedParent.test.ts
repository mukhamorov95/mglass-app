import { describe, it, expect } from 'vitest'
import { parentOrigin, allowedParentOrigins } from '@/lib/configurator/embedParent'

describe('куда виджет шлёт postMessage', () => {
  const allowed = allowedParentOrigins('')
  it('наш сайт — да', () => {
    expect(parentOrigin(['https://mglass.pro'], '', allowed)).toBe('https://mglass.pro')
    expect(parentOrigin(undefined, 'https://www.mglass.pro/3d-proekt?x=1', allowed)).toBe('https://www.mglass.pro')
  })
  it('чужая страница или неизвестно — никуда', () => {
    expect(parentOrigin(['https://evil.example'], '', allowed)).toBeNull()
    expect(parentOrigin(undefined, '', allowed)).toBeNull()
    expect(parentOrigin(undefined, 'не адрес', allowed)).toBeNull()
  })
  it('переменная окружения добавляет адреса', () => {
    expect(allowedParentOrigins('https://a.test, https://b.test')).toContain('https://b.test')
  })
})
