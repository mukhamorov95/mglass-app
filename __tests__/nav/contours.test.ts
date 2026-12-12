import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CONTOURS, CONTOUR_ROWS, RARE, itemsOf, contourFor, isContour, matchLength, groupBlocks, groupOf, openGroups } from '@/lib/nav/contours'

const root = join(__dirname, '..', '..')
const src = (p: string) => readFileSync(join(root, p), 'utf8')

// Личные ссылки конкретного аккаунта всегда показаны над меню, вне направлений.
const PRIVATE_OWNER_SHORTCUTS = new Set(['/vlad', '/vlad/personal-brand'])

// Пункты других ролей, которых в меню владельца не было.
const NOT_OWNER_MENU = new Set([
  '/admin/guide',          // закупщик
  '/b2b-analytics', '/ai-sales', '/ai-assistant', '/kp-generator',  // роли seo / ceo
])

const hrefsIn = (text: string) => [...text.matchAll(/href: '([^']+)'/g)].map(m => m[1].split('?')[0])

// Меню владельца по контурам M-Glass · B2B · CEO + «Редкое» до перехода на направления (08.12).
const CONTOURS_BEFORE_0812 = [
  '/',
  '/accounting',
  '/accounting/shipments',
  '/accounting/upd',
  '/admin/access-check',
  '/admin/activity',
  '/admin/activity-log',
  '/admin/adoption',
  '/admin/agents',
  '/admin/ai-b2b-quote',
  // '/admin/ai-control-center' — слит с /admin/agents 08.12, адрес перенаправляет (app/admin/ai-control-center/page.tsx)
  '/admin/architecture',
  '/admin/archive',
  '/admin/avito-funnel',
  '/admin/b2b-access',
  '/admin/b2b-clients',
  '/admin/b2b-flow',
  '/admin/b2b-materials',
  '/admin/b2b-presentation',
  '/admin/b2b-rates',
  '/admin/b2b-services',
  '/admin/b2b-surcharges',
  '/admin/brigades',
  '/admin/cfo',
  '/admin/cutouts',
  '/admin/cutting-settings',
  '/admin/data-hub',
  '/admin/delivery-zones',
  '/admin/facet',
  '/admin/glass-prices',
  '/admin/hardware',
  '/admin/ideas',
  '/admin/infrastructure',
  '/admin/integrations',
  '/admin/loft-rates',
  '/admin/margin-audit',
  '/admin/materials',
  '/admin/mirror-frame-rates',
  '/admin/mirror-frames',
  '/admin/mirror-lighting',
  '/admin/mirror-pricing',
  '/admin/org',
  '/admin/owner',
  '/admin/owner-questionnaire',
  '/admin/owner-tasks',
  '/admin/pnl',
  '/admin/pricing-manual',
  '/admin/pricing-v2',
  '/admin/procurement',
  '/admin/product-line',
  '/admin/product-line/catalog',
  '/admin/quote-quality',
  '/admin/railing-rates',
  '/admin/referral-stats',
  '/admin/referrals',
  '/admin/roadmap',
  '/admin/route-sheet',
  '/admin/sales-control',
  '/admin/sandblast-cost',
  '/admin/security',
  '/admin/services',
  '/admin/settings',
  '/admin/shower-hardware',
  '/admin/shower-images',
  '/admin/supplier-catalog',
  '/admin/suppliers',
  '/admin/suppliers/eleganz',
  '/admin/users',
  '/admin/video-studio',
  '/admin/visualizer-pricing',
  '/ai-stats',
  '/ai/knowledge',
  '/amo-analysis',
  '/b2b-crm',
  '/b2b-crm/dynamics',
  '/b2b-crm/inquiries',
  '/b2b-crm/report',
  '/b2b-cutting',
  '/b2b-growth',
  '/b2b-invoices',
  '/b2b-orders',
  '/b2b-quotes',
  '/b2b-today',
  '/calculations',
  '/calculator/b2b',
  '/calculator/b2b-mglass',
  '/calculator/build',
  '/calculator/quick',
  '/calendar',
  '/ceo',
  '/ceo/sales',
  '/cfo',
  '/cfo/breakeven',
  '/cfo/cashflow',
  '/cfo/invoices',
  '/cfo/margins',
  '/cfo/model',
  '/cfo/order-economics',
  '/cfo/order-economics/retail',
  '/cfo/products',
  '/cfo/receivables',
  '/cfo/sales-ledger',
  '/cfo/unit',
  '/cfo/wednesday',
  '/clients',
  '/commercial',
  '/commercial/activity',
  '/commercial/churn',
  '/configurator',
  '/contracts',
  '/crm',
  '/crm/bot-test',
  '/crm/leads',
  '/deals',
  '/installations',
  '/inventory',
  '/kp',
  '/manager',
  '/marketing',
  '/marketing/agents',
  '/marketing/media-library',
  '/marketing/objects',
  '/marketing/promo',
  '/marketing/promo/guide',
  '/marketing/promo/pipeline',
  '/marketing/sites',
  '/marketing/traffic',
  '/marketing/video-factory',
  '/measure-calendar',
  '/measure-requests',
  '/measurer',
  '/measurer-cabinet',
  '/measurer-earnings',
  '/my-earnings',
  '/production-app',
  '/production-app/activity',
  '/production-app/board',
  '/production-app/buy',
  '/production-app/control',
  '/production-app/docs',
  '/production-app/earnings',
  '/production-app/guide',
  '/production-app/ideas',
  '/production-app/load',
  '/production-app/material',
  '/production-app/metrics',
  '/production-app/money',
  '/production-app/my-queue',
  '/production-app/no-marks',
  '/production-app/orders',
  '/production-app/problems',
  '/production-app/remnants',
  '/production-app/scan',
  '/production-app/shipping',
  '/production-app/shower-glass',
  '/production-app/tempering',
  '/production-app/voronezh',
  '/purchasing',
  '/sales',
  '/sales/dynamics',
  '/sales/managers',
  '/sales/margin',
  '/sales/objects',
  '/vladislav',
  '/vladislav/calls',
  '/vladislav/manager-stats',
  '/vladislav/tasks',
]

