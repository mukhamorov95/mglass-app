'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { OWNER_AGENTS, KIND_LABEL, missingLinks } from '@/lib/agents/registry'
import type { AgentCard } from '@/lib/agents/load'
import { STATE_STYLE } from './stateStyle'
import Automations from './Automations'

const filters = ['Все', 'Требуют внимания', 'Активность сегодня'] as const
const priority = { error: 0, stale: 1, unknown: 2, ok: 3, idle: 4, off: 5 }
const dateTime = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
})

export default function AgentsPage() {
  const [cards, setCards] = useState<Record<string, AgentCard>>({})
  const [updated, setUpdated] = useState<Date | null>(null)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<typeof filters[number]>('Все')
  const request = useRef<AbortController | null>(null)

  const load = useCallback(async () => {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    const timeout = setTimeout(() => controller.abort(), 25000)
    try {
      const res = await fetch('/api/admin/agents', { cache: 'no-store', signal: controller.signal })
      const data = await res.json()
      if (!res.ok || !data.ok || !Array.isArray(data.agents)) throw new Error()
      if (request.current !== controller) return
      setCards(Object.fromEntries((data.agents as AgentCard[]).map(c => [c.key, c])))
      setUpdated(new Date())
      setError(false)
    } catch {
      if (request.current === controller) setError(true)
    } finally {
      clearTimeout(timeout)
      if (request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
    const timer = setInterval(load, 60000)
    return () => {
      clearInterval(timer)
      request.current?.abort()
      request.current = null
    }
  }, [load])

  const rows = OWNER_AGENTS.map(def => {
    const card = cards[def.key]
    const state = card?.status.state ?? 'unknown'
    const gaps = missingLinks(def.formula)
    const matches = {
      'Все': true,
      'Требуют внимания': priority[state] < 3 || gaps.length > 0 || (card?.pending ?? 0) > 0,
      'Активность сегодня': card?.todayCount > 0 || !!card?.drafts || !!card?.ranToday,

    }
    return { def, card, state, gaps, matches }
  })
  const needle = query.trim().toLowerCase()
  const visible = rows.filter(({ def, matches }) => matches[filter] &&
    [def.name, def.role, KIND_LABEL[def.kind], def.key].join(' ').toLowerCase().includes(needle))
    .sort((a, b) => priority[a.state] - priority[b.state])

  return (
    <div className="min-h-screen bg-[#f6f7f8] text-slate-900">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">ИИ-агенты M-Glass</h1>
            <p className="mt-1 text-xs text-slate-600">{updated ? 'Данные на ' + dateTime.format(updated) + ' МСК' : error ? 'Статусы недоступны' : 'Загружаем статусы…'}</p>
          </div>
          <button onClick={load} disabled={busy} className="rounded-xl border bg-white px-4 py-3 text-sm disabled:opacity-60">{busy ? 'Обновляем…' : 'Обновить'}</button>
        </header>
        {error && <p role="alert" className="mt-3 rounded-xl bg-amber-100 p-3 text-sm">Не удалось обновить статусы. {updated ? 'Показаны последние полученные данные.' : 'Пока доступен только справочник.'}</p>}
        <nav aria-label="Фильтры агентов" className="my-4 flex flex-wrap gap-2">
          {filters.map(label => (
            <button key={label} aria-pressed={filter === label} disabled={!updated && label !== 'Все'}
              onClick={() => setFilter(label)}
              className="rounded-xl border bg-white px-3 py-3 text-sm aria-pressed:bg-slate-900 aria-pressed:text-white">
              {label} · {updated || label === 'Все' ? rows.filter(r => r.matches[label]).length : '—'}
            </button>
          ))}
        </nav>
        <div className="mb-4 flex flex-wrap items-center gap-4 text-sm">
          <input type="search" aria-label="Поиск по агентам CRM" placeholder="Поиск по имени или задаче" value={query} onChange={e => setQuery(e.target.value)}
            className="min-w-0 grow rounded-xl border bg-white px-4 py-3 text-base" />
          <a className="text-blue-700" href="#automations">Автоматизации ↓</a>
          <Link className="text-blue-700" href="/marketing/agents">Маркетинг →</Link>
        </div>
        <details className="mb-4 rounded-xl border bg-white px-4 text-sm">
          <summary className="cursor-pointer py-3 font-medium">В Codex · Авитолог и Видеомонтажёр</summary>
          <p className="pb-3">Откройте закреплённые чаты «Настроить интеграцию с Авито» и «монтаж видео и ИНСТАГРАМ». Их работа не входит в счётчики CRM.</p>
        </details>
        {!visible.length && <div className="py-8 text-center">Агенты не найдены. <button className="text-blue-700" onClick={() => { setQuery(''); setFilter('Все') }}>Сбросить фильтры</button></div>}
        <div className="mb-6 grid gap-3 md:grid-cols-2">
          {visible.map(({ def, card, state, gaps }) => (
            <Link key={def.key} href={`/admin/agents/${def.key}`} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-sm hover:border-slate-400 [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">{def.emoji} {def.name}</h2>
                {updated && <span className={`rounded-full px-2 py-1 text-xs ${STATE_STYLE[state].badge}`}>{state === 'idle' && def.key === 'ivan' ? 'Нет отправок сегодня' : state === 'ok' ? 'В норме' : state === 'stale' ? 'Нет свежего отчёта' : STATE_STYLE[state].label}</span>}
              </div>
              <p className="text-slate-600">{def.role}</p>
              <p className="text-xs text-slate-600">{KIND_LABEL[def.kind]} {def.writesOutside && state !== 'off' && <strong className="text-amber-800">{def.key === 'ivan' ? ' · Может писать клиентам' : ' · Пишет наружу'}</strong>}</p>
              {card && <>
                <p className={state === 'error' ? 'text-red-700' : 'text-slate-700'}>{card.status.reason}</p>
                 {card.pending !== undefined && <p className="font-semibold text-blue-800">{card.pending === null ? 'Очередь недоступна' : 'Ждут решения · ' + card.pending}</p>}
                {card.drafts !== undefined && <p>Черновиков сегодня · {card.drafts ?? 'нет данных'}</p>}
                {card.lastAction && def.key !== 'ivan' && <p className="line-clamp-2">Последнее действие · {card.lastAction}</p>}
                {card.plan && <p className="line-clamp-2">План · {card.plan}</p>}
                {card.nextRun && state !== 'off' && <p>По расписанию · {card.nextRun}</p>}
              </>}
              {gaps.length > 0 && <p className="text-red-700">Не заполнено · {gaps.map(g => ({ model: 'модель', instruction: 'инструкция', tools: 'инструменты', loop: 'цикл', memory: 'память', check: 'проверка' }[g])).join(', ')}</p>}
              <div className="mt-auto flex flex-wrap justify-between gap-2 border-t pt-3 text-xs">
                {card && def.cronJob && <span>{card.ranToday ? 'Запуск сегодня' : 'Сегодня нет успешного запуска'}</span>}
                {card && !def.cronJob && <span>{def.status === 'ivan' ? 'Ответов общего бота сегодня' : 'Записей сегодня'} · {card.todayCount}</span>}
                <span className="text-blue-700">Карточка и история →</span>
              </div>
            </Link>
          ))}
        </div>
        <div id="automations"><Automations /></div>
      </div>
    </div>
  )
}
