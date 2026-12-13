import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import type { AssetBakeMeta, RoomName, ShowcasePair } from './types'

export const PLAY_BASE = '/blog-assets/tease/play'

const jsonGzCache = new Map<string, Promise<unknown>>()
const glbProtoCache = new Map<string, Promise<THREE.Group>>()
const texPromiseCache = new Map<string, Promise<THREE.Texture | null>>()
const matPromiseCache = new Map<string, Promise<THREE.Material>>()
const hdrBufCache = new Map<RoomName, Promise<ArrayBuffer>>()

let assetsManifestPromise: Promise<Record<string, AssetBakeMeta>> | null = null
let assetsManifestMap: Record<string, AssetBakeMeta> = {}

const texLoader = new THREE.TextureLoader()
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

function loadGlbTexAsync(url: string, srgb: boolean): Promise<THREE.Texture | null> {
  const key = `${url}|${srgb ? 1 : 0}`
  if (!texPromiseCache.has(key)) {
    const p = texLoader
      .loadAsync(url)
      .then(t => {
        // glTF standard UV origin is top-left (trimesh flips v -> 1-v during GLB export)
        t.flipY = false
        t.wrapS = THREE.ClampToEdgeWrapping
        t.wrapT = THREE.ClampToEdgeWrapping
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
        t.anisotropy = 8
        t.needsUpdate = true
        return t
      })
      .catch(() => null)
    texPromiseCache.set(key, p)
  }
  return texPromiseCache.get(key)!
}

function getCyclesMaterialAsync(drawKey: string, matKind: string): Promise<THREE.Material> {
  const cacheKey = `${drawKey}::${matKind}`
  if (!matPromiseCache.has(cacheKey)) {
    const build = async (): Promise<THREE.Material> => {
      const meta = assetsManifestMap[drawKey]
      const f = meta?.f ?? { rgb: true, orm: false, nrm: false, emi: false, tr: false }
      const kp = meta?.k?.[matKind] ?? meta?.k?.opaque ?? {
        transmission: 0,
        roughness: 0.45,
        ior: 1.5,
        alpha: 1,
        emissive_scale: 0,
      }
      const base = `${PLAY_BASE}/draw/${drawKey}`

      // Decode all required 512px WebP PBR channels in parallel BEFORE constructing the material!
      // Guarantees ZERO black/untextured flashes on any frame!
      const [tRgb, tOrm, tNrm, tEmi, tTr] = await Promise.all([
        f.rgb ? loadGlbTexAsync(`${base}/rgb.webp`, true) : Promise.resolve(null),
        f.orm ? loadGlbTexAsync(`${base}/orm.webp`, false) : Promise.resolve(null),
        f.nrm ? loadGlbTexAsync(`${base}/normal.webp`, false) : Promise.resolve(null),
        f.emi ? loadGlbTexAsync(`${base}/emissive.webp`, true) : Promise.resolve(null),
        f.tr ? loadGlbTexAsync(`${base}/transmission.webp`, false) : Promise.resolve(null),
      ])

      if (matKind === 'flame') {
        const opts: THREE.MeshBasicMaterialParameters = {
          color: 0xffffff,
          transparent: true,
          opacity: Math.min(0.96, Math.max(0.72, kp.alpha || 0.9)),
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        }
        if (tEmi) opts.map = tEmi
        else if (tRgb) opts.map = tRgb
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
        if (tRgb) opts.map = tRgb
        if (tNrm) {
          opts.normalMap = tNrm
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
        if (tRgb && !isLiq) opts.map = tRgb
        if (tNrm) {
          opts.normalMap = tNrm
          opts.normalScale = new THREE.Vector2(0.4, 0.4)
        }
        if (tTr) opts.transmissionMap = tTr
        return new THREE.MeshPhysicalMaterial(opts)
      }

      // Authentic Blender Cycles PBR (exact glTF spec: roughness=1, metalness=1 when orm.webp is bound)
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
      if (tRgb) opts.map = tRgb
      if (tOrm) {
        opts.roughnessMap = tOrm
        opts.metalnessMap = tOrm
        opts.aoMap = tOrm
        opts.aoMapIntensity = 0.52
        opts.roughness = 1.0
        opts.metalness = 1.0
      }
      if (tNrm) {
        opts.normalMap = tNrm
        opts.normalScale = new THREE.Vector2(0.85, 0.85)
      }
      if (tEmi) {
        opts.emissive = new THREE.Color(0xffffff)
        opts.emissiveMap = tEmi
        opts.emissiveIntensity = Math.max(1.5, (meta?.es || kp.emissive_scale || 0.6) * 2.4)
      }
      return new THREE.MeshPhysicalMaterial(opts)
    }
    matPromiseCache.set(cacheKey, build())
  }
  return matPromiseCache.get(cacheKey)!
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
  if (!glbProtoCache.has(drawKey)) {
    const p = gltfLoader.loadAsync(`${PLAY_BASE}/glb/${drawKey}.glb`).then(async gltf => {
      const root = new THREE.Group()
      root.add(gltf.scene)
      const meshes: Array<{ mesh: THREE.Mesh; kind: string }> = []
      root.traverse(obj => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh
          meshes.push({ mesh, kind: inferNodeKind(mesh) })
        }
      })
      const uniqueKinds = [...new Set(meshes.map(m => m.kind))]
      const mats = new Map<string, THREE.Material>()
      await Promise.all(
        uniqueKinds.map(async kind => {
          mats.set(kind, await getCyclesMaterialAsync(drawKey, kind))
        }),
      )
      for (const { mesh, kind } of meshes) {
        mesh.material = mats.get(kind)!
        const isTrans = kind === 'glass' || kind === 'ice' || kind === 'liquid' || kind === 'film' || kind === 'flame'
        mesh.castShadow = !isTrans
        mesh.receiveShadow = true
        mesh.userData.matKind = kind
      }
      return root
    })
    glbProtoCache.set(drawKey, p)
  }
  const proto = await glbProtoCache.get(drawKey)!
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
