import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { AGENTS, missingLinks } from '@/lib/agents/registry'

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string; schedule: string }[] }

describe('реестр агентов', () => {
  it('ключи уникальны', () => {
    const keys = AGENTS.map(a => a.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('у каждого своя функция — описания не повторяются', () => {
    const roles = AGENTS.map(a => a.role.toLowerCase().trim())
    expect(new Set(roles).size).toBe(roles.length)
  })

  it('файл инструкции существует', () => {
    const missing = AGENTS
      .map(a => a.formula.instruction.split(/[\s—+]/)[0])
      .filter(p => /^(app|lib|ai|\.claude)\//.test(p))
      .filter(p => !existsSync(p))
    expect(missing).toEqual([])
  })

  it('расписание совпадает с vercel.json', () => {
    for (const a of AGENTS.filter(x => x.cronPath)) {
      const inVercel = vercel.crons.filter(c => c.path === a.cronPath).map(c => c.schedule).sort()
      expect({ key: a.key, crons: inVercel }).toEqual({ key: a.key, crons: [...(a.crons ?? [])].sort() })
    }
  })

  it('у каждого крона agent-* есть агент в реестре — иначе он невидим на экране', () => {
    const paths = new Set(AGENTS.map(a => a.cronPath))
    const orphan = vercel.crons.map(c => c.path).filter(p => p.startsWith('/api/cron/agent-') && !paths.has(p))
    expect(orphan).toEqual([])
  })

  it('у каждого агента Claude Code есть файл в .claude/agents, и наоборот', () => {
    const files = readdirSync('.claude/agents').filter(f => f.endsWith('.md')).map(f => f.replace(/\.md$/, '')).sort()
    const reg = AGENTS.filter(a => a.kind === 'claude-code').map(a => a.key).sort()
    expect(reg).toEqual(files)
  })

  it('фоновые агенты без пропущенных звеньев (кроме модели, где считает код)', () => {
    const bad = AGENTS.filter(a => a.kind === 'background').filter(a => missingLinks(a.formula).length)
    expect(bad.map(a => a.key)).toEqual([])
  })

  it('пишет наружу только Иван и публикатор', () => {
    expect(AGENTS.filter(a => a.writesOutside).map(a => a.key).sort()).toEqual(['ivan', 'marketing-publisher'])
  })
})