describe('меню по направлениям', () => {
  const all = new Set([...Object.values(CONTOURS).flatMap(itemsOf), ...RARE].map(i => i.href.split('?')[0]))

  it('ни один пункт старого меню режимов не потерялся', () => {
    const old = new Set([...hrefsIn(src('components/Sidebar.tsx')), ...hrefsIn(src('lib/nav/managerMenu.ts'))])
    expect(old.size).toBeGreaterThan(100)   // разбор исходника жив: пустой список «потерь» иначе ничего не доказывает
    const lost = [...old].filter(h => !all.has(h) && !NOT_OWNER_MENU.has(h) && !PRIVATE_OWNER_SHORTCUTS.has(h))
    expect(lost).toEqual([])
  })

  it('личные ссылки остаются отдельно от направлений и архива', () => {
    const sidebarHrefs = hrefsIn(src('components/Sidebar.tsx'))
    for (const href of PRIVATE_OWNER_SHORTCUTS) {
      expect(sidebarHrefs).toContain(href)
      expect(all.has(href)).toBe(false)
    }
  })

  it('ни один пункт меню по контурам не потерялся', () => {
    expect(CONTOURS_BEFORE_0812.filter(h => !all.has(h))).toEqual([])
  })

  it('восемь кнопок в два ряда, каждая — направление', () => {
    expect(CONTOUR_ROWS.map(r => r.length)).toEqual([4, 4])
    expect(new Set(CONTOUR_ROWS.flat())).toEqual(new Set(Object.keys(CONTOURS)))
  })

  it('прежние значения вкладки не принимаются за направление', () => {
    expect(isContour('sales')).toBe(true)
    expect(isContour('mglass')).toBe(false)
    expect(isContour('legacy')).toBe(false)
    expect(isContour('toString')).toBe(false)
    expect(isContour(null)).toBe(false)
  })

  it('адрес не повторяется ни внутри направления, ни между направлениями', () => {
    const hrefs = Object.values(CONTOURS).flatMap(itemsOf).map(i => i.href)
    expect(hrefs.filter((h, i) => hrefs.indexOf(h) !== i)).toEqual([])
  })

  it('«Архив» не дублирует пункты направлений', () => {
    const inContours = new Set(Object.values(CONTOURS).flatMap(itemsOf).map(i => i.href))
    expect(RARE.filter(i => inContours.has(i.href)).map(i => i.href)).toEqual([])
  })

  it('открытый адрес выбирает своё направление', () => {
    expect(contourFor('/b2b-quotes/15/kp', 'sales')).toBe('b2b')
    expect(contourFor('/cfo/cashflow', 'b2b')).toBe('money')
    expect(contourFor('/deal/77', 'b2b')).toBe('b2b')            // нет ни в одном — остаёмся
    expect(contourFor('/inventory', 'sales')).toBe('shop')
    expect(contourFor('/admin/glass-prices', 'sales')).toBe('settings')
    expect(contourFor('/measure-calendar', 'sales')).toBe('field')
    expect(contourFor('/admin/agents', 'sales')).toBe('ai')
    expect(contourFor('/marketing/traffic', 'sales')).toBe('marketing')
    expect(contourFor('/crm/inbox', 'b2b')).toBe('sales')
  })

  it('корень совпадает только сам с собой', () => {
    expect(matchLength('/', '/')).toBeGreaterThan(0)
    expect(matchLength('/deals', '/')).toBe(0)
    expect(matchLength('/cfo/products', '/cfo')).toBe(4)
  })
})

describe('разделы меню сворачиваются', () => {
  it('в коротких направлениях раскрыто всё', () => {
    expect(openGroups('/b2b-orders', 'b2b')).toEqual(groupBlocks(CONTOURS.b2b).map(b => b.label))
  })
  it('«Настройки» свёрнуты, кроме раздела открытой страницы', () => {
    expect(openGroups('/admin/users', 'settings')).toEqual(['Система'])
    expect(groupOf('/admin/facet', CONTOURS.settings)).toBe('Цены')   // пункт внутри подменю «Стекло»
  })
  it('«Расчёт для M-Glass» — в продажах розницы, не в B2B', () => {
    expect(contourFor('/calculator/b2b-mglass', 'b2b')).toBe('sales')
  })
})
