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
  }
  // Боковые и диагональные стёкла (угловые, трапеция) — справа от фасада, «развёрткой».
  const GAP = 0.3
  const sides = a.glass.filter(g => !front.includes(g)).sort((p, q) => segNo(p.key) - segNo(q.key)).map((g, i, arr) => {
    const x0 = W + GAP + arr.slice(0, i).reduce((t, q) => t + q.size[0] + GAP, 0)
    return { g, x0, x1: x0 + g.size[0], y0: g.pos[1] - g.size[1] / 2, y1: g.pos[1] + g.size[1] / 2 }
  })
  const totalW = sides.length ? sides[sides.length - 1].x1 : W

  // Лист рассчитан на телефон: ширина 600 единиц ≈ 340 px, поэтому шрифт 17–18 читается.
  const EW = 600, pL = 78, pR = 28, pT = 44, pB = 104
  const s = Math.min((EW - pL - pR) / Math.max(totalW, 0.3), 560 / Math.max(H, 0.3))
  const EH = Math.round(pT + H * s + pB)
  const ox = Math.max(0, (EW - pL - pR - totalW * s) / 2)
  const X = (x: number) => pL + ox + x * s, Y = (y: number) => pT + (H - y) * s
  const u = Math.min(0.5, Math.max(0.26, s * 0.0019))
  const doorEdge = (hx: number, key: string) => {
    const g = a.glass.find(q => key.startsWith(`${q.key}-`) && q.role === 'door')
    if (!g) return hx
    const [l, rr] = fx(g)
    return Math.abs(hx - l) < Math.abs(hx - rr) ? l : rr
  }
  const atWall = (x: number) => (x < 0.03 && a.niche.walls.left) || (x > W - 0.03 && a.niche.walls.right)
  const glassBottom = Math.min(...front.map(g => g.pos[1] - g.size[1] / 2))
  const trayTop = glassBottom > 0.02 ? glassBottom : 0
  // Открывание распашной двери на виде спереди — по правилам чертежа: штрихи из углов
  // со стороны ручки сходятся к середине петлевой кромки.
  const swings = front.filter(g => g.role === 'door').map(g => {
    const hinges = a.hardware.filter(h => h.key.startsWith(`${g.key}-h`))
    if (!hinges.length) return null
    const [l, rr] = fx(g), he = doorEdge(hinges[0].pos[0], hinges[0].key)
    const free = Math.abs(he - l) < Math.abs(he - rr) ? rr : l
    return { he, free, y0: g.pos[1] - g.size[1] / 2, y1: g.pos[1] + g.size[1] / 2, key: g.key }
  }).filter(Boolean) as { he: number; free: number; y0: number; y1: number; key: string }[]

  // ── План: стёкла с толщиной, стены штриховкой, поддон, дуга открывания двери ──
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
    const ux = (q[0] - p[0]) / len, uz = (q[1] - p[1]) / len
    let nx = -uz, nz = ux
    if (nz > 0) { nx = -nx; nz = -nz }
    const o: [number, number] = [p[0] + nx * len, p[1] + nz * len]
    return { p, q, o, len }
  }).filter(Boolean) as { p: [number, number]; q: [number, number]; o: [number, number]; len: number }[]

  const slides = a.glass.filter(g => g.role === 'door' && !a.hardware.some(h => h.key.startsWith(`${g.key}-h`))).map(g => {
    const d = dirOf(g.rotY)
    const fix = a.glass.filter(f => f.role !== 'door' && Math.abs(Math.sin(f.rotY - g.rotY)) < 0.01)
      .sort((p, q) => Math.hypot(p.pos[0] - g.pos[0], p.pos[2] - g.pos[2]) - Math.hypot(q.pos[0] - g.pos[0], q.pos[2] - g.pos[2]))[0]
    const sgn = fix ? Math.sign((fix.pos[0] - g.pos[0]) * d[0] + (fix.pos[2] - g.pos[2]) * d[1]) || 1 : 1
    const L = g.size[0] * 0.35
    let ix = -d[1], iz = d[0]
    if (ix * (W / 2 - g.pos[0]) + iz * (D / 2 - g.pos[2]) < 0) { ix = -ix; iz = -iz }
    const off = 0.14
    return { in: [ix * off, iz * off] as [number, number], from: [g.pos[0] - sgn * d[0] * L, g.pos[2] - sgn * d[1] * L] as [number, number], to: [g.pos[0] + sgn * d[0] * L, g.pos[2] + sgn * d[1] * L] as [number, number] }
  })

  const xs = [0, W], zs = [0, D]
  for (const sg of segs) { xs.push(sg.a[0], sg.b[0]); zs.push(sg.a[1], sg.b[1]) }
  for (const d of doorArcs) {
    const mx = (d.q[0] + d.o[0]) / 2 - d.p[0], mz = (d.q[1] + d.o[1]) / 2 - d.p[1], ml = Math.hypot(mx, mz) || 1
    xs.push(d.o[0], d.p[0] + mx / ml * d.len); zs.push(d.o[1], d.p[1] + mz / ml * d.len)
  }
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs)
  const PW = 600, ppL = 40, ppR = 70, ppT = 76, ppB = 34
  const ps = Math.min((PW - ppL - ppR) / Math.max(x1 - x0, 0.3), 440 / Math.max(z1 - z0, 0.3))
  const PH = Math.round((z1 - z0) * ps + ppT + ppB)
  const PX = (x: number) => ppL + (x - x0) * ps + ((PW - ppL - ppR) - (x1 - x0) * ps) / 2, PY = (z: number) => ppT + (z1 - z) * ps
  const GT = 9   // толщина стекла на плане — условная, чтобы читалась
  const glassLegend = legend.filter(l => /^\d+ — /.test(l))
  const partsLegend = legend.filter(l => !/^\d+ — /.test(l))

  return (
    <div className="bg-white border border-[#e4e4e0] rounded-xl p-3 sm:p-4 space-y-3">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <p className="text-[15px] font-semibold text-[#111110]">Монтажная схема · {model.code} {model.name}</p>
        <p className="text-[12px] text-[#9a9a95]">Размеры в мм, итоговые — по замеру</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 items-start">
        <figure className="rounded-lg bg-[#fbfbfa] border border-[#efefeb]">
          <svg viewBox={`0 0 ${EW} ${EH}`} className="w-full h-auto" role="img" aria-label="Вид спереди с размерами">
            <defs>
              <pattern id="ms-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="7" stroke="#b9b9b3" strokeWidth="1.4" />
              </pattern>
              <linearGradient id="ms-glass" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#f2f9f8" />
                <stop offset="0.55" stopColor="#e2f0ef" />
                <stop offset="1" stopColor="#d3e7e6" />
              </linearGradient>
            </defs>
            {a.niche.walls.left && <WallBand x={X(0) - 18} y={Y(H) - 16} w={18} h={H * s + 16} inner="right" />}
            {a.niche.walls.right && <WallBand x={X(W)} y={Y(H) - 16} w={18} h={H * s + 16} inner="left" />}
            <rect x={X(0) - 24} y={Y(0)} width={W * s + 48} height={10} fill="url(#ms-hatch)" />
            <line x1={X(0) - 24} y1={Y(0)} x2={X(W) + 24} y2={Y(0)} stroke={INK} strokeWidth="2" />
            {trayTop > 0 && <rect x={X(0)} y={Y(trayTop)} width={W * s} height={trayTop * s} fill="#efeeea" stroke="#c9c8c2" strokeWidth="1" />}
            {front.map(g => {
              const [gx0, gx1] = fx(g), y0 = g.pos[1] - g.size[1] / 2, y1 = g.pos[1] + g.size[1] / 2
              return <GlassPane key={g.key} x={X(gx0)} y={Y(y1)} w={(gx1 - gx0) * s} h={(y1 - y0) * s} />
            })}
            {swings.map(sw => (
              <g key={`sw-${sw.key}`} stroke="#e8553a" strokeWidth="1.4" strokeDasharray="7 5" fill="none" opacity="0.85">
                <line x1={X(sw.free)} y1={Y(sw.y1) + 4} x2={X(sw.he)} y2={Y((sw.y0 + sw.y1) / 2)} />
                <line x1={X(sw.free)} y1={Y(sw.y0) - 4} x2={X(sw.he)} y2={Y((sw.y0 + sw.y1) / 2)} />
              </g>
            ))}
            {a.metal.filter(m => Math.abs(Math.sin(m.rotY)) < 0.2).map(m => (
              m.kind === 'post'
                ? <rect key={m.key} x={X(m.pos[0]) - 3.5} y={Y(m.pos[1] + m.size[1] / 2)} width={7} height={m.size[1] * s} fill={hw} stroke={INK} strokeWidth="0.8" />
                : <rect key={m.key} x={X(m.pos[0] - m.size[0] / 2)} y={Y(m.pos[1]) - (m.kind === 'rail' ? 4.5 : 3)} width={m.size[0] * s} height={m.kind === 'rail' ? 9 : 6} rx={m.kind === 'rail' ? 3 : 0} fill={hw} stroke={INK} strokeWidth="0.8" />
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
              if (h.model === 'kupe') return <rect key={h.key} x={X(h.pos[0]) - 20 * u} y={cy - 70 * u} width={40 * u} height={140 * u} rx={20 * u} fill={hw} stroke={INK} strokeWidth="0.9" />
              if (h.model === 'roller') return (
                <g key={h.key}><circle cx={X(h.pos[0])} cy={cy} r={22 * u} fill={hw} stroke={INK} strokeWidth="0.9" /><circle cx={X(h.pos[0])} cy={cy} r={6 * u} fill="#fff" stroke={INK} strokeWidth="0.7" /></g>
              )
              return <ClampGlyph key={h.key} x={X(h.pos[0])} y={cy} u={u} fill={hw} />
            })}
            {front.map(g => {
              const [gx0, gx1] = fx(g)
              return <Badge key={`n-${g.key}`} x={X((gx0 + gx1) / 2)} y={Y(H * 0.55)} n={segNo(g.key)} />
            })}
            {sides.map(sd => (
              <g key={`s-${sd.g.key}`}>
                <GlassPane x={X(sd.x0)} y={Y(sd.y1)} w={(sd.x1 - sd.x0) * s} h={(sd.y1 - sd.y0) * s} />
                <line x1={X(sd.x0) - 8} y1={Y(0)} x2={X(sd.x1) + 8} y2={Y(0)} stroke={INK} strokeWidth="2" />
                <Badge x={X((sd.x0 + sd.x1) / 2)} y={Y(H * 0.55)} n={segNo(sd.g.key)} />
                <Dim x1={X(sd.x0)} x2={X(sd.x1)} y={Y(0) + 36} t={String(r(sd.x1 - sd.x0))} />
                <text x={X((sd.x0 + sd.x1) / 2)} y={Y(sd.y1) - 12} textAnchor="middle" fontSize="15" fill="#6b6b66">{sd.g.role === 'return' || Math.abs(Math.cos(sd.g.rotY)) < 0.2 ? 'боковое' : 'по диагонали'}</text>
              </g>
            ))}
            {front.map(g => {
              const [gx0, gx1] = fx(g)
              return front.length > 1 ? <Dim key={`d-${g.key}`} x1={X(gx0)} x2={X(gx1)} y={Y(0) + 36} t={String(r(gx1 - gx0))} /> : null
            })}
            <Dim x1={X(0)} x2={X(W)} y={Y(0) + (front.length > 1 ? 74 : 36)} t={`${r(W)}`} bold />
            <VDim x={X(0) - 44} y1={Y(0)} y2={Y(H)} t={`${r(H)}`} />
          </svg>
          <figcaption className="px-3 pb-2 text-[12px] text-[#6b6b66]">Вид спереди{swings.length ? ' · пунктир — сторона открывания' : ''}</figcaption>
        </figure>

        <figure className="rounded-lg bg-[#fbfbfa] border border-[#efefeb]">
          <svg viewBox={`0 0 ${PW} ${PH}`} className="w-full h-auto" role="img" aria-label="План сверху с открыванием двери">
            <defs>
              <pattern id="ms-hatch-p" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="7" stroke="#b9b9b3" strokeWidth="1.4" />
              </pattern>
              <marker id="ms-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#e8553a" /></marker>
            </defs>
            {/* поддон со сливом */}
            <rect x={PX(0) + 3} y={PY(D) + 3} width={W * ps - 6} height={D * ps - 6} rx="10" fill="#f1f0ec" stroke="#d2d1cb" strokeWidth="1.2" />
            <circle cx={PX(W / 2)} cy={PY(D * 0.55)} r="11" fill="#fff" stroke="#c9c8c2" strokeWidth="1.2" />
            <circle cx={PX(W / 2)} cy={PY(D * 0.55)} r="5" fill="none" stroke="#c9c8c2" strokeWidth="1" />
            {a.niche.walls.back && <rect x={PX(0) - 16} y={PY(D) - 16} width={W * ps + 32} height={16} fill="url(#ms-hatch-p)" />}
            {a.niche.walls.left && <rect x={PX(0) - 16} y={PY(D) - 16} width={16} height={D * ps + 16} fill="url(#ms-hatch-p)" />}
            {a.niche.walls.right && <rect x={PX(W)} y={PY(D) - 16} width={16} height={D * ps + 16} fill="url(#ms-hatch-p)" />}
            {a.niche.walls.back && <line x1={PX(0) - 16} y1={PY(D)} x2={PX(W) + 16} y2={PY(D)} stroke={INK} strokeWidth="2" />}
            {a.niche.walls.left && <line x1={PX(0)} y1={PY(D) - 16} x2={PX(0)} y2={PY(0)} stroke={INK} strokeWidth="2" />}
            {a.niche.walls.right && <line x1={PX(W)} y1={PY(D) - 16} x2={PX(W)} y2={PY(0)} stroke={INK} strokeWidth="2" />}
            {doorArcs.map((d, i) => (
              <g key={i} fill="none" stroke="#e8553a" strokeWidth="1.5" strokeDasharray="7 5">
                <line x1={PX(d.p[0])} y1={PY(d.p[1])} x2={PX(d.o[0])} y2={PY(d.o[1])} strokeDasharray="none" strokeWidth="3" opacity="0.35" />
                <path d={`M ${PX(d.q[0])} ${PY(d.q[1])} A ${d.len * ps} ${d.len * ps} 0 0 ${arcSweep(d)} ${PX(d.o[0])} ${PY(d.o[1])}`} />
              </g>
            ))}
            {segs.map((sg, i) => (
              <g key={i}>
                <line x1={PX(sg.a[0])} y1={PY(sg.a[1])} x2={PX(sg.b[0])} y2={PY(sg.b[1])} stroke={INK} strokeWidth={GT + 2.4} strokeLinecap="butt" />
                <line x1={PX(sg.a[0])} y1={PY(sg.a[1])} x2={PX(sg.b[0])} y2={PY(sg.b[1])} stroke="#d6ebea" strokeWidth={GT} strokeLinecap="butt" />
                {(() => {
                  const mx = (sg.a[0] + sg.b[0]) / 2, mz = (sg.a[1] + sg.b[1]) / 2
                  let nx = -(sg.b[1] - sg.a[1]), nz = sg.b[0] - sg.a[0]
                  const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl
                  if (nx * (mx - W / 2) + nz * (mz - D / 2) > 0) { nx = -nx; nz = -nz }
                  return <Badge x={PX(mx) + nx * 30} y={PY(mz) - nz * 30} n={sg.n} small />
                })()}
              </g>
            ))}
            {doorArcs.map((d, i) => <circle key={`hp-${i}`} cx={PX(d.p[0])} cy={PY(d.p[1])} r="6" fill={hw} stroke={INK} strokeWidth="1.2" />)}
            {slides.map((sl, i) => (
              <line key={i} x1={PX(sl.from[0] + sl.in[0])} y1={PY(sl.from[1] + sl.in[1])} x2={PX(sl.to[0] + sl.in[0])} y2={PY(sl.to[1] + sl.in[1])}
                stroke="#e8553a" strokeWidth="1.8" strokeDasharray="7 5" markerEnd="url(#ms-arr)" />
            ))}
            <Dim x1={PX(0)} x2={PX(W)} y={PY(D) - 44} t={`${r(W)}`} />
            <VDim x={PX(x1) + 40} y1={PY(0)} y2={PY(D)} t={`${r(D)}`} />
          </svg>
          <figcaption className="px-3 pb-2 text-[12px] text-[#6b6b66]">План сверху{doorArcs.length ? ' · дуга — открывание двери' : slides.length ? ' · стрелка — куда отъезжает дверь' : ''}</figcaption>
        </figure>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 text-[13px] text-[#3d3d39]">
        <ul className="space-y-1.5">
          {glassLegend.map(l => {
            const [n, rest] = [l.slice(0, l.indexOf(' — ')), l.slice(l.indexOf(' — ') + 3)]
            return (
              <li key={l} className="flex items-center gap-2">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#3d3d39] text-[12px] font-semibold">{n}</span>
                <span>{rest}</span>
              </li>
            )
          })}
        </ul>
        <ul className="space-y-1 border-t border-[#efefeb] pt-2 sm:border-t-0 sm:pt-0 sm:border-l sm:pl-3">
          {partsLegend.map(l => <li key={l} className="flex gap-2"><span className="text-[#9a9a95]">·</span><span>{l}</span></li>)}
        </ul>
      </div>
    </div>
  )
}

