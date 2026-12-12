import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/getRole'
import Studio from './Studio'
import ReelReference from './ReelReference'
import { readBrandReference } from './reference'

export const metadata: Metadata = {
  title: 'Личный бренд · MGlass',
}

const ideas = [
  {
    title: 'Что я проверяю до заказа стекла',
    start: '«Клиент видит душевую. Я первым делом смотрю вот сюда».',
    shot: 'На одном замере покажи, где проверяешь стену, зазор или ход двери и почему это важно.',
  },
  {
    title: 'Одна операция в цехе крупным планом',
    start: '«На готовом зеркале этот момент уже не увидишь».',
    shot: 'Покажи кромку до и после обработки. Скажи своими словами, по какому признаку принимаешь работу.',
  },
  {
    title: 'Как принимаю решение как владелец',
    start: '«Сегодня выбирал между двумя вариантами. Вот что перевесило».',
    shot: 'Возьми реальное решение из рабочего дня и объясни компромисс: срок, качество или удобство клиента.',
  },
] as const

export default async function PersonalBrandPage() {
  // A shared layout can be reused on navigation; protect this RSC payload too.
  const user = await getSessionUser()
  if (user?.email !== 'admin@mglass.ru') redirect('/')
  const references = [
    readBrandReference(process.env.PERSONAL_BRAND_REFERENCE_JSON),
    readBrandReference(process.env.PERSONAL_BRAND_SECOND_REFERENCE_JSON),
  ].filter((reference) => reference !== null)
  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 text-[#1c1c1e] sm:px-7 sm:py-9">
      <header>
        <p className="text-sm font-semibold text-[#51515b]">Влад · Личный продюсер</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">Личный бренд</h1>
        <p className="mt-2 max-w-prose text-base leading-6 text-[#51515b]">
          Что снять, какие кадры уже есть и что зрители хотят узнать дальше.
        </p>
      </header>

      <Studio>
        {references.map((reference) => (
          <ReelReference key={reference.url} reference={reference} />
        ))}

        <section
          aria-labelledby="brand-workflow-title"
          className="rounded-2xl border border-[#e5e5ea] bg-white p-5 sm:p-6"
        >
          <h2 id="brand-workflow-title" className="text-xl font-bold tracking-tight">
            Ты снимаешь, монтаж отдаёшь
          </h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-[#51515b]">
            <li>
              <strong className="text-[#1c1c1e]">Сними вертикально:</strong> одну фразу в лицо, действие и
              крупный план результата.
            </li>
            <li>
              <strong className="text-[#1c1c1e]">Передай исходники:</strong> пришли в чат видео или ссылку с
              доступом и скажи одной фразой, что зритель должен понять.
            </li>
            <li>
              <strong className="text-[#1c1c1e]">Посмотри черновик:</strong> проверь, что мысль понятна, а
              голос и манера остались твоими.
            </li>
          </ol>
        </section>

        <section aria-labelledby="brand-ideas-title">
          <h2 id="brand-ideas-title" className="mb-3 text-xl font-bold tracking-tight">
            Что снять дальше
          </h2>
          <ul className="grid gap-3 sm:grid-cols-3">
            {ideas.map(({ title, start, shot }) => (
              <li key={title} className="rounded-2xl border border-[#e5e5ea] bg-white p-4">
                <h3 className="font-bold leading-5">{title}</h3>
                <p className="mt-2 text-sm font-medium leading-5">{start}</p>
                <p className="mt-2 text-sm leading-5 text-[#51515b]">{shot}</p>
              </li>
            ))}
          </ul>
        </section>
      </Studio>
    </div>
  )
}
