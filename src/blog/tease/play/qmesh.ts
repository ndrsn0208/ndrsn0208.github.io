import * as THREE from 'three'
import type { DrawMeta } from './types'

export const PLAY_BASE = '/blog-assets/tease/play'

interface MaterialSpec {
  rgb?: string
  orm?: string
  normal?: string
  roughness?: number
  metalness?: number
  transmission?: number
  ior?: number
  alpha?: number
  emissive?: [number, number, number]
}

const jsonGzCache = new Map<string, Promise<unknown>>()
const qmeshCache = new Map<string, Promise<THREE.BufferGeometry>>()
const texCache = new Map<string, THREE.Texture>()
const cyclesMatCache = new Map<string, THREE.Material>()
const pbrMatCache = new Map<string, THREE.Material>()

let materialsPromise: Promise<Record<string, MaterialSpec>> | null = null
let materialsMap: Record<string, MaterialSpec> = {}
let hdrBufPromise: Promise<ArrayBuffer> | null = null

const texLoader = new THREE.TextureLoader()

function isGzipBytes(u8: Uint8Array): boolean {
  return u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b
}

export async function fetchMaybeGzipBuffer(url: string): Promise<ArrayBuffer> {
  const resp = await fetch(url)
  if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`)
  const raw = await resp.arrayBuffer()
  const u8 = new Uint8Array(raw)
  if (!isGzipBytes(u8)) return raw
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('gzip')
    const stream = new Blob([u8]).stream().pipeThrough(ds)
    return await new Response(stream).arrayBuffer()
  }
  throw new Error('Browser does not support DecompressionStream("gzip")')
}

export function fetchJsonGz<T>(url: string): Promise<T> {
  if (!jsonGzCache.has(url)) {
    const p = fetchMaybeGzipBuffer(url).then(buf => {
      const txt = new TextDecoder('utf-8').decode(buf)
      return JSON.parse(txt) as T
    })
    jsonGzCache.set(url, p)
  }
  return jsonGzCache.get(url) as Promise<T>
}

export function loadMaterialsManifest(): Promise<Record<string, MaterialSpec>> {
  if (!materialsPromise) {
    materialsPromise = fetch(`${PLAY_BASE}/materials.json`)
      .then(r => (r.ok ? r.json() : {}))
      .then((m: Record<string, MaterialSpec>) => {
        materialsMap = m
        return m
      })
      .catch(() => ({}))
  }
  return materialsPromise
}

export function loadStudioHdrBuffer(): Promise<ArrayBuffer> {
  if (!hdrBufPromise) {
    hdrBufPromise = fetchMaybeGzipBuffer(`${PLAY_BASE}/room/studio.hdrbin.gz`)
  }
  return hdrBufPromise
}

export function buildHdrEnvTexture(
  renderer: THREE.WebGLRenderer,
  buf: ArrayBuffer,
): { env: THREE.Texture; bg: THREE.DataTexture; dispose: () => void } {
  const pmrem = new THREE.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()
  const tex = new THREE.DataTexture(new Uint16Array(buf), 512, 256, THREE.RGBAFormat, THREE.HalfFloatType)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.colorSpace = THREE.LinearSRGBColorSpace
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.needsUpdate = true
  const rt = pmrem.fromEquirectangular(tex)
  pmrem.dispose()
  return {
    env: rt.texture,
    bg: tex,
    dispose: () => {
      rt.dispose()
      tex.dispose()
    },
  }
}

/** Decode lossless-grade quantized binary `.qmesh.gz` -> Three.js Y-up BufferGeometry. */
export function decodeQMesh(buf: ArrayBuffer): THREE.BufferGeometry {
  const dv = new DataView(buf)
  let off = 0
  const nv = dv.getUint32(off, true); off += 4
  const nf = dv.getUint32(off, true); off += 4
  const flags = dv.getUint32(off, true); off += 4
  const hasUv = (flags & 1) !== 0
  const u32Idx = (flags & 2) !== 0

  const vxMin = dv.getFloat32(off, true); off += 4
  const vyMin = dv.getFloat32(off, true); off += 4
  const vzMin = dv.getFloat32(off, true); off += 4
  const vxScl = dv.getFloat32(off, true) / 65535; off += 4
  const vyScl = dv.getFloat32(off, true) / 65535; off += 4
  const vzScl = dv.getFloat32(off, true) / 65535; off += 4

  let uMin = 0, vMin = 0, uScl = 0, vScl = 0
  if (hasUv) {
    uMin = dv.getFloat32(off, true); off += 4
    vMin = dv.getFloat32(off, true); off += 4
    uScl = dv.getFloat32(off, true) / 65535; off += 4
    vScl = dv.getFloat32(off, true) / 65535; off += 4
  }

  const geo = new THREE.BufferGeometry()
  if (nv === 0 || nf === 0) return geo

  const vq = new Uint16Array(buf, off, nv * 3); off += nv * 3 * 2
  const nq = new Int8Array(buf, off, nv * 3); off += nv * 3

  const pos = new Float32Array(nv * 3)
  const nrm = new Float32Array(nv * 3)
  for (let i = 0; i < nv * 3; i += 3) {
    const mx = vxMin + vq[i] * vxScl
    const my = vyMin + vq[i + 1] * vyScl
    const mz = vzMin + vq[i + 2] * vzScl
    // MuJoCo Z-up -> Three.js Y-up: (x, y, z) -> (x, z, -y)
    pos[i] = mx
    pos[i + 1] = mz
    pos[i + 2] = -my

    const nx = nq[i] / 127
    const ny = nq[i + 1] / 127
    const nz = nq[i + 2] / 127
    nrm[i] = nx
    nrm[i + 1] = nz
    nrm[i + 2] = -ny
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))

  if (hasUv) {
    // Copy via DataView if unaligned (odd nv makes nq end on odd byte!)
    const uvs = new Float32Array(nv * 2)
    for (let i = 0; i < nv; i++) {
      const uq = dv.getUint16(off, true); off += 2
      const vqq = dv.getUint16(off, true); off += 2
      uvs[i * 2] = uMin + uq * uScl
      uvs[i * 2 + 1] = vMin + vqq * vScl
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  }

  const nIdx = nf * 3
  if (u32Idx) {
    const idx = new Uint32Array(nIdx)
    for (let i = 0; i < nIdx; i++) {
      idx[i] = dv.getUint32(off, true); off += 4
    }
    geo.setIndex(new THREE.BufferAttribute(idx, 1))
  } else {
    const idx = new Uint16Array(nIdx)
    for (let i = 0; i < nIdx; i++) {
      idx[i] = dv.getUint16(off, true); off += 2
    }
    geo.setIndex(new THREE.BufferAttribute(idx, 1))
  }

  geo.computeBoundingSphere()
  return geo
}

export function fetchQMesh(hash: string): Promise<THREE.BufferGeometry> {
  if (!qmeshCache.has(hash)) {
    const p = fetchMaybeGzipBuffer(`${PLAY_BASE}/meshes/${hash}.qmesh.gz`).then(decodeQMesh)
    qmeshCache.set(hash, p)
  }
  return qmeshCache.get(hash)!
}

function getCachedTex(url: string, srgb: boolean, flipY: boolean, onLoad?: () => void): THREE.Texture {
  const key = `${url}|${srgb ? 1 : 0}|${flipY ? 1 : 0}`
  let t = texCache.get(key)
  if (!t) {
    t = texLoader.load(url, () => onLoad?.())
    t.flipY = flipY
    t.wrapS = THREE.RepeatWrapping
    t.wrapT = THREE.RepeatWrapping
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
    t.anisotropy = 4
    texCache.set(key, t)
  } else if (onLoad) {
    queueMicrotask(onLoad)
  }
  return t
}

export function getCyclesMaterial(m: DrawMeta, onTexLoad?: () => void): THREE.Material {
  const key = `${m.draw_key}::${m.mat_kind}`
  const existing = cyclesMatCache.get(key)
  if (existing) return existing

  const base = `${PLAY_BASE}/draw/${m.draw_key}`
  let mat: THREE.Material

  if (m.mat_kind === 'flame') {
    const opts: THREE.MeshBasicMaterialParameters = {
      color: 0xffffff,
      transparent: true,
      opacity: Math.min(0.96, Math.max(0.68, m.alpha ?? 0.88)),
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }
    if (m.has_emi) opts.map = getCachedTex(`${base}/emissive.webp`, true, true, onTexLoad)
    else if (m.has_rgb) opts.map = getCachedTex(`${base}/rgb.webp`, true, true, onTexLoad)
    mat = new THREE.MeshBasicMaterial(opts)
  } else if (m.mat_kind === 'film') {
    const opts: THREE.MeshPhysicalMaterialParameters = {
      color: 0xeef3f8,
      transparent: true,
      opacity: Math.min(0.55, Math.max(0.32, m.alpha ?? 0.42)),
      roughness: 0.16,
      metalness: 0.0,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.4,
      depthWrite: false,
      side: THREE.DoubleSide,
    }
    if (m.has_rgb) opts.map = getCachedTex(`${base}/rgb.webp`, true, true, onTexLoad)
    if (m.has_nrm) {
      opts.normalMap = getCachedTex(`${base}/normal.webp`, false, true, onTexLoad)
      opts.normalScale = new THREE.Vector2(0.35, 0.35)
    }
    mat = new THREE.MeshPhysicalMaterial(opts)
  } else if (m.mat_kind === 'glass' || m.mat_kind === 'ice' || m.mat_kind === 'liquid') {
    const isIce = m.mat_kind === 'ice'
    const isLiq = m.mat_kind === 'liquid'
    const opts: THREE.MeshPhysicalMaterialParameters = {
      color: isIce ? 0xeaf6ff : isLiq ? 0xdcf4ff : 0xffffff,
      transmission: isIce ? 0.74 : isLiq ? 0.92 : Math.max(0.86, m.transmission ?? 0.9),
      ior: m.ior || (isIce ? 1.31 : isLiq ? 1.333 : 1.52),
      thickness: isIce ? 0.055 : 0.022,
      roughness: isIce ? 0.22 : Math.max(0.015, Math.min(0.16, m.roughness ?? 0.04)),
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: isIce ? 0.15 : 0.02,
      envMapIntensity: 1.7,
      attenuationColor: new THREE.Color(isIce ? 0xc8e7ff : isLiq ? 0x62b8e8 : 0xf4faf8),
      attenuationDistance: isIce ? 0.35 : 0.75,
      transparent: true,
      opacity: 1.0,
      side: THREE.DoubleSide,
    }
    if (m.has_rgb && !isLiq) opts.map = getCachedTex(`${base}/rgb.webp`, true, true, onTexLoad)
    if (m.has_nrm) {
      opts.normalMap = getCachedTex(`${base}/normal.webp`, false, true, onTexLoad)
      opts.normalScale = new THREE.Vector2(0.35, 0.35)
    }
    mat = new THREE.MeshPhysicalMaterial(opts)
  } else {
    const opts: THREE.MeshStandardMaterialParameters = {
      color: 0xffffff,
      roughness: 0.55,
      metalness: 0.1,
      envMapIntensity: 1.12,
      side: THREE.DoubleSide,
    }
    if (m.has_rgb) opts.map = getCachedTex(`${base}/rgb.webp`, true, true, onTexLoad)
    if (m.has_orm) {
      const orm = getCachedTex(`${base}/orm.webp`, false, true, onTexLoad)
      opts.roughnessMap = orm
      opts.metalnessMap = orm
      opts.roughness = 1.0
      opts.metalness = 1.0
    }
    if (m.has_nrm) opts.normalMap = getCachedTex(`${base}/normal.webp`, false, true, onTexLoad)
    if (m.has_emi) {
      opts.emissive = new THREE.Color(0xffffff)
      opts.emissiveMap = getCachedTex(`${base}/emissive.webp`, true, true, onTexLoad)
      opts.emissiveIntensity = Math.max(1.4, (m.emissive_scale || 0.6) * 2.4)
    }
    mat = new THREE.MeshStandardMaterial(opts)
  }

  cyclesMatCache.set(key, mat)
  return mat
}

export function getPBRMaterial(matName: string, cloneUnique = false, onTexLoad?: () => void): THREE.MeshPhysicalMaterial {
  if (!cloneUnique) {
    const cached = pbrMatCache.get(matName)
    if (cached) return cached as THREE.MeshPhysicalMaterial
  }
  const spec = materialsMap[matName] || {
    roughness: 0.55,
    metalness: 0.0,
    transmission: 0.0,
    ior: 1.45,
    alpha: 1.0,
    emissive: [0, 0, 0] as [number, number, number],
  }
  const isGlass = (spec.transmission ?? 0) > 0.35

  let mat: THREE.MeshPhysicalMaterial
  if (isGlass) {
    const colHex =
      matName === 'ice'
        ? 0xc8eeff
        : matName === 'sapphire_gem'
          ? 0x2664f0
          : matName === 'emerald_gem'
            ? 0x18b862
            : matName === 'ruby_gem'
              ? 0xd91f38
              : 0xeaf8ff
    const isGem = matName.endsWith('_gem')
    mat = new THREE.MeshPhysicalMaterial({
      color: colHex,
      roughness: Math.max(0.03, spec.roughness ?? 0.05),
      metalness: spec.metalness || 0.0,
      transmission: Math.min(0.92, spec.transmission ?? 0.85),
      ior: spec.ior || 1.5,
      thickness: isGem ? 0.04 : 0.018,
      transparent: true,
      opacity: isGem ? 0.9 : matName === 'ice' ? 0.72 : 0.34,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.9,
      depthWrite: isGem,
    })
  } else {
    const rgbTex = spec.rgb ? getCachedTex(`${PLAY_BASE}/${spec.rgb}`, true, true, onTexLoad) : null
    const ormTex = spec.orm ? getCachedTex(`${PLAY_BASE}/${spec.orm}`, false, true, onTexLoad) : null
    const nrmTex = spec.normal ? getCachedTex(`${PLAY_BASE}/${spec.normal}`, false, true, onTexLoad) : null
    const isCeramic = matName.startsWith('ceramic_')
    const em = spec.emissive ?? [0, 0, 0]
    mat = new THREE.MeshPhysicalMaterial({
      map: rgbTex,
      roughnessMap: ormTex,
      metalnessMap: ormTex,
      aoMap: ormTex,
      normalMap: nrmTex,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: ormTex ? 1.0 : spec.roughness ?? 0.55,
      metalness: (spec.metalness ?? 0) > 0.05 ? (ormTex ? 1.0 : spec.metalness ?? 0.8) : 0.0,
      clearcoat: isCeramic ? 0.72 : (spec.metalness ?? 0) > 0.7 ? 0.18 : 0.0,
      clearcoatRoughness: isCeramic ? 0.14 : 0.25,
      envMapIntensity: (spec.metalness ?? 0) > 0.4 ? 1.4 : 0.95,
      emissive: new THREE.Color(em[0], em[1], em[2]),
      emissiveIntensity: em[0] > 0.1 ? 2.6 : 0.0,
    })
  }

  if (!cloneUnique) pbrMatCache.set(matName, mat)
  return mat
}

export function makeWaterNormalTexture(): THREE.CanvasTexture {
  const sz = 256
  const c = document.createElement('canvas')
  c.width = sz
  c.height = sz
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(sz, sz)
  for (let y = 0; y < sz; y++) {
    for (let x = 0; x < sz; x++) {
      const u = (x / sz) * Math.PI * 2
      const v = (y / sz) * Math.PI * 2
      const dx = Math.cos(u * 4 + v * 2) * 0.25 + Math.cos(u * 7 - v * 5) * 0.14
      const dy = Math.sin(v * 4 - u * 3) * 0.25 + Math.sin(u * 6 + v * 7) * 0.14
      const i = (y * sz + x) * 4
      img.data[i] = Math.floor((dx * 0.5 + 0.5) * 255)
      img.data[i + 1] = Math.floor((dy * 0.5 + 0.5) * 255)
      img.data[i + 2] = 248
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = THREE.RepeatWrapping
  t.wrapT = THREE.RepeatWrapping
  t.repeat.set(2, 2)
  return t
}

export function makeContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62)
  g.addColorStop(0.0, 'rgba(0,0,0,0.34)')
  g.addColorStop(0.55, 'rgba(0,0,0,0.12)')
  g.addColorStop(1.0, 'rgba(0,0,0,0.0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(c)
}
