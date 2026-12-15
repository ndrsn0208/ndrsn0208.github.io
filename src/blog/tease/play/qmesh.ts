import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import type { DrawMeta, PlaySceneManifest, RoomName } from './types'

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

interface BinaryPkgHeader {
  glb?: [number, number]
  tex?: Record<string, [number, number]>
}

const jsonGzCache = new Map<string, Promise<unknown>>()
const apkgPromises = new Map<string, Promise<void>>()
const meshGeoCache = new Map<string, THREE.BufferGeometry>()
const cyclesTexCache = new Map<string, THREE.Texture>()
const pbrTexCache = new Map<string, THREE.Texture>()
const cyclesMatCache = new Map<string, THREE.Material>()
const pbrMatCache = new Map<string, THREE.Material>()
const hdrBufCache = new Map<RoomName, Promise<ArrayBuffer>>()

let materialsPromise: Promise<Record<string, MaterialSpec>> | null = null
let materialsMap: Record<string, MaterialSpec> = {}
let scenesBundlePromise: Promise<Record<string, PlaySceneManifest>> | null = null
let pandaGlbPromise: Promise<THREE.Group> | null = null

const gltfLoader = new GLTFLoader()
gltfLoader.setMeshoptDecoder(MeshoptDecoder)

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

export function loadScenesBundle(): Promise<Record<string, PlaySceneManifest>> {
  if (!scenesBundlePromise) {
    scenesBundlePromise = fetchJsonGz<Record<string, PlaySceneManifest>>(`${PLAY_BASE}/scenes_bundle.json.gz`)
  }
  return scenesBundlePromise
}

export async function loadSceneManifest(slug: string): Promise<PlaySceneManifest> {
  const bundle = await loadScenesBundle()
  const man = bundle[slug]
  if (!man) throw new Error(`Scene not found in bundle: ${slug}`)
  return man
}

function decodeWebpRange(
  raw: ArrayBuffer,
  baseOff: number,
  range: [number, number],
  srgb: boolean,
  repeat: boolean,
): Promise<THREE.Texture | null> {
  const blob = new Blob([new Uint8Array(raw, baseOff + range[0], range[1])], { type: 'image/webp' })
  const url = URL.createObjectURL(blob)
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      const t = new THREE.Texture(img)
      // glTF/trimesh GLB UV origin is top-left (flipY = false for exact Cycles & procedural UV alignment)
      t.flipY = false
      t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
      t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
      t.anisotropy = 8
      t.needsUpdate = true
      resolve(t)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    img.src = url
  })
}

export function loadMaterialsManifest(): Promise<Record<string, MaterialSpec>> {
  if (!materialsPromise) {
    materialsPromise = Promise.all([
      fetch(`${PLAY_BASE}/materials.json`).then(r => (r.ok ? r.json() : {})),
      fetch(`${PLAY_BASE}/materials_bundle.pkg`).then(r => (r.ok ? r.arrayBuffer() : null)),
    ])
      .then(async ([m, pkgBuf]: [Record<string, MaterialSpec>, ArrayBuffer | null]) => {
        materialsMap = m || {}
        if (pkgBuf && pkgBuf.byteLength > 8) {
          const hdrLen = new DataView(pkgBuf, 0, 4).getUint32(0, true)
          const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(pkgBuf, 4, hdrLen))) as BinaryPkgHeader
          const baseOff = 4 + hdrLen
          const texMap = hdr.tex || {}
          await Promise.all(
            Object.entries(texMap).map(async ([k, range]) => {
              const srgb = k.endsWith('/rgb')
              const t = await decodeWebpRange(pkgBuf, baseOff, range, srgb, true)
              if (t) pbrTexCache.set(k, t)
            }),
          )
        }
        return materialsMap
      })
      .catch(() => ({}))
  }
  return materialsPromise
}

export function loadRoomHdrBuffer(room: RoomName): Promise<ArrayBuffer> {
  if (!hdrBufCache.has(room)) {
    hdrBufCache.set(room, fetchMaybeGzipBuffer(`${PLAY_BASE}/room/${room}.hdrbin.gz`))
  }
  return hdrBufCache.get(room)!
}

