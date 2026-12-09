'use client'

import * as THREE from 'three'
import { Canvas, useThree } from '@react-three/fiber'
import { OrthographicCamera, Environment, Lightformer } from '@react-three/drei'
import { Suspense, useEffect, useMemo } from 'react'
import { Assembly3D, makeMetalMaterial } from './Partition3D'
import type { Assembly } from './scene/assembly'

// Слой монтажной схемы из 3D-модели: та же сборка, тот же металл и свет, но камера без
// перспективы — строго спереди или строго сверху. Рамка камеры задаётся в метрах сцены
// точно под рамку чертежа, поэтому профиль, петли, ручка и штанга ложатся под размеры
// и номера без подгонки. Стекло рисует сам чертёж (под этим слоем).
export type OrthoFrame = {
  view: 'front' | 'top'
  cx: number; cy: number      // центр кадра: front — x и высота (с поддоном), top — x и z
  halfW: number; halfH: number
}

const NO_GLASS = { color: '#ffffff', attenuation: '#ffffff', distance: 1 }

function Rig({ frame }: { frame: OrthoFrame }) {
  const { cx, cy, halfW, halfH, view } = frame
  // Снаружи кабины (−Z), как в 3D. Сверху «вверх кадра» — к задней стене (+Z).
  const front = view === 'front'
  const target = useMemo(() => (front ? new THREE.Vector3(cx, cy, 0) : new THREE.Vector3(cx, 0, cy)), [front, cx, cy])
  return (
    <OrthographicCamera makeDefault manual left={-halfW} right={halfW} top={halfH} bottom={-halfH} near={0.05} far={80}
      position={front ? [cx, cy, -30] : [cx, 30, cy]} up={front ? [0, 1, 0] : [0, 0, 1]}
      onUpdate={c => { c.lookAt(target); c.updateProjectionMatrix() }} />
  )
}

// Своё окружение для листа. Студия 3D светлая: на белом листе хром в ней отражает
// белое и пропадает. Здесь вокруг тёмно-серое с полосами софтбоксов — хром читается
// как хром (тёмный с бликами), матовые цвета остаются своими.
function SheetEnv() {
  return (
    <Environment resolution={256} frames={1}>
      <color attach="background" args={['#9a9ea5']} />
      <Lightformer form="rect" intensity={3} position={[0, 6, -2]} rotation={[Math.PI / 2, 0, 0]} scale={[10, 3, 1]} color="#ffffff" />
      <Lightformer form="rect" intensity={2.4} position={[0, 1, -8]} scale={[3, 1.2, 1]} color="#ffffff" />
      <Lightformer form="rect" intensity={2.2} position={[-2.5, 1.5, -6]} scale={[0.6, 8, 1]} color="#ffffff" />
      <Lightformer form="rect" intensity={1.8} position={[2.8, 1.5, -6]} scale={[0.4, 8, 1]} color="#f2f6ff" />
      <Lightformer form="rect" intensity={1} position={[1, 1.5, -6]} scale={[0.7, 8, 1]} color="#1e2024" />
      <Lightformer form="rect" intensity={1} position={[-5, 1.5, 0]} rotation={[0, Math.PI / 2, 0]} scale={[2, 8, 1]} color="#2a2c30" />
      <Lightformer form="rect" intensity={0.5} position={[0, -4, -3]} rotation={[-Math.PI / 2, 0, 0]} scale={[10, 4, 1]} color="#3c3f44" />
    </Environment>
  )
}

// Кадр рисуется по запросу: две схемы на странице не должны крутить GPU постоянно.
// Окружение для отражений металла собирается асинхронно — несколько дорисовок после старта.
function Warmup({ onReady }: { onReady?: () => void }) {
  const invalidate = useThree(s => s.invalidate)
  useEffect(() => {
    let n = 0
    const t = setInterval(() => {
      invalidate()
      if (++n === 3) onReady?.()
      if (n >= 12) clearInterval(t)
    }, 120)
    return () => clearInterval(t)
  }, [invalidate, onReady])
  return null
}

export function SheetEnvironment() { return <SheetEnv /> }

export default function SchemeOrtho({ assembly, finishId, finishHex, frame, onReady }: {
  assembly: Assembly; finishId: string; finishHex: string; frame: OrthoFrame; onReady?: () => void
}) {
  const metalMat = useMemo(() => makeMetalMaterial(finishId, finishHex), [finishId, finishHex])
  return (
    <Canvas
      frameloop="demand"
      dpr={[2, 3]}
      style={{ width: '100%', height: '100%', display: 'block', pointerEvents: 'none' }}
      gl={{ alpha: true, antialias: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1 }}
    >
      <Rig frame={frame} />
      <Warmup onReady={onReady} />
      <ambientLight intensity={0.35} />
      <directionalLight position={[2, 4, -6]} intensity={1.1} color="#fff6ea" />
      <directionalLight position={[-3, 3, -2]} intensity={0.45} color="#e6eeff" />
      <Suspense fallback={null}>
        <Assembly3D assembly={assembly} metalMat={metalMat} glassTint={NO_GLASS} noGlass />
        <SheetEnv />
      </Suspense>
    </Canvas>
  )
}
