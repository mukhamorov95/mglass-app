'use client'

import { useId, useState } from 'react'
import type { BrandReference } from './reference'

export default function ReelReference({ reference }: { reference: BrandReference }) {
  const titleId = useId()
  const [embedOpen, setEmbedOpen] = useState(false)

  return (
    <section aria-labelledby={titleId} className="rounded-2xl border border-[#e5e5ea] bg-white p-5 sm:p-6">
      <p className="text-xs font-semibold text-[#51515b]">Референс · {reference.source}{reference.handle ? ` · ${reference.handle}` : ''}</p>
      <h2 id={titleId} className="mt-1 text-xl font-bold tracking-tight">{reference.title}</h2>
      {reference.observation && (
        <p className="mt-1 max-w-prose text-sm leading-6 text-[#51515b]">{reference.observation}</p>
      )}
      <p className="mt-2 max-w-prose text-sm leading-6 text-[#51515b]">
        <strong className="text-[#1c1c1e]">Беру для себя:</strong> {reference.takeaway}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          aria-expanded={embedOpen}
          onClick={() => setEmbedOpen(open => !open)}
          className="min-h-11 rounded-xl bg-[#1c1c1e] px-4 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {embedOpen ? 'Свернуть плеер' : 'Загрузить плеер'}
        </button>
        <a
          href={reference.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center rounded-xl border border-[#c7c7cc] px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          Открыть в Instagram <span aria-hidden="true" className="ml-1">↗</span>
        </a>
      </div>
      {embedOpen && (
        <div className="mt-4">
          <p className="mb-2 text-sm leading-5 text-[#51515b]">
            Плеер загружается из Instagram. Если он не откроется, перейди к оригиналу по ссылке выше.
          </p>
          <iframe
            src={reference.embedUrl}
            title={`Рилс в Instagram: ${reference.title}`}
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            allowFullScreen
            className="mx-auto block aspect-[9/16] w-full max-w-[390px] rounded-xl border border-[#e5e5ea] bg-[#f7f7f9]"
          />
        </div>
      )}
    </section>
  )
}
