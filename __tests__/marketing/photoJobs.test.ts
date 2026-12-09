import { describe, it, expect } from 'vitest'
import { diskPathFor, isSafeImageUrl, parsePhotoResult, processedFileName, siteForProduct, storagePathFor } from '@/lib/marketing/photoJobs'
import { ownerCanDecide, wordCount } from '@/lib/marketing/contentPipeline'

const T = '0f8c2a6e-1b2c-4d3e-8f90-123456789abc'

describe('фоторедактор: билеты и приём кадра', () => {
  it('сайт и имя файла по изделию', () => {
    expect(siteForProduct('зеркало')).toBe('zerkala')
    expect(siteForProduct('ограждение')).toBe('peregorodki')
    expect(siteForProduct('душевая')).toBe('pro')
    expect(processedFileName('душевая', 16142)).toBe('dushevaya-16142.jpg')
    expect(storagePathFor('зеркало', 15890)).toBe('zerkala/zerkalo-15890.jpg')
    expect(diskPathFor('душевая', 1)).toBe('disk:/Маркетинг/Фото для сайтов — обработанные/mglass.pro/dushevaya-1.jpg')
  })

  it('сервер скачивает только https по доменному имени', () => {
    expect(isSafeImageUrl('https://cdn.higgsfield.ai/x/result.png')).toBe(true)
    expect(isSafeImageUrl('http://cdn.higgsfield.ai/x.png')).toBe(false)
    expect(isSafeImageUrl('https://169.254.169.254/latest')).toBe(false)
    expect(isSafeImageUrl('https://localhost/x')).toBe(false)
    expect(isSafeImageUrl('https://[::1]/x')).toBe(false)
    expect(isSafeImageUrl('https://cdn.example.com:8443/x')).toBe(false)
    expect(isSafeImageUrl('https://user:pw@cdn.example.com/x')).toBe(false)
  })

  it('разбор результата', () => {
    expect(parsePhotoResult({ ticket: 'x', verdict: 'ok' })).toMatch(/билет/)
    expect(parsePhotoResult({ ticket: T, verdict: 'reject' })).toMatch(/причина/)
    expect(parsePhotoResult({ ticket: T, verdict: 'reject', note: 'лицо в отражении' })).toEqual({ ticket: T, verdict: 'reject', note: 'лицо в отражении' })
    expect(parsePhotoResult({ ticket: T, verdict: 'ok', image_url: 'https://a.b/c.png', caption: '', alt: 'x' })).toMatch(/caption/)
    const ok = parsePhotoResult({ ticket: T, verdict: 'ok', image_url: 'https://a.b/c.png', caption: 'Душевая', alt: 'Душевая', diff_pct: 1.2 })
    expect(ok).toMatchObject({ verdict: 'ok', diff_pct: 1.2, removed: '' })
  })
})

describe('контент-конвейер', () => {
  it('владелец решает только после «можно» юриста', () => {
    expect(ownerCanDecide('legal_ok')).toBe(true)
    for (const s of ['draft', 'edited', 'legal_block', 'owner_ok', 'rejected', 'published'] as const) expect(ownerCanDecide(s)).toBe(false)
  })
  it('счёт слов без разметки', () => {
    expect(wordCount('# Заголовок\n\n**Раз** два — три')).toBe(4)
  })
})
