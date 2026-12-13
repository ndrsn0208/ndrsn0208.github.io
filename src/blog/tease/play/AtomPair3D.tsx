import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import {
  buildHdrEnvTexture,
  fetchQMesh,
  getCyclesMaterial,
  getPBRMaterial,
  loadMaterialsManifest,
  loadStudioHdrBuffer,
  preloadAssemblyPackages,
} from './qmesh'
import type { AtomShowcaseAsset, AtomShowcasePair } from './types'

async function buildAssetGroup(asset: AtomShowcaseAsset, onTex: () => void): Promise<THREE.Group> {
  const pkgKeys: string[] = []
  if (asset.pkg) pkgKeys.push(asset.pkg)
  for (const ch of asset.chunks) {
    const sep = ch.mesh.indexOf('::')
    if (sep > 0) pkgKeys.push(ch.mesh.slice(0, sep))
  }
  await preloadAssemblyPackages(pkgKeys)

  const grp = new THREE.Group()
  const geos = await Promise.all(asset.chunks.map(ch => fetchQMesh(ch.mesh)))
  asset.chunks.forEach((ch, idx) => {
    const mat = ch.draw_meta
      ? getCyclesMaterial(ch.draw_meta, onTex)
      : getPBRMaterial(ch.mat, false, onTex)
    const mesh = new THREE.Mesh(geos[idx], mat)
    grp.add(mesh)
  })
  const box = new THREE.Box3().setFromObject(grp)
  const center = box.getCenter(new THREE.Vector3())
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  grp.position.sub(center)
  const targetRadius = 0.54
  const scale = sphere.radius > 1e-4 ? targetRadius / sphere.radius : 1
  const holder = new THREE.Group()
  holder.scale.setScalar(scale)
  holder.add(grp)
  return holder
}

interface Props {
  pair: AtomShowcasePair | null
}

export default function AtomPair3D({ pair }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [hovered, setHovered] = useState(false)
  const hoveredRef = useRef(false)
  hoveredRef.current = hovered

  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap || !pair) return

    let disposed = false
    let inView = true
    let dirty = true
    let spinUntil = performance.now() + 7500
    let lastRender = 0

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.0))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.12
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.setScissorTest(true)

    const mkScene = () => {
      const sc = new THREE.Scene()
      sc.add(new THREE.HemisphereLight(0xfffaf2, 0xbec5d0, 0.62))
      const k1 = new THREE.DirectionalLight(0xfff8ee, 1.75)
      k1.position.set(1.6, 2.3, 1.7)
      sc.add(k1)
      const k2 = new THREE.DirectionalLight(0xc2dcff, 0.62)
      k2.position.set(-1.5, 1.1, -1.2)
      sc.add(k2)
      const k3 = new THREE.DirectionalLight(0xffe6c4, 0.45)
      k3.position.set(0.3, -0.9, 1.3)
      sc.add(k3)
      return sc
    }

    const scL = mkScene()
    const scR = mkScene()
    const cam = new THREE.PerspectiveCamera(34, 1, 0.05, 10)
    cam.position.set(0.0, 0.6, 1.54)
    cam.lookAt(0, 0, 0)

    let grpL: THREE.Group | null = null
    let grpR: THREE.Group | null = null
    let envDisp: (() => void) | null = null

    const mark = () => { dirty = true }

    const resize = () => {
      const w = Math.max(2, wrap.clientWidth)
      const h = Math.max(2, wrap.clientHeight)
      renderer.setSize(w, h, false)
      dirty = true
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(wrap)

    const io = new IntersectionObserver(entries => {
      inView = entries[0]?.isIntersecting ?? true
      if (inView) dirty = true
    }, { threshold: 0.05 })
    io.observe(wrap)

    void loadStudioHdrBuffer().then(buf => {
      if (disposed) return
      const built = buildHdrEnvTexture(renderer, buf)
      envDisp = built.dispose
      scL.environment = built.env
      scR.environment = built.env
      dirty = true
    })

    void loadMaterialsManifest()
      .then(() =>
        Promise.all([
          pair.working ? buildAssetGroup(pair.working, mark) : Promise.resolve(null),
          pair.lure ? buildAssetGroup(pair.lure, mark) : Promise.resolve(null),
        ]),
      )
      .then(([l, r]) => {
        if (disposed) return
        grpL = l
        grpR = r
        if (grpL) { grpL.rotation.y = 0.45; scL.add(grpL) }
        if (grpR) { grpR.rotation.y = -0.35; scR.add(grpR) }
        spinUntil = performance.now() + 7500
        dirty = true
      })
      .catch(err => console.warn('AtomPair3D load err:', err))

    let raf = 0
    const tick = (now: number) => {
      if (disposed) return
      raf = requestAnimationFrame(tick)
      if (document.hidden || !inView) return
      const shouldSpin = hoveredRef.current || now < spinUntil
      if (shouldSpin && now - lastRender > 28) {
        if (grpL) grpL.rotation.y += 0.011
        if (grpR) grpR.rotation.y += 0.011
        dirty = true
      }
      if (!dirty) return
      const w = Math.max(2, wrap.clientWidth)
      const h = Math.max(2, wrap.clientHeight)
      const half = Math.floor(w / 2)
      const asp = Math.max(0.42, half / h)
      cam.aspect = asp
      const zoom = asp < 1.0 ? Math.min(1.65, 1.02 / asp) : 1.0
      cam.position.set(0.0, 0.6 * zoom, 1.54 * zoom)
      cam.lookAt(0, 0, 0)
      cam.updateProjectionMatrix()

      renderer.setViewport(0, 0, half, h)
      renderer.setScissor(0, 0, half, h)
      renderer.render(scL, cam)

      renderer.setViewport(half, 0, w - half, h)
      renderer.setScissor(half, 0, w - half, h)
      renderer.render(scR, cam)

      dirty = false
      lastRender = now
    }
    raf = requestAnimationFrame(tick)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      envDisp?.()
      renderer.dispose()
    }
  }, [pair])

  return (
    <div
      className="tease-atom-3d"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div ref={wrapRef} className="tease-atom-3d-stage">
        <canvas ref={canvasRef} className="tease-atom-3d-canvas" />
        <div className="tease-atom-3d-divider" aria-hidden="true" />
      </div>
      <div className="tease-atom-3d-captions">
        <div className="tease-atom-cap is-working">
          <span className="tease-cap-k">Non-typical substitute · Works</span>
          <strong>{pair?.working?.label_en ?? 'Loading…'}</strong>
        </div>
        <div className="tease-atom-cap">
          <span className="tease-cap-k">Sabotaged typical · Fails</span>
          <strong>{pair?.lure?.label_en ?? 'Loading…'}</strong>
        </div>
      </div>
    </div>
  )
}
