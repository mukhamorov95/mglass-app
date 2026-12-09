'use client'

import dynamic from 'next/dynamic'
import { useMemo, useState } from 'react'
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

// Слой из 3D-модели (WebGL) — только в браузере. Пока он не готов или WebGL нет,
// на схеме стоят условные знаки фурнитуры.
const SchemeOrtho = dynamic(() => import('./SchemeOrtho'), { ssr: false, loading: () => null })
const SchemeDetail = dynamic(() => import('./SchemeDetail'), { ssr: false, loading: () => null })
// Сколько метров кадра нужно детали: длинная ручка требует отъехать дальше.
const DETAIL_DIST: Record<string, number> = { sd210: 0.42, kupe: 0.5, roller: 0.3, balge: 0.3, dessau: 0.3 }

const HW_LABEL: Record<string, string> = {
  balge: 'Петля', dessau: 'Петля', sd210: 'Ручка-скоба', kupe: 'Ручка-купе', roller: 'Ролик',
  kp006: 'Держатель (стекло)', kp002: 'Крепление к стене', kp001: 'Угловое крепление', connector: 'Соединитель трубы',
}
const ROLE_LABEL: Record<string, string> = { fixed: 'Неподвижное стекло', door: 'Дверь', return: 'Боковое стекло' }

