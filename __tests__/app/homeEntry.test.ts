import { PassThrough } from 'node:stream'
import { createElement, type ReactNode } from 'react'
import { renderToPipeableStream } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  role: vi.fn(), user: vi.fn(), dashboard: vi.fn(), morning: vi.fn(), redirect: vi.fn(),
  filteredId: vi.fn(),
}))
vi.mock('@/lib/getRole', () => ({
  getRole: mocks.role, getSessionUser: mocks.user, ROLE_HOME: { production: '/production-app' },
}))
vi.mock('@/lib/supabase-server', () => ({
  createClient: async () => ({ from: () => ({ select: () => ({ eq: mocks.filteredId }) }) }),
}))
vi.mock('@/lib/supabase-service', () => ({ createServiceClient: () => ({}) }))
vi.mock('@/lib/morningData', () => ({ loadMorning: mocks.morning }))
vi.mock('@/lib/morningTeam', () => ({ loadTeam: mocks.dashboard }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => createElement('a', { href }, children) }))
vi.mock('@/components/morning/MorningTeam', () => ({ default: () => createElement('div', null, 'Синтетическая сводка') }))
vi.mock('@/components/morning/MorningManager', () => ({ default: () => createElement('div', null, 'Синтетическая сводка менеджера') }))
vi.mock('@/components/MyDay', () => ({ default: () => null }))
vi.mock('@/components/OrphanCalcs', () => ({ OrphanCalcs: () => null }))

import Home from '@/app/page'

describe('M‑Glass App entry', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.role.mockResolvedValue('admin')
    mocks.user.mockResolvedValue({ id: 'manager-uuid' })
    mocks.filteredId.mockReturnValue({ maybeSingle: async () => ({ data: { amo_user_id: 7 } }) })
  })

  it('streams the heading and link before statistics and never substitutes zeroes', async () => {
    let finish!: (value: { errors: string[] }) => void
    mocks.dashboard.mockReturnValue(new Promise(resolve => { finish = resolve }))
    const page = await Home({ searchParams: Promise.resolve({}) })
    let html = ''
    const out = new PassThrough()
    out.on('data', chunk => { html += String(chunk) })
    const done = new Promise<void>((resolve, reject) => {
      out.once('end', resolve)
      out.once('error', reject)
    })
    const stream = renderToPipeableStream(page, {
      onShellReady: () => stream.pipe(out),
      onError: error => { out.destroy(error instanceof Error ? error : Error(String(error))) },
    })
    try {
      await vi.waitFor(() => {
        expect(html).toContain('Доброе утро')
        expect(html).toContain('href="/calculations"')
        expect(html).toContain('Загружаем сводку')
      })
      expect(html).not.toContain('Синтетическая сводка')
      expect(html).not.toContain('0 ₽')
      finish({ errors: ['проверка ошибки источника'] })
      await done
      expect(html).toContain('Синтетическая сводка')
      expect(html).toContain('проверка ошибки источника')
      expect(mocks.dashboard).toHaveBeenCalledOnce()
    } finally { stream.abort(); out.destroy() }
  })

  it('loads manager data only for its authenticated user, not from query params', async () => {
    mocks.role.mockResolvedValue('manager')
    mocks.morning.mockResolvedValue({ people: [{ name: 'Тестовый менеджер' }], errors: [] })
    const page = await Home({ searchParams: Promise.resolve({ m: '42', d: '2026-12-10' }) })
    await vi.waitFor(() => expect(mocks.morning).toHaveBeenCalledOnce())
    expect(mocks.user).toHaveBeenCalledOnce()
    expect(mocks.filteredId).toHaveBeenCalledWith('id', 'manager-uuid')
    expect(mocks.morning.mock.calls[0][1]).toMatchObject({ only: 7 })
    expect(mocks.dashboard).not.toHaveBeenCalled()
    expect(page).toBeTruthy()
  })

  it('redirects a worker to production before starting any financial dashboard reads', async () => {
    mocks.role.mockResolvedValue('production')
    mocks.redirect.mockImplementation(() => { throw new Error('test redirect') })
    await expect(Home({ searchParams: Promise.resolve({}) })).rejects.toThrow('test redirect')
    expect(mocks.redirect).toHaveBeenCalledWith('/production-app')
    expect(mocks.dashboard).not.toHaveBeenCalled()
    expect(mocks.morning).not.toHaveBeenCalled()
  })
})
