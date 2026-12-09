'use client'

import { useMemo } from 'react'
import { buildFromModel, type Assembly, type HardwareChoice, type MDims, type MVariant } from '@/components/configurator/scene/assembly'
import type { MModel } from '@/lib/configurator/arrangement'

// «Монтажная схема» рядом с 3D — как лист конструктора в заказе 0245: вид спереди с
// размерами стёкол, план сверху с открыванием двери, номера стёкол и состав фурнитуры.
// Рисуется из той же геометрии, что 3D и цена (buildFromModel), поэтому работает для
// любой модели: прямой, угловой, распашной, раздвижной, стационарной.

type Seg = { n: number; role: string; a: [number, number]; b: [number, number]; w: number }

const MM = 1000
const r = (v: number) => Math.round(v * MM)
const dirOf = (rotY: number): [number, number] => [Math.cos(rotY), -Math.sin(rotY)]

const HW_LABEL: Record<string, string> = {
  balge: 'Петля', dessau: 'Петля', sd210: 'Ручка-скоба', kupe: 'Ручка-купе', roller: 'Ролик',
  kp006: 'Держатель (стекло)', kp002: 'Крепление к стене', kp001: 'Угловое крепление', connector: 'Соединитель трубы',
}
const ROLE_LABEL: Record<string, string> = { fixed: 'Неподвижное стекло', door: 'Дверь', return: 'Боковое стекло' }

export function schemeData(a: Assembly, handleShape?: string) {
  // Нумерация как на листе конструктора: слева направо по плану.
  const segs: Seg[] = a.glass.map(g => {
    const d = dirOf(g.rotY), L = g.size[0] / 2
    return { n: 0, role: g.role, a: [g.pos[0] - d[0] * L, g.pos[2] - d[1] * L], b: [g.pos[0] + d[0] * L, g.pos[2] + d[1] * L], w: g.size[0] }
  })
  const order = segs.map((s, i) => ({ i, x: Math.min(s.a[0], s.b[0]) })).sort((p, q) => p.x - q.x)
  order.forEach((o, k) => { segs[o.i].n = k + 1 })
  const count: Record<string, number> = {}
  for (const h of a.hardware) if (!h.mirrorOf) count[h.model] = (count[h.model] ?? 0) + 1
  const legend = [
    ...segs.slice().sort((p, q) => p.n - q.n).map(s => `${s.n} — ${ROLE_LABEL[s.role] ?? 'Стекло'}, ${r(s.w)} мм`),
    ...Object.entries(count).map(([m, q]) => `${m === 'sd210' && handleShape === 'handle-knob' ? 'Ручка-кноб' : HW_LABEL[m] ?? m} — ${q} шт.`),
    ...(a.metal.some(m => m.kind === 'rail') ? ['Штанга-стабилизатор 30×10'] : []),
    ...(a.metal.some(m => m.kind === 'profile' || m.kind === 'post') ? ['Профиль П-образный по стене и полу'] : []),
    ...(a.glass.some(g => g.role === 'door') ? ['Уплотнители: магнитный и нижний'] : []),
  ]
  return { segs, legend }
}

