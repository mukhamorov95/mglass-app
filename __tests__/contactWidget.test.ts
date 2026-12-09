import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { parseLead } from '@/lib/configurator/leadPayload'

// Виджет — обычный скрипт из public/ без сборки; в Node он отдаёт чистые функции через module.exports.
const widget = createRequire(import.meta.url)('../public/w/contact.js') as {
  readConfig: (ds: Record<string, string | undefined>) => Record<string, string>
  pickUtm: (search: string) => Record<string, string>
  buildPayload: (o: Record<string, unknown>) => Record<string, unknown>
  phoneOk: (s: string) => boolean
}

describe('виджет связи public/w/contact.js', () => {
  it('настройки из data-атрибутов: по умолчанию заявка уходит в приложение, пустой endpoint — демо', () => {
    const cfg = widget.readConfig({ site: 'Zerkala!', phone: '+7 (900) 123-45-67', policy: '/politika-konfidencialnosti' })
    expect(cfg.site).toBe('zerkala')
    expect(cfg.phone).toBe('+79001234567')
    expect(cfg.endpoint).toBe('https://app.mglass.pro/api/configurator/lead')
    expect(cfg.mobile).toBe('bar')
    expect(widget.readConfig({ site: 'pro', endpoint: '' }).endpoint).toBe('')
  })

  it('чужие ссылки и мусор в атрибутах не попадают в разметку', () => {
    const cfg = widget.readConfig({ whatsapp: 'javascript:alert(1)', telegram: 'https://t.me/x" onclick="y', policy: 'http://evil', metrika: '12ab', color: 'red;}' })
    expect(cfg.whatsapp).toBe('')
    expect(cfg.telegram).toBe('')
    expect(cfg.policy).toBe('')
    expect(cfg.metrika).toBe('')
    expect(cfg.color).toBe('#111110')
  })

  it('фото приглашения: свой путь с точкой или https, без выхода из каталога и чужих схем', () => {
    expect(widget.readConfig({ inviteImage: '/w/img/zerkala-invite.jpg' }).inviteImage).toBe('/w/img/zerkala-invite.jpg')
    expect(widget.readConfig({ inviteImage: 'https://app.mglass.pro/w/img/a.jpg' }).inviteImage).toBe('https://app.mglass.pro/w/img/a.jpg')
    expect(widget.readConfig({ inviteImage: '/w/../secret.jpg' }).inviteImage).toBe('')
    expect(widget.readConfig({ inviteImage: 'javascript:alert(1)' }).inviteImage).toBe('')
    expect(widget.readConfig({ inviteImage: '/w/img/a.jpg" onerror="x' }).inviteImage).toBe('')
  })

  it('телефон: от 10 до 15 цифр', () => {
    expect(widget.phoneOk('8 900 123-45-67')).toBe(true)
    expect(widget.phoneOk('123-45-67')).toBe(false)
    expect(widget.phoneOk('1'.repeat(16))).toBe(false)
  })

  it('метки берутся только из белого списка', () => {
    expect(widget.pickUtm('?utm_source=yandex&utm_medium=cpc&yclid=42&evil=1')).toEqual({ utm_source: 'yandex', utm_medium: 'cpc', yclid: '42' })
  })

  it('тело заявки проходит приём /api/configurator/lead как «Перезвоните мне»', () => {
    const body = widget.buildPayload({
      phone: '+7 900 123-45-67', site: 'zerkala', href: 'https://www.mglass-zerkala.ru/zerkala-s-podsvetkoj',
      utm: { utm_source: 'yandex' }, clientId: '1791208139462536971', honeypot: '',
    })
    const r = parseLead(body)
    expect(r.kind).toBe('ok')
    if (r.kind !== 'ok') return
    expect(r.row.source).toBe('widget-zerkala')
    expect(r.row.context).toBe('https://www.mglass-zerkala.ru/zerkala-s-podsvetkoj')
    expect(r.row.comment).toContain('ClientID Метрики: 1791208139462536971')
    expect(r.row.comment).toContain('utm_source=yandex')
    expect(r.message.split('\n')[0]).toBe('📞 Просят перезвонить · zerkala')
  })

  it('скрытое поле заполнено — бот, заявки нет', () => {
    expect(parseLead(widget.buildPayload({ phone: '+7 900 123-45-67', site: 'zerkala', href: '', honeypot: 'x' }))).toEqual({ kind: 'bot' })
  })
})