// Направление дуги от закрытого края двери к открытому: по знаку векторного произведения в SVG.
function arcSweep(d: { p: [number, number]; q: [number, number]; o: [number, number] }): 0 | 1 {
  const ax = d.q[0] - d.p[0], az = -(d.q[1] - d.p[1])
  const bx = d.o[0] - d.p[0], bz = -(d.o[1] - d.p[1])
  return ax * bz - az * bx > 0 ? 1 : 0
}

function Dim({ x1, x2, y, t, bold }: { x1: number; x2: number; y: number; t: string; bold?: boolean }) {
  // Размерная линия по ЕСКД: засечки под 45°, число над линией.
  return (
    <g stroke="#6b6b66" strokeWidth="1">
      <line x1={x1} y1={y} x2={x2} y2={y} />
      <line x1={x1} y1={y - 8} x2={x1} y2={y + 8} />
      <line x1={x2} y1={y - 8} x2={x2} y2={y + 8} />
      <line x1={x1 - 5} y1={y + 5} x2={x1 + 5} y2={y - 5} strokeWidth="1.8" />
      <line x1={x2 - 5} y1={y + 5} x2={x2 + 5} y2={y - 5} strokeWidth="1.8" />
      <text x={(x1 + x2) / 2} y={y - 7} textAnchor="middle" fontSize="18" fontWeight={bold ? 600 : 400} fill="#2b2b28" stroke="none">{t}</text>
    </g>
  )
}

