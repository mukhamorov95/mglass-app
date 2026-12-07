// Показы и обращения по дням. Две шкалы намеренно: обращений в разы меньше просмотров,
// и на общей оси их линия легла бы по нулю — единственное, что по ней было бы видно,
// это что обращений мало. А смотрят сюда ради другого: совпадают ли всплески.

const W = 760
const H = 240
const PAD = { l: 34, r: 34, t: 14, b: 26 }

function niceMax(v: number) {
  if (v <= 5) return 5
  const p = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p
  return 10 * p
}

export function DailyChart({ days }: { days: { date: string; views: number; contacts: number }[] }) {
  const n = days.length
  if (!n) return null
  const maxV = niceMax(Math.max(1, ...days.map(d => d.views)))
  const maxC = niceMax(Math.max(1, ...days.map(d => d.contacts)))
  const innerW = W - PAD.l - PAD.r
  const innerH = H - PAD.t - PAD.b
  const step = innerW / n
  const barW = Math.max(1, Math.min(18, step * 0.62))
  const cx = (i: number) => PAD.l + step * (i + 0.5)
  const yV = (v: number) => PAD.t + innerH * (1 - v / maxV)
  const yC = (v: number) => PAD.t + innerH * (1 - v / maxC)
  const ticks = [0, 0.25, 0.5, 0.75, 1]
  // Подписи дат: на длинном периоде каждая вторая-третья, иначе они налезают друг на друга.
  const every = n <= 10 ? 1 : n <= 32 ? 3 : 7
  const line = days.map((d, i) => `${i ? 'L' : 'M'}${cx(i).toFixed(1)},${yC(d.contacts).toFixed(1)}`).join(' ')

  return (
    <figure className="m-0">
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#111110]/80">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: '#c9d8ea' }} />
          Показы (левая шкала)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 rounded" style={{ background: '#eb6834' }} />
          Обращения (правая шкала)
        </span>
      </div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[560px]" role="img" aria-label="Показы и обращения по дням">
          {ticks.map(f => {
            const y = PAD.t + innerH * (1 - f)
            return (
              <g key={f}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y} y2={y} stroke="#e4e4e0" strokeWidth={1} />
                <text x={PAD.l - 6} y={y + 4} textAnchor="end" fontSize={11} fill="#9a9a95">{Math.round(maxV * f)}</text>
                <text x={W - PAD.r + 6} y={y + 4} fontSize={11} fill="#eb6834">{Math.round(maxC * f)}</text>
              </g>
            )
          })}
          {days.map((d, i) => (
            <rect
              key={d.date}
              x={cx(i) - barW / 2}
              y={yV(d.views)}
              width={barW}
              height={Math.max(0, PAD.t + innerH - yV(d.views))}
              fill="#c9d8ea"
            >
              <title>{`${d.date}: показы ${d.views}, обращения ${d.contacts}`}</title>
            </rect>
          ))}
          <path d={line} fill="none" stroke="#eb6834" strokeWidth={1.8} strokeLinejoin="round" />
          {days.map((d, i) => d.contacts > 0 && (
            <circle key={d.date} cx={cx(i)} cy={yC(d.contacts)} r={2.6} fill="#eb6834" />
          ))}
          {days.map((d, i) => i % every === 0 && (
            <text key={d.date} x={cx(i)} y={H - 8} textAnchor="middle" fontSize={10} fill="#9a9a95">
              {`${d.date.slice(8, 10)}.${d.date.slice(5, 7)}`}
            </text>
          ))}
        </svg>
      </div>
    </figure>
  )
}
