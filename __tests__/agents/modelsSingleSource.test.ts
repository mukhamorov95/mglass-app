import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { AI_MODELS, MODEL_IDS } from '@/lib/aiModels'

// Версия модели пишется только в lib/aiModels.ts. Строка 'claude-…' в роуте —
// значит, при смене поколения её забудут (так в июле 2026 и было: 30+ мест).
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(p)
  }
  return out
}

describe('модели — один источник', () => {
  it('в app/ и lib/ нет строк с id модели, кроме lib/aiModels.ts', () => {
    const offenders = [...walk('app'), ...walk('lib')]
      .filter(f => !f.endsWith(join('lib', 'aiModels.ts')))
      .filter(f => /['"`]claude-(opus|sonnet|haiku|fable)[a-z0-9.-]*['"`]/.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })

  it('у каждого уровня есть модель из списка', () => {
    const ids = Object.values(MODEL_IDS) as string[]
    for (const id of Object.values(AI_MODELS)) expect(id.startsWith('claude-')).toBe(true)
    expect(ids).toContain(AI_MODELS.fast)
  })
})