function VDim({ x, y1, y2, t }: { x: number; y1: number; y2: number; t: string }) {
  return (
    <g stroke="#6b6b66" strokeWidth="1">
      <line x1={x} y1={y1} x2={x} y2={y2} />
      <line x1={x - 8} y1={y1} x2={x + 8} y2={y1} />
      <line x1={x - 8} y1={y2} x2={x + 8} y2={y2} />
      <line x1={x - 5} y1={y1 + 5} x2={x + 5} y2={y1 - 5} strokeWidth="1.8" />
      <line x1={x - 5} y1={y2 + 5} x2={x + 5} y2={y2 - 5} strokeWidth="1.8" />
      <text transform={`translate(${x - 8} ${(y1 + y2) / 2}) rotate(-90)`} textAnchor="middle" fontSize="18" fill="#2b2b28" stroke="none">{t}</text>
    </g>
  )
}

function Badge({ x, y, n, small }: { x: number; y: number; n: number; small?: boolean }) {
  const rr = small ? 14 : 18
  return (
    <g>
      <circle cx={x} cy={y} r={rr} fill="#fff" stroke={INK} strokeWidth="1.5" />
      <text x={x} y={y + (small ? 5 : 6)} textAnchor="middle" fontSize={small ? 15 : 18} fontWeight="600" fill={INK}>{n}</text>
    </g>
  )
}

function GlassPane({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="url(#ms-glass)" stroke={INK} strokeWidth="1.6" />
      <rect x={x + 3.5} y={y + 3.5} width={Math.max(0, w - 7)} height={Math.max(0, h - 7)} fill="none" stroke="#ffffff" strokeWidth="1.2" opacity="0.8" />
      <Glint x={x} y={y} w={w} h={h} />
    </g>
  )
}

function WallBand({ x, y, w, h, inner }: { x: number; y: number; w: number; h: number; inner: 'left' | 'right' }) {
  const lx = inner === 'left' ? x : x + w
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="url(#ms-hatch)" />
      <line x1={lx} y1={y} x2={lx} y2={y + h} stroke={INK} strokeWidth="2" />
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