export function loadStudioHdrBuffer(): Promise<ArrayBuffer> {
  return loadRoomHdrBuffer('studio')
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

export function loadPandaGlb(): Promise<THREE.Group> {
  if (!pandaGlbPromise) {
    pandaGlbPromise = new Promise<THREE.Group>((resolve, reject) => {
      gltfLoader.load(
        `${PLAY_BASE}/panda.glb`,
        gltf => resolve(gltf.scene),
        undefined,
        err => reject(err),
      )
    })
  }
  return pandaGlbPromise
}

/**
 * Bake `mesh.matrixWorld` (incl. KHR_mesh_quantization dequantization scale+offset!)
 * into a fresh Float32 BufferGeometry. Calling `geometry.applyMatrix4()` directly on
 * gltfpack Int16/Uint16 attributes truncates meter coordinates (<1.0) to integer 0!
 */
export function bakeMeshGeometry(src: THREE.BufferGeometry, matrixWorld: THREE.Matrix4): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry()
  const posAttr = src.getAttribute('position')
  if (!posAttr) return out

  const n = posAttr.count
  const pos = new Float32Array(n * 3)
  const v = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(matrixWorld)
    pos[i * 3] = v.x
    pos[i * 3 + 1] = v.y
    pos[i * 3 + 2] = v.z
  }
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3))

  const nrmAttr = src.getAttribute('normal')
  if (nrmAttr) {
    const nrm = new Float32Array(n * 3)
    const nm = new THREE.Matrix3().getNormalMatrix(matrixWorld)
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(nrmAttr, i).applyMatrix3(nm).normalize()
      nrm[i * 3] = v.x
      nrm[i * 3 + 1] = v.y
      nrm[i * 3 + 2] = v.z
    }
    out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
  } else {
    out.computeVertexNormals()
  }

  const uvAttr = src.getAttribute('uv')
  if (uvAttr) {
    const uv = new Float32Array(n * 2)
    for (let i = 0; i < n; i++) {
      uv[i * 2] = uvAttr.getX(i)
      uv[i * 2 + 1] = uvAttr.getY(i)
    }
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  }

  if (src.index) {
    const srcIdx = src.index
    const idxArr = srcIdx.count > 0 && n > 65535 ? new Uint32Array(srcIdx.count) : new Uint16Array(srcIdx.count)
    for (let i = 0; i < srcIdx.count; i++) idxArr[i] = srcIdx.getX(i)
    out.setIndex(new THREE.BufferAttribute(idxArr, 1))
  }

  out.computeBoundingSphere()
  return out
}

/** Load and unpack ONE self-contained multi-part `.apkg` (meshopt GLB + crisp 512px Cycles PBR WebPs). */
export function preloadAssemblyPackage(pkgKey: string): Promise<void> {
  if (!apkgPromises.has(pkgKey)) {
    const p = (async () => {
      const resp = await fetch(`${PLAY_BASE}/apkg/${pkgKey}.apkg`)
      if (!resp.ok) throw new Error(`HTTP ${resp.status} for apkg/${pkgKey}.apkg`)
      const raw = await resp.arrayBuffer()
      const hdrLen = new DataView(raw, 0, 4).getUint32(0, true)
      const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, hdrLen))) as BinaryPkgHeader
      const baseOff = 4 + hdrLen

      const glbPromise = hdr.glb
        ? new Promise<THREE.Group>((resolve, reject) => {
            const glbSlice = raw.slice(baseOff + hdr.glb![0], baseOff + hdr.glb![0] + hdr.glb![1])
            gltfLoader.parse(glbSlice, '', gltf => resolve(gltf.scene), err => reject(err))
          })
        : Promise.resolve(null)

      const texEntries = Object.entries(hdr.tex || {})
      const texPromises = texEntries.map(async ([k, range]) => {
        if (cyclesTexCache.has(k)) return
        const srgb = k.endsWith('/rgb') || k.endsWith('/emissive')
        const t = await decodeWebpRange(raw, baseOff, range, srgb, false)
        if (t) cyclesTexCache.set(k, t)
      })

      const [gltfScene] = await Promise.all([glbPromise, ...texPromises])
      if (gltfScene) {
        gltfScene.updateMatrixWorld(true)
        gltfScene.traverse(obj => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh
            // gltfpack/trimesh preserves exact node name on parent or mesh (`c_<part_id>__<ci>`)
            const nodeName =
              mesh.name && mesh.name.startsWith('c_')
                ? mesh.name
                : mesh.parent && mesh.parent.name && mesh.parent.name.startsWith('c_')
                  ? mesh.parent.name
                  : mesh.name
            if (nodeName) {
              const g = bakeMeshGeometry(mesh.geometry, mesh.matrixWorld)
              meshGeoCache.set(`${pkgKey}::${nodeName}`, g)
            }
          }
        })
      }
    })()
    apkgPromises.set(pkgKey, p)
  }
  return apkgPromises.get(pkgKey)!
}

