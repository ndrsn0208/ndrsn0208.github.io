import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import type { AssetBakeMeta, RoomName, ShowcasePair, UniverseSceneManifest } from './types'

export const PLAY_BASE = '/blog-assets/tease/play'

const jsonGzCache = new Map<string, Promise<unknown>>()
const pkgProtoCache = new Map<string, Promise<THREE.Group>>()
const hdrBufCache = new Map<RoomName, Promise<ArrayBuffer>>()

let assetsManifestPromise: Promise<Record<string, AssetBakeMeta>> | null = null
let assetsManifestMap: Record<string, AssetBakeMeta> = {}
let scenesBundlePromise: Promise<Record<string, UniverseSceneManifest>> | null = null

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

export function loadAssetsManifest(): Promise<Record<string, AssetBakeMeta>> {
  if (!assetsManifestPromise) {
    assetsManifestPromise = fetchJsonGz<Record<string, AssetBakeMeta>>(`${PLAY_BASE}/assets.json.gz`).then(m => {
      assetsManifestMap = m
      return m
    })
  }
  return assetsManifestPromise
}

export function loadScenesBundle(): Promise<Record<string, UniverseSceneManifest>> {
  if (!scenesBundlePromise) {
    scenesBundlePromise = fetchJsonGz<Record<string, UniverseSceneManifest>>(`${PLAY_BASE}/scenes_bundle.json.gz`)
  }
  return scenesBundlePromise
}

export async function loadSceneManifest(slug: string): Promise<UniverseSceneManifest> {
  const bundle = await loadScenesBundle()
  const man = bundle[slug]
  if (!man) throw new Error(`Scene not found in bundle: ${slug}`)
  return man
}

export function loadShowcasePairs(): Promise<ShowcasePair[]> {
  return fetchJsonGz<ShowcasePair[]>(`${PLAY_BASE}/atoms_showcase.json.gz`)
}

export function getAssetMeta(drawKey: string): AssetBakeMeta | undefined {
  return assetsManifestMap[drawKey]
}

