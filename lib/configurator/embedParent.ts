// Куда виджет конструктора может слать сообщения: только нашим сайтам, а не «всем» ('*').
// Конфигурация клиента с телефоном не должна уходить чужой странице, которая встроила рамку.
// Список можно расширить переменной NEXT_PUBLIC_EMBED_PARENT_ORIGIN (через запятую).
const BUILT_IN = [
  'https://mglass.pro', 'https://www.mglass.pro',
  'https://xn----ftbdbaba0algeyatalsdfu8q7c.xn--p1ai', 'https://www.xn----ftbdbaba0algeyatalsdfu8q7c.xn--p1ai',
  'https://app.mglass.pro', 'http://localhost:3000', 'http://localhost:3100',
]

export function allowedParentOrigins(extra = process.env.NEXT_PUBLIC_EMBED_PARENT_ORIGIN): string[] {
  return [...BUILT_IN, ...(extra ?? '').split(',').map(s => s.trim()).filter(Boolean)]
}

// Origin родителя: ancestorOrigins (Chrome, Safari) или referrer. Чужой или неизвестный → null.
export function parentOrigin(ancestors: string[] | undefined, referrer: string, allowed = allowedParentOrigins()): string | null {
  const candidate = ancestors?.[0] ?? (() => { try { return referrer ? new URL(referrer).origin : null } catch { return null } })()
  return candidate && allowed.includes(candidate) ? candidate : null
}

export function postToParent(msg: unknown): void {
  if (typeof window === 'undefined' || window.parent === window) return
  const anc = (window.location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins
  const origin = parentOrigin(anc ? Array.from(anc) : undefined, document.referrer)
  if (!origin) return
  try { window.parent.postMessage(msg, origin) } catch { /* не во фрейме */ }
}
