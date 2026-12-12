import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ user: vi.fn(), pageUser: vi.fn(), redirect: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase-server', () => ({
  createClient: async () => ({ auth: { getUser: mocks.user } }),
}))
vi.mock('@/lib/getRole', () => ({ getSessionUser: mocks.pageUser }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))

import VladLayout from '@/app/vlad/layout'
import PersonalBrandPage from '@/app/vlad/personal-brand/page'
import { readBrandReference } from '@/app/vlad/personal-brand/reference'

const EXAMPLE_REEL = 'https://www.instagram.com/reel/FixtureCode123/'
const fixture = { title: 'Учебный автор', handle: '@fixture_account', url: EXAMPLE_REEL, observation: 'Учебный разбор.', takeaway: 'Учебная мысль.' }

describe('personal-brand entry', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.redirect.mockImplementation(() => { throw new Error('test redirect') })
    vi.stubEnv('PERSONAL_BRAND_REFERENCE_JSON', JSON.stringify(fixture))
    vi.stubEnv('PERSONAL_BRAND_SECOND_REFERENCE_JSON', '')
  })
  afterEach(() => vi.unstubAllEnvs())

  function layout(user: { email: string; role?: string } | null, children: ReactNode = 'private') {
    mocks.user.mockResolvedValue({ data: { user } })
    return VladLayout({ children })
  }

  it('only serves personal-space content for the exact existing owner account, even on a direct page render', async () => {
    await expect(layout(null)).rejects.toThrow('test redirect')
    const colleague = { email: 'colleague@example.test', role: 'ceo' }
    await expect(layout(colleague)).rejects.toThrow('test redirect')
    mocks.pageUser.mockResolvedValue(colleague)
    await expect(PersonalBrandPage()).rejects.toThrow('test redirect')
    expect(mocks.redirect.mock.calls).toEqual([['/'], ['/'], ['/']])
    await expect(layout({ email: 'admin@mglass.ru' })).resolves.toBeTruthy()
  })

  it('renders the original reference and editing workflow without mounting Instagram on initial load', async () => {
    mocks.pageUser.mockResolvedValue({ email: 'admin@mglass.ru' })
    const html = renderToStaticMarkup(await PersonalBrandPage())
    expect(html).toContain('Личный бренд')
    expect(html).toContain('Ты снимаешь, монтаж отдаёшь')
    expect(html).toContain(EXAMPLE_REEL)
    expect(html).toContain('@fixture_account')
    expect(html).toContain('noopener noreferrer')
    expect(html).not.toContain('<iframe')
    expect(html).not.toContain('embed/')
  })

  it('renders two separate references with distinct accessible headings', async () => {
    mocks.pageUser.mockResolvedValue({ email: 'admin@mglass.ru' })
    const secondUrl = 'https://www.instagram.com/reel/FixtureCode456/'
    vi.stubEnv('PERSONAL_BRAND_SECOND_REFERENCE_JSON', JSON.stringify({
      ...fixture, title: 'Второй пример', url: secondUrl,
    }))
    const html = renderToStaticMarkup(await PersonalBrandPage())
    expect(html).toContain(EXAMPLE_REEL)
    expect(html).toContain(secondUrl)
    expect(new Set([...html.matchAll(/<h2 id="([^"]+)"/g)].map(match => match[1])).size).toBe(4)
    expect(html).not.toContain('<iframe')
  })

  it('allows only Instagram reel URLs and drops all query, fragment and credential data', () => {
    const reference = (url: string) => readBrandReference(JSON.stringify({ ...fixture, url }))
    expect(reference(EXAMPLE_REEL + '?tracking=unneeded#fragment')).toMatchObject({
      embedUrl: EXAMPLE_REEL + 'embed/', url: EXAMPLE_REEL,
    })
    for (const url of [
      'https://www.instagram.com.example.test/reel/FixtureCode123/',
      'https://name@www.instagram.com/reel/FixtureCode123/',
      'http://www.instagram.com/reel/FixtureCode123/',
      'https://www.instagram.com:4321/reel/FixtureCode123/',
      'https://www.instagram.com/p/FixtureCode123/',
    ]) expect(reference(url)).toBeNull()
  })
})