export function MountingScheme({ model, dims, thickness, variant, finishHex, choice }: {
  model: MModel; dims: MDims; thickness: number; variant?: MVariant; finishHex: string; choice?: HardwareChoice
}) {
  // Схема — с закрытой дверью: на листе дверь закрыта, открывание показано дугой.
  // Выбор клиента (кноб или скоба) берётся только для условного знака — геометрию узлов
  // схема строит без паспортов, чтобы знак стоял на кромке, а не в центре детали.
  const a = useMemo(() => buildFromModel(model, dims, thickness, false, {}, variant ?? {}), [model, dims, thickness, variant])
  const handleShape = choice?.handle ?? 'handle-bar'
  const { segs, legend } = useMemo(() => schemeData(a, handleShape), [a, handleShape])
  const hw = finishHex
  const W = a.niche.w, D = a.niche.depth, H = Math.max(...a.glass.map(g => g.pos[1] + g.size[1] / 2), dims.height / MM)

  // ── Вид спереди: стёкла, чьи плоскости смотрят на камеру (поворот ≈ 0 или π) ──
  const front = a.glass.filter(g => Math.abs(Math.sin(g.rotY)) < 0.2)
  const fx = (g: Assembly['glass'][number]) => [g.pos[0] - g.size[0] / 2, g.pos[0] + g.size[0] / 2] as const
  const segNo = (key: string) => {
    const g = a.glass.find(q => q.key === key); if (!g) return 0
    const i = a.glass.indexOf(g); return segs[i]?.n ?? 0
  }  // Боковые и диагональные стёкла (угловые, трапеция) — справа от фасада, «развёрткой»:
  // каждое в свою ширину и высоту, со своим номером и размером.
  const GAP = 0.22
  const sides = a.glass.filter(g => !front.includes(g)).sort((p, q) => segNo(p.key) - segNo(q.key)).map((g, i, arr) => {
    const x0 = W + GAP + arr.slice(0, i).reduce((t, q) => t + q.size[0] + GAP, 0)
    return { g, x0, x1: x0 + g.size[0], y0: g.pos[1] - g.size[1] / 2, y1: g.pos[1] + g.size[1] / 2 }
  })
  const totalW = sides.length ? sides[sides.length - 1].x1 : W
  const EW = 520, EH = 420, pad = 48
  const s = Math.min((EW - pad * 2) / Math.max(totalW, 0.3), (EH - pad * 2) / Math.max(H, 0.3))
  const ox = Math.max(0, (EW - pad * 2 - totalW * s) / 2)
  const X = (x: number) => pad + ox + x * s, Y = (y: number) => EH - pad - y * s
  // Знаки фурнитуры — в миллиметрах детали, но не мельче читаемого: на узкой схеме петля в
  // натуральный масштаб была бы точкой.
  const u = Math.min(0.42, Math.max(0.2, s * 0.0016))
  const doorEdge = (hx: number, key: string) => {
    const g = a.glass.find(q => key.startsWith(`${q.key}-`) && q.role === 'door')
    if (!g) return hx
    const [l, rr] = fx(g)
    return Math.abs(hx - l) < Math.abs(hx - rr) ? l : rr
  }
  const atWall = (x: number) => (x < 0.03 && a.niche.walls.left) || (x > W - 0.03 && a.niche.walls.right)


  // ── План: стёкла отрезками, стены штриховкой, дуга открывания двери ──
  const doorArcs = a.glass.filter(g => g.role === 'door').map(g => {
    const hinge = a.hardware.filter(h => h.key.startsWith(`${g.key}-h`))
    if (!hinge.length) return null
    const d = dirOf(g.rotY), L = g.size[0] / 2
    const e1: [number, number] = [g.pos[0] - d[0] * L, g.pos[2] - d[1] * L]
    const e2: [number, number] = [g.pos[0] + d[0] * L, g.pos[2] + d[1] * L]
    const hp = hinge[0].pos
    const near1 = Math.hypot(hp[0] - e1[0], hp[2] - e1[1]) < Math.hypot(hp[0] - e2[0], hp[2] - e2[1])
    const [p, q] = near1 ? [e1, e2] : [e2, e1]
    const len = g.size[0]
    // открывание наружу — от стены (к меньшему z)
    const ux = (q[0] - p[0]) / len, uz = (q[1] - p[1]) / len
    let nx = -uz, nz = ux
    if (nz > 0) { nx = -nx; nz = -nz }
    const o: [number, number] = [p[0] + nx * len, p[1] + nz * len]
    return { p, q, o, len }
  }).filter(Boolean) as { p: [number, number]; q: [number, number]; o: [number, number]; len: number }[]

  // Раздвижная дверь: стрелка вдоль полотна — в сторону неподвижного стекла, за которое она уезжает.
  const slides = a.glass.filter(g => g.role === 'door' && !a.hardware.some(h => h.key.startsWith(`${g.key}-h`))).map(g => {
    const d = dirOf(g.rotY)
    const fix = a.glass.filter(f => f.role !== 'door' && Math.abs(Math.sin(f.rotY - g.rotY)) < 0.01)
      .sort((p, q) => Math.hypot(p.pos[0] - g.pos[0], p.pos[2] - g.pos[2]) - Math.hypot(q.pos[0] - g.pos[0], q.pos[2] - g.pos[2]))[0]
    const sgn = fix ? Math.sign((fix.pos[0] - g.pos[0]) * d[0] + (fix.pos[2] - g.pos[2]) * d[1]) || 1 : 1
    const L = g.size[0] * 0.35
    // стрелка — внутри ниши, чтобы не налезать на номер стекла снаружи
    let ix = -d[1], iz = d[0]
    if (ix * (W / 2 - g.pos[0]) + iz * (D / 2 - g.pos[2]) < 0) { ix = -ix; iz = -iz }
    const off = 0.12
    return { in: [ix * off, iz * off] as [number, number], from: [g.pos[0] - sgn * d[0] * L, g.pos[2] - sgn * d[1] * L] as [number, number], to: [g.pos[0] + sgn * d[0] * L, g.pos[2] + sgn * d[1] * L] as [number, number] }
  })

  // Масштаб плана — по рамке, куда входят ниша, все стёкла и полный размах двери,
  // иначе дуга открывания обрезается (дверь шире глубины поддона — частый случай).
  const xs = [0, W], zs = [0, D]
  for (const sg of segs) { xs.push(sg.a[0], sg.b[0]); zs.push(sg.a[1], sg.b[1]) }
  for (const d of doorArcs) {
    const mx = (d.q[0] + d.o[0]) / 2 - d.p[0], mz = (d.q[1] + d.o[1]) / 2 - d.p[1], ml = Math.hypot(mx, mz) || 1
    xs.push(d.o[0], d.p[0] + mx / ml * d.len); zs.push(d.o[1], d.p[1] + mz / ml * d.len)
  }
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs)
  const PW = 520, pp = 36, cap = 34
  const ps = Math.min((PW - pp * 2) / Math.max(x1 - x0, 0.3), 380 / Math.max(z1 - z0, 0.3))
  const PH = Math.round((z1 - z0) * ps + pp * 2 + cap)
  const PX = (x: number) => pp + (x - x0) * ps + ((PW - pp * 2) - (x1 - x0) * ps) / 2, PY = (z: number) => pp + (z1 - z) * ps

  return (
    <div className="bg-white border border-[#e4e4e0] rounded-xl p-3 space-y-3">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <p className="text-[14px] font-semibold text-[#111110]">Монтажная схема · {model.code} {model.name}</p>
        <p className="text-[12px] text-[#9a9a95]">Размеры в мм, итоговые — по замеру</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <svg viewBox={`0 0 ${EW} ${EH}`} className="w-full h-auto" role="img" aria-label="Вид спереди с размерами">
          <defs>
            <pattern id="ms-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="#b8b8b2" strokeWidth="1.5" />
            </pattern>
            <linearGradient id="ms-glass" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#eef7f6" />
              <stop offset="1" stopColor="#dcecec" />
            </linearGradient>
          </defs>
          {a.niche.walls.left && <rect x={X(0) - 14} y={Y(H) - 10} width={14} height={H * s + 10} fill="url(#ms-hatch)" />}
          {a.niche.walls.right && <rect x={X(W)} y={Y(H) - 10} width={14} height={H * s + 10} fill="url(#ms-hatch)" />}
          <line x1={X(0) - 14} y1={Y(0)} x2={X(W) + 14} y2={Y(0)} stroke="#111110" strokeWidth="1.5" />
          {front.map(g => {
            const [x0, x1] = fx(g), y0 = g.pos[1] - g.size[1] / 2, y1 = g.pos[1] + g.size[1] / 2
            return (
              <g key={g.key}>
                <rect x={X(x0)} y={Y(y1)} width={(x1 - x0) * s} height={(y1 - y0) * s}
                  fill="url(#ms-glass)" stroke={INK} strokeWidth="1.2" />
                <Glint x={X(x0)} y={Y(y1)} w={(x1 - x0) * s} h={(y1 - y0) * s} />
                <circle cx={X((x0 + x1) / 2)} cy={Y((y0 + y1) / 2 + 0.25)} r="13" fill="#fff" stroke="#111110" />
                <text x={X((x0 + x1) / 2)} y={Y((y0 + y1) / 2 + 0.25) + 5} textAnchor="middle" fontSize="14" fill="#111110">{segNo(g.key)}</text>
              </g>
            )
          })}
          {a.metal.filter(m => Math.abs(Math.sin(m.rotY)) < 0.2).map(m => (
            m.kind === 'post'
              ? <rect key={m.key} x={X(m.pos[0]) - 2.5} y={Y(m.pos[1] + m.size[1] / 2)} width={5} height={m.size[1] * s} fill={hw} stroke={INK} strokeWidth="0.6" />
              : <rect key={m.key} x={X(m.pos[0] - m.size[0] / 2)} y={Y(m.pos[1]) - (m.kind === 'rail' ? 3.5 : 2.5)} width={m.size[0] * s} height={m.kind === 'rail' ? 7 : 5} rx={m.kind === 'rail' ? 2 : 0} fill={hw} stroke={INK} strokeWidth="0.6" />
          ))}
          {a.hardware.filter(h => !h.mirrorOf && Math.abs(Math.sin(h.rotY)) < 0.2 && h.model !== 'cap').map(h => {
            const cy = Y(h.pos[1])
            if (h.model === 'balge' || h.model === 'dessau') {
              const ex = doorEdge(h.pos[0], h.key)
              return <HingeGlyph key={h.key} x={X(ex)} y={cy} u={u} fill={hw} wall={atWall(ex)} wallLeft={ex < W / 2} />
            }
            if (h.model === 'sd210') return handleShape === 'handle-knob'
              ? <KnobGlyph key={h.key} x={X(h.pos[0])} y={cy} u={u} fill={hw} />
              : <BarHandleGlyph key={h.key} x={X(h.pos[0])} y={cy} u={u} fill={hw} />
            if (h.model === 'kupe') return <rect key={h.key} x={X(h.pos[0]) - 20 * u} y={cy - 70 * u} width={40 * u} height={140 * u} rx={20 * u} fill={hw} stroke={INK} strokeWidth="0.8" />
            if (h.model === 'roller') return (
              <g key={h.key}><circle cx={X(h.pos[0])} cy={cy} r={22 * u} fill={hw} stroke={INK} strokeWidth="0.8" /><circle cx={X(h.pos[0])} cy={cy} r={6 * u} fill="#fff" stroke={INK} strokeWidth="0.6" /></g>
            )
            return <ClampGlyph key={h.key} x={X(h.pos[0])} y={cy} u={u} fill={hw} />
          })}
          {sides.map(sd => (
            <g key={`s-${sd.g.key}`}>
              <rect x={X(sd.x0)} y={Y(sd.y1)} width={(sd.x1 - sd.x0) * s} height={(sd.y1 - sd.y0) * s}
                fill="url(#ms-glass)" stroke={INK} strokeWidth="1.2" />
              <Glint x={X(sd.x0)} y={Y(sd.y1)} w={(sd.x1 - sd.x0) * s} h={(sd.y1 - sd.y0) * s} />
              <line x1={X(sd.x0) - 6} y1={Y(0)} x2={X(sd.x1) + 6} y2={Y(0)} stroke="#111110" strokeWidth="1.5" />
              <circle cx={X((sd.x0 + sd.x1) / 2)} cy={Y((sd.y0 + sd.y1) / 2 + 0.25)} r="13" fill="#fff" stroke="#111110" />
              <text x={X((sd.x0 + sd.x1) / 2)} y={Y((sd.y0 + sd.y1) / 2 + 0.25) + 5} textAnchor="middle" fontSize="14" fill="#111110">{segNo(sd.g.key)}</text>
              <Dim x1={X(sd.x0)} x2={X(sd.x1)} y={EH - pad + 16} t={String(r(sd.x1 - sd.x0))} />
              <text x={X((sd.x0 + sd.x1) / 2)} y={Y(sd.y1) - 8} textAnchor="middle" fontSize="11" fill="#9a9a95">{sd.g.role === 'return' || Math.abs(Math.cos(sd.g.rotY)) < 0.2 ? 'сбоку' : 'по диагонали'}</text>
            </g>
          ))}
          {/* размеры: стёкла по низу, общий пролёт, высота */}
          {front.map(g => {
            const [x0, x1] = fx(g)
            return <Dim key={`d-${g.key}`} x1={X(x0)} x2={X(x1)} y={EH - pad + 16} t={String(r(x1 - x0))} />
          })}
          <Dim x1={X(0)} x2={X(W)} y={EH - pad + 36} t={`${r(W)}`} />
          <line x1={X(0) - 26} y1={Y(0)} x2={X(0) - 26} y2={Y(H)} stroke="#6b6b66" />
          <text transform={`translate(${X(0) - 32} ${(Y(0) + Y(H)) / 2}) rotate(-90)`} textAnchor="middle" fontSize="12" fill="#4b4b47">{r(H)}</text>
        </svg>

        <svg viewBox={`0 0 ${PW} ${PH}`} className="w-full h-auto" role="img" aria-label="План сверху с открыванием двери">
          {a.niche.walls.back && <rect x={PX(0) - 12} y={PY(D) - 12} width={W * ps + 24} height={12} fill="url(#ms-hatch)" />}
          {a.niche.walls.left && <rect x={PX(0) - 12} y={PY(D) - 12} width={12} height={D * ps + 12} fill="url(#ms-hatch)" />}
          {a.niche.walls.right && <rect x={PX(W)} y={PY(D) - 12} width={12} height={D * ps + 12} fill="url(#ms-hatch)" />}
          <rect x={PX(0)} y={PY(D)} width={W * ps} height={D * ps} fill="#fafaf9" />
          {segs.map((sg, i) => (
            <g key={i}>
              <line x1={PX(sg.a[0])} y1={PY(sg.a[1])} x2={PX(sg.b[0])} y2={PY(sg.b[1])} stroke="#111110" strokeWidth="4" />
              {(() => {
                // номер — снаружи от стекла, по нормали от центра ниши
                const mx = (sg.a[0] + sg.b[0]) / 2, mz = (sg.a[1] + sg.b[1]) / 2
                let nx = -(sg.b[1] - sg.a[1]), nz = sg.b[0] - sg.a[0]
                const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl
                if (nx * (mx - W / 2) + nz * (mz - D / 2) < 0) { nx = -nx; nz = -nz }
                return <text x={PX(mx) + nx * 14} y={PY(mz) - nz * 14 + 4} textAnchor="middle" fontSize="12" fontWeight="600" fill="#4b4b47">{sg.n}</text>
              })()}
            </g>
          ))}
          {doorArcs.map((d, i) => (
            <g key={i} fill="none" stroke="#e8553a" strokeWidth="1.5" strokeDasharray="5 4">
              <line x1={PX(d.p[0])} y1={PY(d.p[1])} x2={PX(d.o[0])} y2={PY(d.o[1])} />
              <path d={`M ${PX(d.q[0])} ${PY(d.q[1])} A ${d.len * ps} ${d.len * ps} 0 0 ${arcSweep(d)} ${PX(d.o[0])} ${PY(d.o[1])}`} />
            </g>
          ))}
          {doorArcs.map((d, i) => <circle key={`hp-${i}`} cx={PX(d.p[0])} cy={PY(d.p[1])} r="5" fill={hw} stroke={INK} strokeWidth="1" />)}
          <defs><marker id="ms-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#e8553a" /></marker></defs>
          {slides.map((sl, i) => (
            <line key={i} x1={PX(sl.from[0] + sl.in[0])} y1={PY(sl.from[1] + sl.in[1])} x2={PX(sl.to[0] + sl.in[0])} y2={PY(sl.to[1] + sl.in[1])}
              stroke="#e8553a" strokeWidth="1.5" strokeDasharray="5 4" markerEnd="url(#ms-arr)" />
          ))}
          <text x={PX(W / 2)} y={PH - 12} textAnchor="middle" fontSize="12" fill="#9a9a95">План сверху{doorArcs.length ? ' · пунктир — открывание двери' : slides.length ? ' · стрелка — куда отъезжает дверь' : ''}</text>
        </svg>
      </div>
      <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2 text-[13px] text-[#4b4b47]">
        {legend.map(l => <li key={l}>{l}</li>)}
      </ul>
    </div>
  )
}

