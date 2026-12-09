'use client'

import * as THREE from 'three'
import { Canvas, useThree } from '@react-three/fiber'
import { PerspectiveCamera } from '@react-three/drei'
import { Suspense, useEffect, useMemo } from 'react'
import { Assembly3D, makeMetalMaterial } from './Partition3D'
import { SheetEnvironment } from './SchemeOrtho'
import type { Assembly } from './scene/assembly'

// «Узел» монтажного листа: та же 3D-сборка, камера вплотную к одной детали, взгляд
// снаружи кабины под углом — петля видна петлёй, ручка ручкой, как в 3D-модели.
// Соседнее стекло — полупрозрачной плитой, чтобы было видно, на что деталь посажена.
function Warm() {
  const invalidate = useThree(s => s.invalidate)
  useEffect(() => {
    let n = 0
    const t = setInterval(() => { invalidate(); if (++n >= 10) clearInterval(t) }, 120)
    return () => clearInterval(t)
  }, [invalidate])
  return null
}

export default function SchemeDetail({ assembly, finishId, finishHex, at, dist = 0.3 }: {
  assembly: Assembly; finishId: string; finishHex: string; at: [number, number, number]; dist?: number
}) {
  const metalMat = useMemo(() => makeMetalMaterial(finishId, finishHex), [finishId, finishHex])
  const lift = assembly.niche.trayH
  const target = useMemo(() => new THREE.Vector3(at[0], at[1] + lift, at[2]), [at, lift])
  // Снаружи (−Z), чуть сбоку к центру кабины и сверху.
  const side = at[0] > assembly.niche.w / 2 ? -1 : 1
  const pos: [number, number, number] = [at[0] + side * dist * 0.55, at[1] + lift + dist * 0.32, at[2] - dist * 0.78]
  return (
    <Canvas frameloop="demand" dpr={[2, 3]}
      style={{ width: '100%', height: '100%', display: 'block', pointerEvents: 'none' }}
      gl={{ alpha: true, antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1 }}>
      <PerspectiveCamera makeDefault manual fov={28} near={0.01} far={20} position={pos} aspect={1}
        onUpdate={c => { c.lookAt(target); c.updateProjectionMatrix() }} />
      <Warm />
      <ambientLight intensity={0.4} />
      <directionalLight position={[pos[0] + 1, pos[1] + 2, pos[2] - 1]} intensity={1.2} color="#fff6ea" />
      <Suspense fallback={null}>
        <Assembly3D assembly={assembly} metalMat={metalMat} glassTint={{ color: '#fff', attenuation: '#fff', distance: 1 }} simpleGlass />
        <SheetEnvironment />
      </Suspense>
    </Canvas>
  )
}