export function loadRoomHdrBuffer(room: RoomName): Promise<ArrayBuffer> {
  if (!hdrBufCache.has(room)) {
    hdrBufCache.set(room, fetchMaybeGzipBuffer(`${PLAY_BASE}/room/${room}.hdrbin.gz`))
  }
  return hdrBufCache.get(room)!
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

interface PkgHeader {
  glb: [number, number]
  rgb?: [number, number]
  orm?: [number, number]
  nrm?: [number, number]
  emi?: [number, number]
  tr?: [number, number]
}

function decodeWebpSlice(
  raw: ArrayBuffer,
  baseOff: number,
  range: [number, number] | undefined,
  srgb: boolean,
): Promise<THREE.Texture | null> {
  if (!range) return Promise.resolve(null)
  const blob = new Blob([new Uint8Array(raw, baseOff + range[0], range[1])], { type: 'image/webp' })
  const url = URL.createObjectURL(blob)
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      const t = new THREE.Texture(img)
      // glTF standard UV origin is top-left (trimesh flips v -> 1-v during GLB export)
      t.flipY = false
      t.wrapS = THREE.ClampToEdgeWrapping
      t.wrapT = THREE.ClampToEdgeWrapping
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

function buildCyclesMaterial(
  drawKey: string,
  matKind: string,
  texs: {
    rgb: THREE.Texture | null
    orm: THREE.Texture | null
    nrm: THREE.Texture | null
    emi: THREE.Texture | null
    tr: THREE.Texture | null
  },
): THREE.Material {
  const meta = assetsManifestMap[drawKey]
  const kp = meta?.k?.[matKind] ?? meta?.k?.opaque ?? {
    transmission: 0,
    roughness: 0.45,
    ior: 1.5,
    alpha: 1,
    emissive_scale: 0,
  }

  if (matKind === 'flame') {
    const opts: THREE.MeshBasicMaterialParameters = {
      color: 0xffffff,
      transparent: true,
      opacity: Math.min(0.96, Math.max(0.72, kp.alpha || 0.9)),
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }
    if (texs.emi) opts.map = texs.emi
    else if (texs.rgb) opts.map = texs.rgb
    return new THREE.MeshBasicMaterial(opts)
  }

  if (matKind === 'film') {
    const opts: THREE.MeshPhysicalMaterialParameters = {
      color: 0xf0f5fa,
      transparent: true,
      opacity: Math.min(0.55, Math.max(0.32, kp.alpha || 0.42)),
      roughness: 0.14,
      metalness: 0.0,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.5,
      depthWrite: false,
      side: THREE.DoubleSide,
    }
    if (texs.rgb) opts.map = texs.rgb
    if (texs.nrm) {
      opts.normalMap = texs.nrm
      opts.normalScale = new THREE.Vector2(0.4, 0.4)
    }
    return new THREE.MeshPhysicalMaterial(opts)
  }

  if (matKind === 'glass' || matKind === 'ice' || matKind === 'liquid') {
    const isIce = matKind === 'ice'
    const isLiq = matKind === 'liquid'
    const opts: THREE.MeshPhysicalMaterialParameters = {
      color: isIce ? 0xeaf6ff : isLiq ? 0xdcf4ff : 0xffffff,
      transmission: isIce ? 0.72 : isLiq ? 0.9 : Math.max(0.84, kp.transmission || 0.88),
      ior: kp.ior || (isIce ? 1.31 : isLiq ? 1.333 : 1.52),
      thickness: isIce ? 0.055 : 0.024,
      roughness: isIce ? 0.2 : Math.max(0.02, Math.min(0.18, kp.roughness ?? 0.05)),
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: isIce ? 0.14 : 0.025,
      envMapIntensity: 1.85,
      attenuationColor: new THREE.Color(isIce ? 0xc4e6ff : isLiq ? 0x56b4e6 : 0xf4faf8),
      attenuationDistance: isIce ? 0.35 : 0.72,
      transparent: true,
      opacity: 1.0,
      side: THREE.DoubleSide,
    }
    if (texs.rgb && !isLiq) opts.map = texs.rgb
    if (texs.nrm) {
      opts.normalMap = texs.nrm
      opts.normalScale = new THREE.Vector2(0.4, 0.4)
    }
    if (texs.tr) opts.transmissionMap = texs.tr
    return new THREE.MeshPhysicalMaterial(opts)
  }

  const glossy = (kp.roughness ?? 0.5) < 0.24
  const opts: THREE.MeshPhysicalMaterialParameters = {
    color: 0xffffff,
    roughness: 0.52,
    metalness: 0.08,
    clearcoat: glossy ? 0.26 : 0.04,
    clearcoatRoughness: glossy ? 0.14 : 0.35,
    envMapIntensity: 1.18,
    side: THREE.DoubleSide,
  }
  if (texs.rgb) opts.map = texs.rgb
  if (texs.orm) {
    opts.roughnessMap = texs.orm
    opts.metalnessMap = texs.orm
    opts.aoMap = texs.orm
    opts.aoMapIntensity = 0.52
    opts.roughness = 1.0
    opts.metalness = 1.0
  }
  if (texs.nrm) {
    opts.normalMap = texs.nrm
    opts.normalScale = new THREE.Vector2(0.85, 0.85)
  }
  if (texs.emi) {
    opts.emissive = new THREE.Color(0xffffff)
    opts.emissiveMap = texs.emi
    opts.emissiveIntensity = Math.max(1.5, (meta?.es || kp.emissive_scale || 0.6) * 2.4)
  }
  return new THREE.MeshPhysicalMaterial(opts)
}

function inferNodeKind(obj: THREE.Object3D): string {
  let cur: THREE.Object3D | null = obj
  while (cur) {
    const n = (cur.name || '').toLowerCase()
    if (n === 'flame' || n === 'glass' || n === 'ice' || n === 'liquid' || n === 'film' || n === 'opaque') {
      return n
    }
    cur = cur.parent
  }
  return 'opaque'
}

export async function loadCyclesAssetGroup(drawKey: string, onTexLoad?: () => void): Promise<THREE.Group> {
  await loadAssetsManifest()
  if (!pkgProtoCache.has(drawKey)) {
    const p = (async () => {
      const resp = await fetch(`${PLAY_BASE}/pkg/${drawKey}.pkg`)
      if (!resp.ok) throw new Error(`HTTP ${resp.status} for pkg/${drawKey}.pkg`)
      const raw = await resp.arrayBuffer()
      const view = new DataView(raw)
      const hdrLen = view.getUint32(0, true)
      const hdr = JSON.parse(new TextDecoder('utf-8').decode(new Uint8Array(raw, 4, hdrLen))) as PkgHeader
      const baseOff = 4 + hdrLen
      const glbBuf = raw.slice(baseOff + hdr.glb[0], baseOff + hdr.glb[0] + hdr.glb[1])

      // Decode meshopt GLB + all embedded 512px WebP PBR textures in parallel from ONE HTTP request!
      const [gltf, rgb, orm, nrm, emi, tr] = await Promise.all([
        gltfLoader.parseAsync(glbBuf, ''),
        decodeWebpSlice(raw, baseOff, hdr.rgb, true),
        decodeWebpSlice(raw, baseOff, hdr.orm, false),
        decodeWebpSlice(raw, baseOff, hdr.nrm, false),
        decodeWebpSlice(raw, baseOff, hdr.emi, true),
        decodeWebpSlice(raw, baseOff, hdr.tr, false),
      ])

      const texs = { rgb, orm, nrm, emi, tr }
      const root = new THREE.Group()
      root.add(gltf.scene)
      const matByKind = new Map<string, THREE.Material>()

      root.traverse(obj => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh
          const kind = inferNodeKind(mesh)
          if (!matByKind.has(kind)) {
            matByKind.set(kind, buildCyclesMaterial(drawKey, kind, texs))
          }
          mesh.material = matByKind.get(kind)!
          const isTrans = kind === 'glass' || kind === 'ice' || kind === 'liquid' || kind === 'film' || kind === 'flame'
          mesh.castShadow = !isTrans
          mesh.receiveShadow = true
          mesh.userData.matKind = kind
        }
      })
      return root
    })()
    pkgProtoCache.set(drawKey, p)
  }
  const proto = await pkgProtoCache.get(drawKey)!
  onTexLoad?.()
  return proto.clone(true)
}

export async function loadPandaGlb(): Promise<THREE.Group> {
  const gltf = await gltfLoader.loadAsync(`${PLAY_BASE}/panda.glb`)
  return gltf.scene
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
