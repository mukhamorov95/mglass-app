import { serviceAsMe } from '@/lib/serviceAs'
import { DRAFT_STATUS, ownerCanDecide, SITE_LABEL, wordCount, type DraftStatus } from '@/lib/marketing/contentPipeline'
import { PHOTO_BUCKET } from '@/lib/marketing/photoJobs'
import { MarketingTabs, requireMarketing } from '../MarketingTabs'
import { DecideForm } from './DecideForm'

export const dynamic = 'force-dynamic'

type Topic = { id: string; site: string; product: string; title: string; query: string; questions: string[]; social_hook: string | null; priority: number; status: string; created_at: string }
type Draft = {
  id: string; site: string; title: string; slug: string; description: string | null; article_md: string
  faq: { q: string; a: string }[]; telegram_post: string | null; instagram_post: string | null; status: DraftStatus
  editor_note: string | null; legal_note: string | null; owner_note: string | null; created_at: string
}
type PhotoJob = { id: string; product: string | null; caption: string | null; removed: string | null; diff_pct: number | null; result_path: string | null; disk_path: string | null; status: string; note: string | null; done_at: string | null }

const fmt = (d: string | null) => (d ? new Date(d).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')
const daysAgoIso = (n: number) => new Date(Date.now() - n * 864e5).toISOString()
const card = 'rounded-xl border border-[#e4e4e0] bg-white p-4'

export default async function MarketingContentPage() {
  await requireMarketing()
  const db = await serviceAsMe()
  const [t, d, p] = await Promise.all([
    db.from('content_topics').select('id, site, product, title, query, questions, social_hook, priority, status, created_at')
      .in('status', ['new', 'taken']).order('priority', { ascending: false }).order('created_at').limit(40),
    db.from('content_drafts').select('id, site, title, slug, description, article_md, faq, telegram_post, instagram_post, status, editor_note, legal_note, owner_note, created_at')
      .order('created_at', { ascending: false }).limit(30),
    db.from('photo_edit_jobs').select('id, product, caption, removed, diff_pct, result_path, disk_path, status, note, done_at')
      .neq('status', 'taken').order('done_at', { ascending: false }).limit(24),
  ])
  const loadError = t.error?.message ?? d.error?.message ?? p.error?.message ?? null
  const topics = (t.data ?? []) as Topic[]
  const drafts = (d.data ?? []) as Draft[]
  const photos = (p.data ?? []) as PhotoJob[]

  const done = photos.filter(x => x.status === 'done' && x.result_path)
  const signed = done.length
    ? (await db.storage.from(PHOTO_BUCKET).createSignedUrls(done.map(x => x.result_path!), 3600)).data ?? []
    : []
  const urlByPath = new Map(signed.map(s => [s.path, s.signedUrl]))

  const waiting = drafts.filter(x => ownerCanDecide(x.status))
  const weekAgo = daysAgoIso(7)
  const lastWeek = drafts.filter(x => x.created_at >= weekAgo).length

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6">
      <MarketingTabs active="/marketing/content" sub="Темы → статьи → редактор → юрист → ваше «да». Наружу без вашего «да» ничего не уходит" />

      {loadError && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">Не загрузилось: {loadError}. Обновите страницу.</div>
      )}

      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <Stat label="Тем в очереди" value={topics.filter(x => x.status === 'new').length} />
        <Stat label="Статей за 7 дней" value={lastWeek} />
        <Stat label="Ждут вашего решения" value={waiting.length} />
        <Stat label="Фото обработано" value={done.length} />
      </div>

      <section className="mb-8">
        <h2 className="mb-3 text-lg font-semibold">Статьи</h2>
        {drafts.length === 0 && <p className="text-sm text-[#9a9a95]">Пока нет. Автор пишет дважды в день по темам из очереди ниже.</p>}
        <div className="grid gap-3">
          {drafts.map(x => (
            <article key={x.id} className={card}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold">{x.title}</h3>
                <span className="text-xs text-[#9a9a95]">{SITE_LABEL[x.site] ?? x.site} · {fmt(x.created_at)} · {wordCount(x.article_md)} слов</span>
              </div>
              <p className="mt-1 text-sm">
                <b>{DRAFT_STATUS[x.status]?.label ?? x.status}</b>
                <span className="text-[#9a9a95]"> — {DRAFT_STATUS[x.status]?.who}</span>
              </p>
              {x.legal_note && <p className="mt-1 whitespace-pre-line text-sm text-[#5c5c57]">Юрист: {x.legal_note}</p>}
              {x.editor_note && <p className="mt-1 whitespace-pre-line text-xs text-[#9a9a95]">Редактор: {x.editor_note}</p>}
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-[#5c5c57]">Читать статью и посты</summary>
                {x.description && <p className="mt-2 text-sm italic">{x.description}</p>}
                <pre className="mt-2 whitespace-pre-wrap font-sans text-sm leading-relaxed">{x.article_md}</pre>
                {x.faq?.length > 0 && (
                  <div className="mt-3">
                    <p className="text-sm font-medium">Вопросы и ответы</p>
                    {x.faq.map((f, i) => <p key={i} className="mt-1 text-sm"><b>{f.q}</b> {f.a}</p>)}
                  </div>
                )}
                {x.telegram_post && <Post title="Telegram" text={x.telegram_post} />}
                {x.instagram_post && <Post title="Instagram" text={x.instagram_post} />}
              </details>
              {ownerCanDecide(x.status) && <DecideForm id={x.id} />}
              {x.owner_note && <p className="mt-1 text-xs text-[#9a9a95]">Ваш комментарий: {x.owner_note}</p>}
            </article>
          ))}
        </div>
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-lg font-semibold">Очередь тем (SEO и ответы ИИ)</h2>
        {topics.length === 0 && <p className="text-sm text-[#9a9a95]">Пусто. Искатель тем пополняет очередь по понедельникам и четвергам.</p>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-[#9a9a95]">
              <tr><th className="py-2 pr-3 font-medium">Тема</th><th className="py-2 pr-3 font-medium">Запрос</th><th className="py-2 pr-3 font-medium">Сайт</th><th className="py-2 font-medium">Приоритет</th></tr>
            </thead>
            <tbody>
              {topics.map(x => (
                <tr key={x.id} className="border-t border-[#e4e4e0] align-top">
                  <td className="py-2 pr-3">{x.title}{x.status === 'taken' && <span className="text-xs text-[#9a9a95]"> · пишется</span>}
                    {x.questions?.length > 0 && <div className="text-xs text-[#9a9a95]">ИИ спрашивают: {x.questions.slice(0, 2).join(' · ')}</div>}
                  </td>
                  <td className="py-2 pr-3">{x.query}</td>
                  <td className="py-2 pr-3">{SITE_LABEL[x.site] ?? x.site}</td>
                  <td className="py-2 tabular-nums">{x.priority}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Обработанные фото</h2>
        {photos.length === 0 && <p className="text-sm text-[#9a9a95]">Пока нет. Фоторедактор берёт по 3 кадра в день из архива «Монтажей».</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          {photos.map(x => (
            <figure key={x.id} className={card}>
              {x.result_path && urlByPath.get(x.result_path)
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={urlByPath.get(x.result_path) ?? undefined} alt={x.caption ?? ''} className="aspect-[3/4] w-full rounded-lg object-cover" />
                : <div className="flex aspect-[3/4] items-center justify-center rounded-lg bg-[#f4f4f1] text-xs text-[#9a9a95]">{x.status === 'rejected' ? 'отбракован' : 'нет файла'}</div>}
              <figcaption className="mt-2 text-xs">
                <p>{x.caption ?? x.note}</p>
                {x.removed && <p className="text-[#9a9a95]">Убрано: {x.removed}</p>}
                <p className="text-[#9a9a95]">{x.product} · {fmt(x.done_at)}{x.diff_pct != null ? ` · изменено ${x.diff_pct}%` : ''}{x.disk_path ? ' · на Диске' : ''}</p>
              </figcaption>
            </figure>
          ))}
        </div>
      </section>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className={card}>
      <p className="text-xs text-[#9a9a95]">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  )
}

function Post({ title, text }: { title: string; text: string }) {
  return (
    <div className="mt-3 rounded-lg bg-[#f4f4f1] p-3">
      <p className="text-xs font-medium text-[#5c5c57]">{title}</p>
      <pre className="mt-1 whitespace-pre-wrap font-sans text-sm">{text}</pre>
    </div>
  )
}
