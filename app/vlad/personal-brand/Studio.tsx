'use client'

import ForgotPin from '@/components/vlad/ForgotPin'

import { useState, useEffect, type ReactNode } from 'react'
import {
  accounts,
  counters,
  crew,
  draft,
  formats,
  parseCard,
  safeLink,
  shots,
  speech,
  stages,
  talking,
  type Card,
} from './model'

const endpoint = '/api/vlad/personal-brand'
const tabs = ['В работе', 'Объекты', 'Форматы', 'Публикации', 'Референсы', 'Архив']
const input =
  'mt-1 w-full min-w-0 rounded-xl border border-[#d8dce2] bg-white p-3 text-base font-normal text-[#202327] focus:border-[#107365] focus:outline-none focus:ring-2 focus:ring-[#ace8d6]'
const button =
  'min-h-11 rounded-xl bg-[#1c1c1e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#34413e] disabled:opacity-50'
const light =
  'min-h-11 rounded-xl border border-[#dcdfe2] bg-white px-3 py-2 text-sm font-semibold text-[#25272b] hover:bg-[#eff5f3]'
const panel = 'min-w-0 rounded-2xl border border-[#e2e4e6] bg-white p-4 sm:p-5'
const tools = 'flex flex-wrap items-center gap-2'
const muted = 'text-sm leading-5 text-[#596068]'
function LinkOut({ url, children }: { url: string; children: ReactNode }) {
  const valid = safeLink(url)
  return valid ? (
    <a
      className="font-semibold text-[#116658] underline underline-offset-4"
      href={valid}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children} ↗
    </a>
  ) : null
}
function Copy({ text, label }: { text: string; label: string }) {
  const [msg, show] = useState('')
  return (
    <button
      type="button"
      className={light}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          show('Скопировано')
        } catch {
          show('Выделите текст вручную')
        }
        setTimeout(() => show(''), 2200)
      }}
    >
      {msg || label}
    </button>
  )
}
function Summary({ card }: { card: Card }) {
  const stats = counters.flatMap((name, i) =>
    card.metrics[i] === null ? [] : [name + ' ' + card.metrics[i]?.toLocaleString('ru-RU')],
  )
  return (
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-[#126356]">
      {stats.length ? stats.map((x) => <span key={x}>{x}</span>) : 'Статистика пока не внесена'}
    </div>
  )
}
function Edit({
  initial,
  close,
  save,
}: {
  initial: Card
  close: () => void
  save: (c: Card) => Promise<void>
}) {
  const [c, set] = useState(initial)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const patch = (change: Partial<Card>) => set((prev) => ({ ...prev, ...change }))
  const field = (
    key: 'title' | 'start' | 'plan' | 'caption' | 'source' | 'url' | 'note',
    name: string,
    rows = 1,
  ) => (
    <label className="block text-sm font-semibold">
      {name}
      {rows === 1 ? (
        <input
          className={input}
          value={c[key]}
          type={key === 'title' ? 'text' : 'url'}
          maxLength={key === 'title' ? 150 : 2000}
          required={key === 'title'}
          onChange={(e) => patch({ [key]: e.target.value })}
        />
      ) : (
        <textarea
          value={c[key]}
          className={input}
          rows={rows}
          maxLength={6000}
          onChange={(e) => patch({ [key]: e.target.value })}
        />
      )}
    </label>
  )
  const spoken = c.format === talking.title
  const task = crew(c.ready)
  const missing = shots.filter((f) => !c.ready.includes(f))
  const cancel = () => {
    if (JSON.stringify(c) === JSON.stringify(initial) || window.confirm('Закрыть без сохранения изменений?'))
      close()
  }
  return (
    <form
      className={panel}
      onSubmit={async (e) => {
        e.preventDefault()
        if (!parseCard(c)) {
          warn(
            'Проверьте название, ссылки и целые показатели. Подойдут ссылки на Яндекс Диск, Instagram, YouTube и MGlass.',
          )
          return
        }
        warn('')
        try {
          wait(true)
          await save(c)
        } catch (e) {
          warn(e instanceof Error ? e.message : 'Не удалось сохранить')
          wait(false)
        }
      }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-bold">{initial.id ? 'Карточка выпуска' : 'Новый выпуск'}</h2>
          <button className={light} type="button" onClick={cancel}>
            Закрыть
          </button>
        </div>
        {field('title', 'Тема или название объекта')}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm font-semibold">
            Этап
            <select
              className={input}
              value={c.stage}
              onChange={(e) => patch({ stage: e.target.value as Card['stage'] })}
            >
              {stages.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold">
            Где выйдет
            <select
              className={input}
              value={c.account}
              onChange={(e) => patch({ account: e.target.value as Card['account'] })}
            >
              {accounts.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold">
            Формат
            <select
              className={input}
              value={c.format}
              onChange={(e) => {
                const next = formats[e.target.selectedIndex]
                const old = formats.find((x) => x.title === c.format)
                patch({
                  format: next.title,
                  ...(old?.start === c.start && old?.plan === c.plan
                    ? { start: next.start, plan: next.plan }
                    : {}),
                })
              }}
            >
              {formats.map((x) => (
                <option key={x.title}>{x.title}</option>
              ))}
            </select>
          </label>
        </div>
        {field('source', spoken ? 'Ссылка на пример или источник' : 'Папка на Диске или статья')}
        {c.source && <LinkOut url={c.source}>Открыть источник</LinkOut>}
        {c.format === formats[0].title && (
          <section className="space-y-3 rounded-xl bg-[#eff6f4] p-4">
            <h3 className="font-semibold">Что снято · {c.ready.length} из 5</h3>
            <div className={tools}>
              {shots.map((x) => (
                <label key={x} className={light}>
                  <input
                    type="checkbox"
                    className="mr-2 accent-[#14695c]"
                    checked={c.ready.includes(x)}
                    onChange={(e) =>
                      patch({ ready: e.target.checked ? [...c.ready, x] : c.ready.filter((y) => y !== x) })
                    }
                  />
                  {x}
                </label>
              ))}
            </div>
            <p className={muted}>
              {missing.length
                ? 'Не хватает — ' + missing.join(', ')
                : 'Все этапы отмечены. Проверьте ракурс и разрешение на показ.'}
            </p>
            {task && (
              <>
                <p className="whitespace-pre-line text-sm">{task}</p>
                <Copy text={task} label="Скопировать задание бригаде" />
              </>
            )}
            {missing.includes('Чертёж') && (
              <p className={muted}>
                У конструктора запросить фрагмент чертежа этого заказа без адреса, ФИО и контактов.
              </p>
            )}
          </section>
        )}
        {field('start', 'Первая фраза', 2)}
        {spoken && (
          <p className={muted}>
            Расскажи одному знакомому. Замени подсказки ниже своей речью, а кадры и паузы оставь в заметках.
          </p>
        )}
        {field('plan', spoken ? 'Продолжение для записи' : 'Кадры и текст для монтажа', spoken ? 10 : 5)}
        {spoken && speech(c) && c.plan !== talking.plan && (
          <details className="rounded-xl bg-[#eff5f3] p-4">
            <summary className="cursor-pointer font-semibold">Читать в кадре</summary>
            <p className="my-4 whitespace-pre-line break-words text-xl leading-8">{speech(c)}</p>
            <Copy label="Скопировать речь" text={speech(c)} />
          </details>
        )}
        <Copy
          label="Скопировать план"
          text={[c.title, c.start, c.plan, c.source].filter(Boolean).join('\n\n')}
        />
        {field('caption', 'Моё описание', 4)}
        {c.caption && <Copy label="Скопировать описание" text={c.caption} />}
        {field('url', 'Ссылка на публикацию')}
        <details open={c.stage === 'Опубликовано'}>
          <summary className="cursor-pointer font-semibold">Результаты</summary>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {counters.map((x, i) => (
              <label className="text-sm" key={x}>
                {x}
                <input
                  className={input}
                  type="number"
                  min="0"
                  step="1"
                  placeholder="Нет данных"
                  value={c.metrics[i] ?? ''}
                  onChange={(e) =>
                    patch({
                      metrics: c.metrics.map((v, j) =>
                        j === i ? (e.target.value === '' ? null : Number(e.target.value)) : v,
                      ),
                    })
                  }
                />
              </label>
            ))}
          </div>
        </details>
        {field('note', spoken ? 'Кадры, паузы, источники и результаты' : 'Когда сняли статистику, что спросили и что проверить', spoken ? 7 : 3)}
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        <div className={tools}>
          <button className={button}>{busy ? 'Сохраняю…' : 'Сохранить'}</button>
          <button type="button" className={light} onClick={cancel}>
            Отмена
          </button>
          <span className={muted}>Только в личной базе. Ничего не публикуется.</span>
        </div>
      </fieldset>
    </form>
  )
}

function pageFor(c: Card) {
  return c.stage === 'Опубликовано' ? 3 : c.stage === 'Архив' ? 5 : 0
}
export default function Studio({ children }: { children: ReactNode }) {
  const [tab, go] = useState(0)
  const [cards, fill] = useState<Card[]>([])
  const [editing, edit] = useState<Card | null>(null)
  const [locked, lock] = useState(false)
  const [pending, wait] = useState(true)
  const [error, warn] = useState('')
  const [filter, search] = useState('')
  const [saved, notice] = useState('')
  async function load(signal?: AbortSignal) {
    try {
      const r = await fetch(endpoint, { cache: 'no-store', signal })
      if (r.status === 401) {
        lock(true)
        return
      }
      if (!r.ok) throw Error()
      const data = await r.json()
      warn('')
      fill(data.cards)
      lock(false)
    } catch {
      if (!signal?.aborted) warn('Не удалось прочитать личные карточки.')
    } finally {
      if (!signal?.aborted) wait(false)
    }
  }
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => void load(controller.signal), 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [])
  async function unlock(pin: string) {
    wait(true)
    warn('')
    try {
      const r = await fetch('/api/vlad/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      })
      if (!r.ok) {
        warn((await r.json().catch(() => null))?.error || 'Не удалось открыть карточки.')
        return
      }
      await load()
    } catch {
      warn('Проверьте соединение и повторите.')
    } finally {
      wait(false)
    }
  }
  async function save(c: Card) {
    const r = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(c),
    })
    if (r.status === 401)
      throw Error('Сессия истекла. Откройте раздел «Влад» в другой вкладке, введите ПИН и сохраните ещё раз.')
    const data = await r.json()
    if (!r.ok) throw Error(data.error || 'Не удалось сохранить')
    fill((prev) => [data.card, ...prev.filter((x) => x.id !== data.card.id)])
    notice('Сохранено в личной базе')
    search('')
    go(pageFor(data.card))
    edit(null)
  }
  function open(c: Card | null) {
    notice('')
    edit(c)
    document.getElementById('producer')?.scrollIntoView({ block: 'start' })
  }
  const visible = cards.filter(
    (c) =>
      (tab === 1 ? c.format === formats[0].title && c.stage !== 'Архив' : pageFor(c) === tab) &&
      [c.title, c.account, c.format, c.stage, c.start, c.note]
        .join(' ')
        .toLowerCase()
        .includes(filter.toLowerCase().trim()),
  )
  const gate = (
    <div className={panel}>
      {pending ? (
        <p role="status">Открываю личную базу…</p>
      ) : locked ? (
        <>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void unlock(String(new FormData(e.currentTarget).get('pin')))
            e.currentTarget.reset()
          }}
        >
          <h2 className="font-bold">Личные карточки</h2>
          <p className="my-2 text-sm text-[#51515b]">
            Для доступа к объектам, описаниям и цифрам введите ПИН раздела «Влад».
          </p>
          <div className={tools}>
            <input
              className="min-h-11 w-36 rounded-xl border border-[#c7c7cc] px-3"
              type="password"
              aria-label="ПИН"
              inputMode="numeric"
              name="pin"
              autoComplete="off"
              placeholder="ПИН"
              required
            />
            <button className={button}>Открыть</button>
          </div>
        </form>
        <ForgotPin />
        </>
      ) : (
        <button className={light} onClick={() => void load()}>
          Повторить
        </button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-red-700">
          {error}
        </p>
      )}
    </div>
  )
  const unavailable = locked || pending || !!error
  if (editing)
    return (
      <div id="producer" className="scroll-mt-20">
        <Edit initial={editing} close={() => open(null)} save={save} />
      </div>
    )
  return (
    <div id="producer" className="scroll-mt-20 space-y-4">
      <nav aria-label="Личный продюсер" className="flex flex-wrap gap-1 rounded-2xl bg-[#e8e9ec] p-1.5">
        {tabs.map((name, i) => (
          <button
            key={name}
            onClick={() => {
              go(i)
              search('')
              notice('')
            }}
            aria-pressed={i === tab}
            className={
              'min-h-10 grow rounded-xl px-2.5 text-sm font-semibold ' +
              (tab === i ? 'bg-white text-black shadow-sm' : 'text-[#535864] hover:bg-white/60')
            }
          >
            {name}
          </button>
        ))}
      </nav>
      <div hidden={tab !== 4}>
        <div className="space-y-4">{children}</div>
      </div>
      {tab === 2 && (
        <div className="grid gap-3 md:grid-cols-2">
          {formats.map((f, i) => (
            <article key={f.title} className={panel}>
              <h3 className="text-lg font-bold">{f.title}</h3>
              <p className="mt-2 font-medium">«{f.start}»</p>
              <p className="my-3 whitespace-pre-line text-sm leading-6 text-[#51515b]">{f.plan}</p>
              <button className={light} onClick={() => (unavailable ? go(0) : open(draft(i)))}>
                {unavailable ? 'Открыть личные карточки' : 'Создать по формату'}
              </button>
            </article>
          ))}
        </div>
      )}
      {tab !== 4 &&
        tab !== 2 &&
        (unavailable ? (
          gate
        ) : (
          <>
            {(tab === 0 || tab === 1) && (
              <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#173632] p-5 text-white sm:p-6">
                <div className="max-w-lg">
                  <p className="text-xs font-bold uppercase tracking-widest text-[#9de8d0]">
                    {tab === 0 ? 'Личный продюсер' : 'До и после'}
                  </p>
                  <h2 className="my-1 text-xl font-bold">
                    {tab === 0 ? 'От первой фразы до публикации' : 'Один объект, пять этапов'}
                  </h2>
                  <p className="text-sm leading-6 text-[#e2f1ee]">
                    {tab === 0
                      ? 'Сохрани мысль, добавь исходники и передай план в монтаж. Текст можно дописать позже.'
                      : 'Отметь готовые кадры. Задание бригаде обновится автоматически.'}
                  </p>
                </div>
                <button
                  className="min-h-11 rounded-xl bg-[#a2f1d5] px-4 font-bold text-[#132923]"
                  onClick={() => open(draft(tab === 1 ? 0 : 1))}
                >
                  {tab === 1 ? '+ Объект' : '+ Выпуск'}
                </button>
              </section>
            )}
            {tab === 3 && (
              <p className={muted}>
                Соавторство считаем один раз. Пустое поле означает, что данных пока нет. Сравнивай выпуски
                одного возраста.
              </p>
            )}
            <div className={tools}>
              <input
                type="search"
                className={input + ' flex-1'}
                placeholder="Поиск по теме, этапу или аккаунту"
                aria-label="Поиск выпусков"
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
              <button
                className={light}
                onClick={() => {
                  notice('')
                  wait(true)
                  void load()
                }}
              >
                Обновить
              </button>
            </div>
            {saved && (
              <p role="status" className="text-sm text-[#14695c]">
                {saved}
              </p>
            )}
            {visible.length === 0 && (
              <p className={panel}>{filter ? 'Совпадений нет.' : 'Здесь пока нет выпусков.'}</p>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {visible.map((c) => (
                <article key={c.id} className={panel + ' flex flex-col gap-3 break-words'}>
                  <div className={tools}>
                    <span className="rounded-full bg-[#def5ed] px-2.5 py-1 text-xs font-semibold text-[#135c4f]">
                      {c.stage}
                    </span>
                    <span className={muted}>
                      {c.account} · {c.format}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold leading-6">{c.title}</h3>
                  {c.start && <p className="text-sm leading-6">{c.start}</p>}
                  {c.stage === 'Опубликовано' ? (
                    <Summary card={c} />
                  ) : (
                    c.format === formats[0].title && (
                      <div className={tools}>
                        {shots.map((x) => (
                          <span
                            className={
                              'text-xs font-medium ' +
                              (c.ready.includes(x) ? 'text-[#116658]' : 'text-[#656570]')
                            }
                            key={x}
                          >
                            {c.ready.includes(x) ? '✓' : '○'} {x}
                          </span>
                        ))}
                      </div>
                    )
                  )}
                  {c.note && <p className={muted + ' whitespace-pre-line'}>{c.note}</p>}
                  <div className={tools + ' mt-auto pt-2 text-sm'}>
                    <button className={light} onClick={() => open(c)}>
                      Карточка
                    </button>
                    <LinkOut url={c.source}>Материалы</LinkOut>
                    <LinkOut url={c.url}>Публикация</LinkOut>
                    {c.caption && <Copy label="Скопировать описание" text={c.caption} />}
                  </div>
                </article>
              ))}
            </div>
          </>
        ))}
    </div>
  )
}