export function schemeData(a: Assembly, handleShape?: string) {
  // Нумерация слева направо так, как кабину видно снаружи (как в 3D): снаружи смотрят
  // в сторону +Z, и правая рука — это −X, поэтому слева — стекло с бо́льшим X.
  const segs: Seg[] = a.glass.map(g => {
    const d = dirOf(g.rotY), L = g.size[0] / 2
    return { n: 0, role: g.role, a: [g.pos[0] - d[0] * L, g.pos[2] - d[1] * L], b: [g.pos[0] + d[0] * L, g.pos[2] + d[1] * L], w: g.size[0] }
  })
  const order = segs.map((s, i) => ({ i, x: Math.max(s.a[0], s.b[0]) })).sort((p, q) => q.x - p.x)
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

export function MountingScheme({ model, dims, thickness, variant, finishHex, finishId, choice }: {
  model: MModel; dims: MDims; thickness: number; variant?: MVariant; finishHex: string; finishId?: string; choice?: HardwareChoice
}) {
  // Схема — с закрытой дверью: на листе дверь закрыта, открывание показано пунктиром и дугой.
  // Две сборки из одной функции: чертёжная (без паспортов — узлы на кромках, по ним
  // считаются номера, открывание, состав) и та, что рисует 3D-слой, — с выбранными
  // клиентом петлями и ручкой, ровно как в 3D-модели.
  const a = useMemo(() => buildFromModel(model, dims, thickness, false, {}, variant ?? {}), [model, dims, thickness, variant])
  const a3 = useMemo(() => buildFromModel(model, dims, thickness, false, choice ?? {}, variant ?? {}), [model, dims, thickness, variant, choice])
  const handleShape = choice?.handle ?? 'handle-bar'
  const { segs, legend } = useMemo(() => schemeData(a, handleShape), [a, handleShape])
  const [frontReady, setFrontReady] = useState(false)
  const [topReady, setTopReady] = useState(false)
  const hw = finishHex
  const W = a.niche.w, D = a.niche.depth, H = Math.max(...a.glass.map(g => g.pos[1] + g.size[1] / 2), dims.height / MM)
  const lift = a.niche.trayH   // 3D поднимает кабину на поддон

  // ── Вид спереди: стёкла, чьи плоскости смотрят на камеру (поворот ≈ 0 или π) ──
  const front = a.glass.filter(g => Math.abs(Math.sin(g.rotY)) < 0.2)
  const fx = (g: Assembly['glass'][number]) => [g.pos[0] - g.size[0] / 2, g.pos[0] + g.size[0] / 2] as const
  const segNo = (key: string) => {
    const g = a.glass.find(q => q.key === key); if (!g) return 0
    const i = a.glass.indexOf(g); return segs[i]?.n ?? 0
  }
  // Боковые и диагональные стёкла — «развёрткой» рядом с фасадом (со стороны −X в
  // координатах сцены, то есть слева на листе: снаружи сторона +X кабины — слева).
  const GAP = 0.3
  const sides = a.glass.filter(g => !front.includes(g)).sort((p, q) => segNo(p.key) - segNo(q.key)).map((g, i, arr) => {
    const x0 = W + GAP + arr.slice(0, i).reduce((t, q) => t + q.size[0] + GAP, 0)
    return { g, x0, x1: x0 + g.size[0], y0: g.pos[1] - g.size[1] / 2, y1: g.pos[1] + g.size[1] / 2 }
  })
  const totalW = sides.length ? sides[sides.length - 1].x1 : W

  // Лист рассчитан на телефон: ширина 600 единиц ≈ 340 px, поэтому шрифт 18 читается.
  const EW = 600, pL = 78, pR = 28, pT = 44, pB = 104
  const s = Math.min((EW - pL - pR) / Math.max(totalW, 0.3), 560 / Math.max(H, 0.3))
  const EH = Math.round(pT + H * s + pB)
  const ox = Math.max(0, (EW - pL - pR - totalW * s) / 2)
  // Взгляд снаружи: X сцены растёт справа налево.
  const X = (x: number) => pL + ox + (totalW - x) * s, Y = (y: number) => pT + (H - y) * s
  const frontFrame = { view: 'front' as const, cx: totalW - (EW / 2 - pL - ox) / s, cy: H - (EH / 2 - pT) / s + lift, halfW: EW / 2 / s, halfH: EH / 2 / s }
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
  const swings = front.filter(g => g.role === 'door').map(g => {
    const hinges = a.hardware.filter(h => h.key.startsWith(`${g.key}-h`))
    if (!hinges.length) return null
    const [l, rr] = fx(g), he = doorEdge(hinges[0].pos[0], hinges[0].key)
    const free = Math.abs(he - l) < Math.abs(he - rr) ? rr : l
    return { he, free, y0: g.pos[1] - g.size[1] / 2, y1: g.pos[1] + g.size[1] / 2, key: g.key }
  }).filter(Boolean) as { he: number; free: number; y0: number; y1: number; key: string }[]

  // ── План ──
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
  const PW = 600, ppL = 70, ppR = 40, ppT = 76, ppB = 34
  const ps = Math.min((PW - ppL - ppR) / Math.max(x1 - x0, 0.3), 440 / Math.max(z1 - z0, 0.3))
  const PH = Math.round((z1 - z0) * ps + ppT + ppB)
  const pox = ((PW - ppL - ppR) - (x1 - x0) * ps) / 2
  // Сверху, лицом к кабине снаружи: X растёт справа налево, задняя стена — вверху.
  const PX = (x: number) => ppL + pox + (x1 - x) * ps, PY = (z: number) => ppT + (z1 - z) * ps
  const topFrame = { view: 'top' as const, cx: x1 - (PW / 2 - ppL - pox) / ps, cy: z1 - (PH / 2 - ppT) / ps, halfW: PW / 2 / ps, halfH: PH / 2 / ps }
  const GT = 9
  const glassLegend = legend.filter(l => /^\d+ — /.test(l))
  const partsLegend = legend.filter(l => !/^\d+ — /.test(l))
  const fid = finishId ?? 'chrome'
  // Узлы: по одной детали каждого вида из сборки с выбором клиента.
  const details = (() => {
    const seen = new Set<string>()
    return a3.hardware.filter(h => !h.mirrorOf && h.model !== 'cap' && !seen.has(h.model) && (seen.add(h.model), true)).map(h => ({
      key: h.key, at: h.pos, dist: DETAIL_DIST[h.model] ?? 0.3,
      label: h.model === 'sd210' && handleShape === 'handle-knob' ? 'Ручка-кноб' : HW_LABEL[h.model] ?? h.model,
    }))
  })()

  return (
    <div className="bg-white border border-[#e4e4e0] rounded-xl p-3 sm:p-4 space-y-3">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <p className="text-[15px] font-semibold text-[#111110]">Монтажная схема · {model.code} {model.name}</p>
        <p className="text-[12px] text-[#9a9a95]">Вид снаружи, как в 3D · размеры в мм, итоговые — по замеру</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 items-start">
        <figure className="rounded-lg bg-[#fbfbfa] border border-[#efefeb]">
          <div className="relative">
            {/* слой 1 — чертёж: стены, пол, поддон, стекло */}
            <svg viewBox={`0 0 ${EW} ${EH}`} className="block w-full h-auto" aria-hidden="true">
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
              {a.niche.walls.left && <WallBand x={X(0)} y={Y(H) - 16} w={18} h={H * s + 16} inner="left" />}
              {a.niche.walls.right && <WallBand x={X(W) - 18} y={Y(H) - 16} w={18} h={H * s + 16} inner="right" />}
              <rect x={X(W) - 24} y={Y(0)} width={W * s + 48} height={10} fill="url(#ms-hatch)" />
              <line x1={X(W) - 24} y1={Y(0)} x2={X(0) + 24} y2={Y(0)} stroke={INK} strokeWidth="2" />
              {trayTop > 0 && <rect x={X(W)} y={Y(trayTop)} width={W * s} height={trayTop * s} fill="#efeeea" stroke="#c9c8c2" strokeWidth="1" />}
              {front.map(g => {
                const [gx0, gx1] = fx(g), y0 = g.pos[1] - g.size[1] / 2, y1 = g.pos[1] + g.size[1] / 2
                return <GlassPane key={g.key} x={X(gx1)} y={Y(y1)} w={(gx1 - gx0) * s} h={(y1 - y0) * s} />
              })}
              {sides.map(sd => (
                <g key={`s-${sd.g.key}`}>
                  <GlassPane x={X(sd.x1)} y={Y(sd.y1)} w={(sd.x1 - sd.x0) * s} h={(sd.y1 - sd.y0) * s} />
                  <line x1={X(sd.x1) - 8} y1={Y(0)} x2={X(sd.x0) + 8} y2={Y(0)} stroke={INK} strokeWidth="2" />
                </g>
              ))}
            </svg>
            {/* слой 2 — профиль, петли, ручка, штанга из 3D-модели */}
            <div className="absolute inset-0">
              <SchemeOrtho assembly={a3} finishId={fid} finishHex={finishHex} frame={frontFrame} onReady={() => setFrontReady(true)} />
            </div>
            {/* слой 3 — размеры, номера, открывание */}
            <svg viewBox={`0 0 ${EW} ${EH}`} className="absolute inset-0 w-full h-full" role="img" aria-label="Вид спереди с размерами">
              {!frontReady && a.metal.filter(m => Math.abs(Math.sin(m.rotY)) < 0.2).map(m => (
                m.kind === 'post'
                  ? <rect key={m.key} x={X(m.pos[0]) - 3.5} y={Y(m.pos[1] + m.size[1] / 2)} width={7} height={m.size[1] * s} fill={hw} stroke={INK} strokeWidth="0.8" />
                  : <rect key={m.key} x={X(m.pos[0] + m.size[0] / 2)} y={Y(m.pos[1]) - (m.kind === 'rail' ? 4.5 : 3)} width={m.size[0] * s} height={m.kind === 'rail' ? 9 : 6} rx={m.kind === 'rail' ? 3 : 0} fill={hw} stroke={INK} strokeWidth="0.8" />
              ))}
              {!frontReady && a.hardware.filter(h => !h.mirrorOf && Math.abs(Math.sin(h.rotY)) < 0.2 && h.model !== 'cap').map(h => {
                const cy = Y(h.pos[1])
                if (h.model === 'balge' || h.model === 'dessau') {
                  const ex = doorEdge(h.pos[0], h.key)
                  return <HingeGlyph key={h.key} x={X(ex)} y={cy} u={u} fill={hw} wall={atWall(ex)} wallLeft={X(ex) < EW / 2} />
                }
                if (h.model === 'sd210') return handleShape === 'handle-knob'
                  ? <KnobGlyph key={h.key} x={X(h.pos[0])} y={cy} u={u} fill={hw} />
                  : <BarHandleGlyph key={h.key} x={X(h.pos[0])} y={cy} u={u} fill={hw} />
                if (h.model === 'kupe') return <rect key={h.key} x={X(h.pos[0]) - 20 * u} y={cy - 70 * u} width={40 * u} height={140 * u} rx={20 * u} fill={hw} stroke={INK} strokeWidth="0.9" />
                if (h.model === 'roller') return <circle key={h.key} cx={X(h.pos[0])} cy={cy} r={22 * u} fill={hw} stroke={INK} strokeWidth="0.9" />
                return <ClampGlyph key={h.key} x={X(h.pos[0])} y={cy} u={u} fill={hw} />
              })}
              {swings.map(sw => (
                <g key={`sw-${sw.key}`} stroke="#e8553a" strokeWidth="1.4" strokeDasharray="7 5" fill="none" opacity="0.85">
                  <line x1={X(sw.free)} y1={Y(sw.y1) + 4} x2={X(sw.he)} y2={Y((sw.y0 + sw.y1) / 2)} />
                  <line x1={X(sw.free)} y1={Y(sw.y0) - 4} x2={X(sw.he)} y2={Y((sw.y0 + sw.y1) / 2)} />
                </g>
              ))}
              {front.map(g => {
                const [gx0, gx1] = fx(g)
                return <Badge key={`n-${g.key}`} x={X((gx0 + gx1) / 2)} y={Y(H * 0.55)} n={segNo(g.key)} />
              })}
              {sides.map(sd => (
                <g key={`sn-${sd.g.key}`}>
                  <Badge x={X((sd.x0 + sd.x1) / 2)} y={Y(H * 0.55)} n={segNo(sd.g.key)} />
                  <Dim x1={X(sd.x1)} x2={X(sd.x0)} y={Y(0) + 36} t={String(r(sd.x1 - sd.x0))} />
                  <text x={X((sd.x0 + sd.x1) / 2)} y={Y(sd.y1) - 12} textAnchor="middle" fontSize="15" fill="#6b6b66">{sd.g.role === 'return' || Math.abs(Math.cos(sd.g.rotY)) < 0.2 ? 'боковое' : 'по диагонали'}</text>
                </g>
              ))}
              {front.length > 1 && front.map(g => {
                const [gx0, gx1] = fx(g)
                return <Dim key={`d-${g.key}`} x1={X(gx1)} x2={X(gx0)} y={Y(0) + 36} t={String(r(gx1 - gx0))} />
              })}
              <Dim x1={X(W)} x2={X(0)} y={Y(0) + (front.length > 1 ? 74 : 36)} t={`${r(W)}`} bold />
              <VDim x={X(totalW) - 44} y1={Y(0)} y2={Y(H)} t={`${r(H)}`} />
            </svg>
          </div>
          <figcaption className="px-3 pb-2 text-[12px] text-[#6b6b66]">Вид спереди{swings.length ? ' · пунктир — сторона открывания' : ''}</figcaption>
        </figure>

        <figure className="rounded-lg bg-[#fbfbfa] border border-[#efefeb]">
          <div className="relative">
            <svg viewBox={`0 0 ${PW} ${PH}`} className="block w-full h-auto" aria-hidden="true">
              <defs>
                <pattern id="ms-hatch-p" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <line x1="0" y1="0" x2="0" y2="7" stroke="#b9b9b3" strokeWidth="1.4" />
                </pattern>
              </defs>
              <rect x={PX(W) + 3} y={PY(D) + 3} width={W * ps - 6} height={D * ps - 6} rx="10" fill="#f1f0ec" stroke="#d2d1cb" strokeWidth="1.2" />
              <circle cx={PX(W / 2)} cy={PY(D * 0.55)} r="11" fill="#fff" stroke="#c9c8c2" strokeWidth="1.2" />
              <circle cx={PX(W / 2)} cy={PY(D * 0.55)} r="5" fill="none" stroke="#c9c8c2" strokeWidth="1" />
              {a.niche.walls.back && <rect x={PX(W) - 16} y={PY(D) - 16} width={W * ps + 32} height={16} fill="url(#ms-hatch-p)" />}
              {a.niche.walls.left && <rect x={PX(0)} y={PY(D) - 16} width={16} height={D * ps + 16} fill="url(#ms-hatch-p)" />}
              {a.niche.walls.right && <rect x={PX(W) - 16} y={PY(D) - 16} width={16} height={D * ps + 16} fill="url(#ms-hatch-p)" />}
              {a.niche.walls.back && <line x1={PX(W) - 16} y1={PY(D)} x2={PX(0) + 16} y2={PY(D)} stroke={INK} strokeWidth="2" />}
              {a.niche.walls.left && <line x1={PX(0)} y1={PY(D) - 16} x2={PX(0)} y2={PY(0)} stroke={INK} strokeWidth="2" />}
              {a.niche.walls.right && <line x1={PX(W)} y1={PY(D) - 16} x2={PX(W)} y2={PY(0)} stroke={INK} strokeWidth="2" />}
              {doorArcs.map((d, i) => {
                const P = [PX(d.p[0]), PY(d.p[1])], Q = [PX(d.q[0]), PY(d.q[1])], O = [PX(d.o[0]), PY(d.o[1])]
                const sweep = (Q[0] - P[0]) * (O[1] - P[1]) - (Q[1] - P[1]) * (O[0] - P[0]) > 0 ? 1 : 0
                return (
                  <g key={i} fill="none" stroke="#e8553a" strokeWidth="1.5" strokeDasharray="7 5">
                    <line x1={P[0]} y1={P[1]} x2={O[0]} y2={O[1]} strokeDasharray="none" strokeWidth="3" opacity="0.35" />
                    <path d={`M ${Q[0]} ${Q[1]} A ${d.len * ps} ${d.len * ps} 0 0 ${sweep} ${O[0]} ${O[1]}`} />
                  </g>
                )
              })}
              {segs.map((sg, i) => (
                <g key={i}>
                  <line x1={PX(sg.a[0])} y1={PY(sg.a[1])} x2={PX(sg.b[0])} y2={PY(sg.b[1])} stroke={INK} strokeWidth={GT + 2.4} />
                  <line x1={PX(sg.a[0])} y1={PY(sg.a[1])} x2={PX(sg.b[0])} y2={PY(sg.b[1])} stroke="#d6ebea" strokeWidth={GT} />
                </g>
              ))}
            </svg>
            <div className="absolute inset-0">
              <SchemeOrtho assembly={a3} finishId={fid} finishHex={finishHex} frame={topFrame} onReady={() => setTopReady(true)} />
            </div>
            <svg viewBox={`0 0 ${PW} ${PH}`} className="absolute inset-0 w-full h-full" role="img" aria-label="План сверху с открыванием двери">
              <defs><marker id="ms-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#e8553a" /></marker></defs>
              {!topReady && doorArcs.map((d, i) => <circle key={`hp-${i}`} cx={PX(d.p[0])} cy={PY(d.p[1])} r="6" fill={hw} stroke={INK} strokeWidth="1.2" />)}
              {segs.map((sg, i) => {
                const mx = (sg.a[0] + sg.b[0]) / 2, mz = (sg.a[1] + sg.b[1]) / 2
                // номер — внутрь кабины от стекла, на листе (X зеркален)
                const sx = PX(mx), sy = PY(mz), cxp = PX(W / 2), cyp = PY(D / 2)
                const dx = cxp - sx, dy = cyp - sy, dl = Math.hypot(dx, dy) || 1
                return <Badge key={i} x={sx + dx / dl * 30} y={sy + dy / dl * 30} n={sg.n} small />
              })}
              {slides.map((sl, i) => (
                <line key={i} x1={PX(sl.from[0] + sl.in[0])} y1={PY(sl.from[1] + sl.in[1])} x2={PX(sl.to[0] + sl.in[0])} y2={PY(sl.to[1] + sl.in[1])}
                  stroke="#e8553a" strokeWidth="1.8" strokeDasharray="7 5" markerEnd="url(#ms-arr)" />
              ))}
              <Dim x1={PX(W)} x2={PX(0)} y={PY(D) - 44} t={`${r(W)}`} />
              <VDim x={PX(x1) - 40} y1={PY(0)} y2={PY(D)} t={`${r(D)}`} />
            </svg>
          </div>
          <figcaption className="px-3 pb-2 text-[12px] text-[#6b6b66]">План сверху{doorArcs.length ? ' · дуга — открывание двери' : slides.length ? ' · стрелка — куда отъезжает дверь' : ''}</figcaption>
        </figure>
      </div>
      {details.length > 0 && (
        <div>
          <p className="text-[13px] font-medium text-[#3d3d39] mb-2">Узлы — как в 3D-модели</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {details.map(d => (
              <figure key={d.key} className="rounded-lg bg-[#fbfbfa] border border-[#efefeb] overflow-hidden">
                <div className="aspect-square bg-gradient-to-b from-[#f7f7f5] to-[#ecebe7]">
                  <SchemeDetail assembly={a3} finishId={fid} finishHex={finishHex} at={d.at} dist={d.dist} />
                </div>
                <figcaption className="px-2 py-1.5 text-[12px] text-[#3d3d39]">{d.label}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}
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
