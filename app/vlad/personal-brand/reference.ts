import 'server-only'

export type BrandReference = {
  source: 'Instagram'
  title: string
  handle: string | null
  url: string
  embedUrl: string
  observation: string | null
  takeaway: string
}

// This content is supplied separately from the public repo. Not a NEXT_PUBLIC env var.
export function readBrandReference(raw: string | undefined): BrandReference | null {
  if (!raw) return null
  try {
    const candidate: unknown = JSON.parse(raw)
    if (!candidate || typeof candidate !== 'object') return null
    const { title, handle, url, observation, takeaway } = candidate as Record<string, unknown>
    if (typeof title !== 'string' || typeof url !== 'string' || typeof takeaway !== 'string') return null
    const name = title.trim()
    const username = typeof handle === 'string' && /^@[a-z0-9._]{1,30}$/i.test(handle.trim()) ? handle.trim() : null
    const watched = typeof observation === 'string' ? observation.trim() || null : null
    const idea = takeaway.trim()
    if (!name || name.length > 100 || (watched?.length ?? 0) > 500 || !idea || idea.length > 500) return null
    const input = new URL(url)
    const match = input.pathname.match(/^\/reel\/([A-Za-z0-9_-]{5,32})\/?$/)
    if (input.protocol !== 'https:' || !['instagram.com', 'www.instagram.com'].includes(input.hostname) ||
      input.username || input.password || input.port || !match) return null
    const reel = `https://www.instagram.com/reel/${match[1]}/`
    return { source: 'Instagram', title: name, handle: username, url: reel, embedUrl: `${reel}embed/`, observation: watched, takeaway: idea }
  } catch {
    return null
  }
}
