import { describe, expect, it } from 'vitest'
import { siteFromText, siteSourceLabel } from '@/lib/crm/siteSource'
import { fromWazzupIncoming } from '@/lib/crm/sources'

describe('сайт из готового текста кнопки', () => {
  it('находит домен в тексте кнопки', () => {
    expect(siteFromText('Здравствуйте! Пишу с сайта mglass-zerkala.ru, хочу рассчитать зеркало.')).toBe('mglass-zerkala.ru')
    expect(siteFromText('Добрый день! Пишу с сайта mglass.pro, интересует перегородка')).toBe('mglass.pro')
    expect(siteFromText('С сайта www.MGLASS.pro')).toBe('mglass.pro')
    expect(siteFromText('пишу с сайта: https://mglass.pro/dush')).toBe('mglass.pro')
  })
  it('без домена или без фразы — нет источника', () => {
    expect(siteFromText('Здравствуйте')).toBeNull()
    expect(siteFromText('Нашёл вас на сайте, сколько стоит?')).toBeNull()
    expect(siteFromText('с сайта')).toBeNull()
    expect(siteFromText(null)).toBeNull()
  })
  it('подпись источника', () => expect(siteSourceLabel('mglass.pro')).toBe('Сайт mglass.pro'))

  it('входящее Wazzup несёт сайт в meta', () => {
    const base = {
      id: 'u1', wazzup_message_id: 'w1', chat_id: '79151291277', chat_type: 'whatsapp', message_type: 'text',
      contact_name: null, attachments_json: [], raw_payload_json: null, received_at: null, created_at: '2026-12-08T10:00:00Z',
    }
    expect(fromWazzupIncoming({ ...base, text: 'Пишу с сайта mglass.pro' })!.activity.meta).toEqual({ message_type: 'text', site: 'mglass.pro' })
    expect(fromWazzupIncoming({ ...base, text: 'Привет' })!.activity.meta).toEqual({ message_type: 'text' })
  })
})