export function preloadAssemblyPackages(pkgKeys: Iterable<string>): Promise<void[]> {
  return Promise.all(Array.from(new Set(pkgKeys)).map(pk => preloadAssemblyPackage(pk)))
}

/** Retrieve a multi-part BufferGeometry by `<pkg_key>::c_<part_id>__<ci>` (auto-fetching `.apkg` if needed). */
export async function fetchQMesh(meshRef: string): Promise<THREE.BufferGeometry> {
  const cached = meshGeoCache.get(meshRef)
  if (cached) return cached
  const sep = meshRef.indexOf('::')
  if (sep > 0) {
    const pkgKey = meshRef.slice(0, sep)
    await preloadAssemblyPackage(pkgKey)
    const after = meshGeoCache.get(meshRef)
    if (after) return after
    // Fallback if gltfpack stripped/renamed single-mesh root node
    const prefix = `${pkgKey}::`
    for (const [k, g] of meshGeoCache.entries()) {
      if (k.startsWith(prefix)) return g
    }
  }
  return new THREE.BufferGeometry()
}

export function getCyclesMaterial(m: DrawMeta, onTexLoad?: () => void): THREE.Material {
  const key = `${m.draw_key}::${m.mat_kind}`
  const existing = cyclesMatCache.get(key)
  if (existing) {
    if (onTexLoad) queueMicrotask(onTexLoad)
    return existing
  }

  const dk = m.draw_key
  const rgb = m.has_rgb ? cyclesTexCache.get(`${dk}/rgb`) ?? null : null
  const orm = m.has_orm ? cyclesTexCache.get(`${dk}/orm`) ?? null : null
  const nrm = m.has_nrm ? cyclesTexCache.get(`${dk}/normal`) ?? null : null
  const emi = m.has_emi ? cyclesTexCache.get(`${dk}/emissive`) ?? null : null
  const tr = m.has_tr ? cyclesTexCache.get(`${dk}/transmission`) ?? null : null

  let mat: THREE.Material

  if (m.mat_kind === 'flame') {
    const opts: THREE.MeshBasicMaterialParameters = {
      color: 0xffffff,
      transparent: true,
      opacity: Math.min(0.96, Math.max(0.72, m.alpha ?? 0.9)),
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }
    if (emi) opts.map = emi
    else if (rgb) opts.map = rgb
    mat = new THREE.MeshBasicMaterial(opts)
  } else if (m.mat_kind === 'film') {
    const opts: THREE.MeshPhysicalMaterialParameters = {
      color: 0xf0f5fa,
      transparent: true,
      opacity: Math.min(0.55, Math.max(0.32, m.alpha ?? 0.42)),
      roughness: 0.14,
      metalness: 0.0,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.5,
      depthWrite: false,
      side: THREE.DoubleSide,
    }
    if (rgb) opts.map = rgb
    if (nrm) {
      opts.normalMap = nrm
      opts.normalScale = new THREE.Vector2(0.4, 0.4)
    }
    mat = new THREE.MeshPhysicalMaterial(opts)
  } else if (m.mat_kind === 'glass' || m.mat_kind === 'ice' || m.mat_kind === 'liquid') {
    const isIce = m.mat_kind === 'ice'
    const isLiq = m.mat_kind === 'liquid'
    const opts: THREE.MeshPhysicalMaterialParameters = isIce
      ? {
          color: 0xeaf6ff,
          transmission: 0.72,
          ior: m.ior || 1.31,
          thickness: 0.055,
          roughness: 0.2,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.14,
          envMapIntensity: 1.85,
          attenuationColor: new THREE.Color(0xc4e6ff),
          attenuationDistance: 0.35,
          transparent: true,
          opacity: 1.0,
          side: THREE.DoubleSide,
        }
      : isLiq
        ? {
            color: 0x3ebeff,
            roughness: 0.04,
            metalness: 0.02,
            clearcoat: 1.0,
            clearcoatRoughness: 0.02,
            envMapIntensity: 2.1,
            transparent: true,
            opacity: 0.62,
            depthWrite: false,
            side: THREE.DoubleSide,
          }
        : {
            color: 0xf0f8ff,
            roughness: Math.max(0.02, Math.min(0.14, m.roughness ?? 0.04)),
            metalness: 0.05,
            clearcoat: 1.0,
            clearcoatRoughness: 0.02,
            ior: m.ior || 1.52,
            envMapIntensity: 2.15,
            transparent: true,
            opacity: 0.26,
            depthWrite: false,
            side: THREE.DoubleSide,
          }
    if (rgb && !isLiq) opts.map = rgb
    if (nrm) {
      opts.normalMap = nrm
      opts.normalScale = new THREE.Vector2(0.4, 0.4)
    }
    if (tr && isIce) opts.transmissionMap = tr
    mat = new THREE.MeshPhysicalMaterial(opts)
  } else {
    const glossy = (m.roughness ?? 0.5) < 0.24
    const opts: THREE.MeshPhysicalMaterialParameters = {
      color: 0xffffff,
      roughness: 0.52,
      metalness: 0.08,
      clearcoat: glossy ? 0.26 : 0.04,
      clearcoatRoughness: glossy ? 0.14 : 0.35,
      envMapIntensity: 1.18,
      side: THREE.DoubleSide,
    }
    if (rgb) opts.map = rgb
    if (orm) {
      opts.roughnessMap = orm
      opts.metalnessMap = orm
      opts.aoMap = orm
      opts.aoMapIntensity = 0.52
      opts.roughness = 1.0
      opts.metalness = 1.0
    }
    if (nrm) {
      opts.normalMap = nrm
      opts.normalScale = new THREE.Vector2(0.7, 0.7)
    }
    if (emi) {
      opts.emissive = new THREE.Color(0xffffff)
      opts.emissiveMap = emi
      opts.emissiveIntensity = Math.max(1.5, (m.emissive_scale || 0.65) * 2.4)
    }
    mat = new THREE.MeshPhysicalMaterial(opts)
  }

  cyclesMatCache.set(key, mat)
  if (onTexLoad) queueMicrotask(onTexLoad)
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
    const useTrans = isGem || matName === 'ice'
    mat = new THREE.MeshPhysicalMaterial({
      color: colHex,
      roughness: Math.max(0.03, spec.roughness ?? 0.05),
      metalness: spec.metalness || 0.04,
      transmission: useTrans ? Math.min(0.88, spec.transmission ?? 0.85) : 0.0,
      ior: spec.ior || 1.5,
      thickness: isGem ? 0.04 : 0.018,
      transparent: true,
      opacity: isGem ? 0.9 : matName === 'ice' ? 0.74 : 0.24,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.1,
      depthWrite: isGem,
    })
  } else {
    const rgbTex = spec.rgb ? pbrTexCache.get(spec.rgb) ?? null : null
    const ormTex = spec.orm ? pbrTexCache.get(spec.orm) ?? null : null
    const nrmTex = spec.normal ? pbrTexCache.get(spec.normal) ?? null : null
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
  if (onTexLoad) queueMicrotask(onTexLoad)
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
      const dx = Math.cos(u * 4 + v * 2) * 0.36 + Math.cos(u * 7 - v * 5) * 0.22 + Math.sin(u * 3 + v * 6) * 0.14
      const dy = Math.sin(v * 4 - u * 3) * 0.36 + Math.sin(u * 6 + v * 7) * 0.22 + Math.cos(u * 5 - v * 3) * 0.14
      const i = (y * sz + x) * 4
      img.data[i] = Math.max(0, Math.min(255, Math.floor((dx * 0.5 + 0.5) * 255)))
      img.data[i + 1] = Math.max(0, Math.min(255, Math.floor((dy * 0.5 + 0.5) * 255)))
      img.data[i + 2] = 240
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = THREE.RepeatWrapping
  t.wrapT = THREE.RepeatWrapping
  t.repeat.set(2.5, 2.5)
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