// Направление дуги от закрытого края двери к открытому: по знаку векторного произведения в SVG.
function arcSweep(d: { p: [number, number]; q: [number, number]; o: [number, number] }): 0 | 1 {
  const ax = d.q[0] - d.p[0], az = -(d.q[1] - d.p[1])
  const bx = d.o[0] - d.p[0], bz = -(d.o[1] - d.p[1])
  return ax * bz - az * bx > 0 ? 1 : 0
}

function Dim({ x1, x2, y, t }: { x1: number; x2: number; y: number; t: string }) {
  // Размерная линия по ЕСКД: выносные засечки под 45°, число над линией.
  return (
    <g stroke="#6b6b66" strokeWidth="0.9">
      <line x1={x1} y1={y} x2={x2} y2={y} />
      <line x1={x1} y1={y - 6} x2={x1} y2={y + 6} />
      <line x1={x2} y1={y - 6} x2={x2} y2={y + 6} />
      <line x1={x1 - 4} y1={y + 4} x2={x1 + 4} y2={y - 4} strokeWidth="1.6" />
      <line x1={x2 - 4} y1={y + 4} x2={x2 + 4} y2={y - 4} strokeWidth="1.6" />
      <text x={(x1 + x2) / 2} y={y - 5} textAnchor="middle" fontSize="12" fill="#4b4b47" stroke="none">{t}</text>
    </g>
  )
}

