import { expect, it } from 'vitest'
import { parseInquiry } from '@/lib/b2b/yandexMail'

it('keeps the same ID on re-import and ignores automated mail', async () => {
  const mail = Buffer.from('From: Test <test@example.org>\r\nMessage-ID: <123@test>\r\nSubject: project.dxf\r\n\r\nPlease quote')
  const item = await parseInquiry(mail, '1')
  expect(item?.request).toContain('Please quote')
  expect(await parseInquiry(mail, '2')).toEqual(item)
  expect(await parseInquiry(Buffer.from('Auto-Submitted: auto-replied\r\n' + mail), '3')).toBeNull()
})