const INK = '#3d3d39'

// Блик на стекле — две короткие диагонали в углу, как на архитектурном листе.
function Glint({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const k = Math.min(w, h) * 0.18
  return (
    <g stroke="#ffffff" strokeWidth="2" strokeLinecap="round" opacity="0.9">
      <line x1={x + w * 0.14} y1={y + h * 0.1 + k} x2={x + w * 0.14 + k} y2={y + h * 0.1} />
      <line x1={x + w * 0.14} y1={y + h * 0.1 + k * 1.7} x2={x + w * 0.14 + k * 1.7} y2={y + h * 0.1} />
    </g>
  )
}

// Петля: две створки по обе стороны кромки, ось-цилиндр и винты. У стены вместо второй
// створки — монтажная пластина на стене.
function HingeGlyph({ x, y, u, fill, wall, wallLeft }: { x: number; y: number; u: number; fill: string; wall: boolean; wallLeft: boolean }) {
  const lw = 62 * u, lh = 56 * u, bw = 14 * u, bh = 66 * u, gap = 3 * u
  const leaf = (dir: 1 | -1) => {
    const lx = dir > 0 ? x + bw / 2 + gap : x - bw / 2 - gap - lw
    const sx = lx + lw / 2
    return (
      <g>
        <rect x={lx} y={y - lh / 2} width={lw} height={lh} rx={8 * u} fill={fill} stroke={INK} strokeWidth="0.9" />
        <circle cx={sx} cy={y - lh * 0.22} r={4.5 * u} fill="#fff" stroke={INK} strokeWidth="0.6" />
        <circle cx={sx} cy={y + lh * 0.22} r={4.5 * u} fill="#fff" stroke={INK} strokeWidth="0.6" />
      </g>
    )
  }
  const glassDir: 1 | -1 = wallLeft ? 1 : -1
  return (
    <g>
      {wall
        ? <rect x={wallLeft ? x - bw / 2 - 10 * u : x + bw / 2} y={y - 44 * u} width={10 * u} height={88 * u} rx={2 * u} fill={fill} stroke={INK} strokeWidth="0.9" />
        : leaf(-1)}
      {wall ? leaf(glassDir) : leaf(1)}
      <rect x={x - bw / 2} y={y - bh / 2} width={bw} height={bh} rx={bw / 2} fill={fill} stroke={INK} strokeWidth="0.9" />
      <line x1={x} y1={y - bh / 2 + 3 * u} x2={x} y2={y + bh / 2 - 3 * u} stroke={INK} strokeWidth="0.5" opacity="0.6" />
    </g>
  )
}

// Ручка-скоба: штанга на двух стойках, вид спереди.
function BarHandleGlyph({ x, y, u, fill }: { x: number; y: number; u: number; fill: string }) {
  const L = 300 * u, d = 19 * u, c = 210 * u
  return (
    <g>
      <rect x={x - d / 2} y={y - L / 2} width={d} height={L} rx={d / 2} fill={fill} stroke={INK} strokeWidth="0.9" />
      {[-1, 1].map(k => <circle key={k} cx={x} cy={y + k * c / 2} r={d * 0.75} fill={fill} stroke={INK} strokeWidth="0.9" />)}
    </g>
  )
}

function KnobGlyph({ x, y, u, fill }: { x: number; y: number; u: number; fill: string }) {
  return (
    <g>
      <circle cx={x} cy={y} r={26 * u} fill={fill} stroke={INK} strokeWidth="0.9" />
      <circle cx={x} cy={y} r={14 * u} fill="none" stroke={INK} strokeWidth="0.6" opacity="0.7" />
    </g>
  )
}

// Крепление стекла к стене или к стеклу: прижимная скоба с винтом.
function ClampGlyph({ x, y, u, fill }: { x: number; y: number; u: number; fill: string }) {
  const w = 44 * u, h = 44 * u
  return (
    <g>
      <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={6 * u} fill={fill} stroke={INK} strokeWidth="0.9" />
      <circle cx={x} cy={y} r={6 * u} fill="#fff" stroke={INK} strokeWidth="0.6" />
    </g>
  )
}
