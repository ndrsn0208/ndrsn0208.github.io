import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  PLAY_BASE,
  bakeMeshGeometry,
  buildHdrEnvTexture,
  fetchQMesh,
  getCyclesMaterial,
  getPBRMaterial,
  loadMaterialsManifest,
  loadPandaGlb,
  loadRoomHdrBuffer,
  loadSceneManifest,
  loadStudioHdrBuffer,
  makeContactShadowTexture,
  makeWaterNormalTexture,
  preloadAssemblyPackages,
} from './qmesh'
import type {
  ActionFeedback,
  AssemblyMeta,
  BodyMeta,
  PlaySceneManifest,
  ProjectedBadge,
  RoomName,
  Verb,
  VesselRenderInfo,
} from './types'

interface BallisticBody {
  grp: THREE.Group
  vel: THREE.Vector3
  angVel: THREE.Vector3
  floorY: number
  bounces: number
  active: boolean
}

interface DropParticle {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  floorY: number
  life: number
  maxLife: number
}

interface VfxSprite {
  sprite: THREE.Sprite
  vel: THREE.Vector3
  life: number
  maxLife: number
  s0: number
  s1: number
  op0: number
  grav: number
}

interface VfxRing {
  mesh: THREE.Mesh
  life: number
  maxLife: number
  r0: number
  r1: number
  op0: number
}

interface HeatSourceRig {
  light: THREE.PointLight
  flameRig: THREE.Group
  outer?: THREE.Mesh
  inner?: THREE.Mesh
  glow?: THREE.Sprite
  halo?: THREE.Sprite
  asmId: string
  bodyName: string
  tipLocal3: THREE.Vector3
  isFlame: boolean
}

interface FrostSource {
  asmId: string
  bodyName: string
}

function makeWaterCausticTexture(): THREE.CanvasTexture {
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
      const w1 = Math.sin(u * 3 + Math.cos(v * 2)) * Math.cos(v * 3 - Math.sin(u * 2))
      const w2 = Math.sin(u * 5 - v * 4) * 0.5 + Math.cos(u * 2 + v * 5) * 0.5
      const ridge = Math.pow(Math.max(0, 1.0 - Math.abs(w1 + w2 * 0.45)), 3.2)
      const val = Math.min(255, Math.floor(ridge * 255))
      const i = (y * sz + x) * 4
      img.data[i] = Math.min(255, 165 + Math.floor(val * 0.35))
      img.data[i + 1] = Math.min(255, 224 + Math.floor(val * 0.12))
      img.data[i + 2] = 255
      img.data[i + 3] = Math.min(220, Math.floor(val * 0.78))
    }
  }
  ctx.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(2.0, 2.0)
  return t
}

function makeSoftGlowTexture(): THREE.CanvasTexture {
  const sz = 64
  const c = document.createElement('canvas')
  c.width = sz
  c.height = sz
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30)
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)')
  g.addColorStop(0.35, 'rgba(255,255,255,0.68)')
  g.addColorStop(0.72, 'rgba(255,255,255,0.18)')
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, sz, sz)
  return new THREE.CanvasTexture(c)
}

function makeTeardropFlameGeo(rBase: number, height: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = []
  const steps = 14
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const r = rBase * Math.sin(Math.pow(t, 0.58) * Math.PI) * (1.0 - 0.32 * t)
    pts.push(new THREE.Vector2(Math.max(0.0002, r), t * height))
  }
  return new THREE.LatheGeometry(pts, 14)
}

interface ActiveLash {
  frontAsm: string
  backAsm: string
  ropeAsm: string
  combinedLen: number
  ropeMesh: THREE.Mesh
}

interface SceneSimState {
  shattered: Set<string>
  opened: Set<string>
  melted: Set<string>
  ballOut: Set<string>
  corkFloated: Set<string>
  bedWetted: Set<string>
  pulledOut: Set<string>
  highDropped: Set<string>
  trimmed: Set<string>
  strapsCut: Set<string>
  hostedNow: Record<string, string>
  lashes: Map<string, ActiveLash>
  declaredNoneOk: boolean
  tempC: number
}

interface PandaMeta {
  chunks: Array<{ node: string; body: string; mat: string; rgba: [number, number, number, number] }>
  park: {
    rail_x: number
    rail_y: number
    links: Record<string, number[]>
  }
}

interface RoomLook {
  bgHex: number
  bgBlur: number
  bgInt: number
  envInt: number
  keyHex: number
  keyInt: number
  fillHex: number
  fillInt: number
  rimHex: number
  rimInt: number
  exposure: number
}

const ROOM_LOOKS: Record<RoomName, RoomLook> = {
  studio: {
    bgHex: 0xd9d6cf, bgBlur: 0.62, bgInt: 0.78, envInt: 1.05,
    keyHex: 0xfff8ee, keyInt: 1.66, fillHex: 0xe8f1ff, fillInt: 0.54, rimHex: 0xfff2dc, rimInt: 0.42, exposure: 1.05,
  },
  interior: {
    bgHex: 0xcfc7bc, bgBlur: 0.18, bgInt: 0.86, envInt: 1.15,
    keyHex: 0xffe8c8, keyInt: 1.62, fillHex: 0xd8e8ff, fillInt: 0.50, rimHex: 0xffd7a8, rimInt: 0.48, exposure: 1.04,
  },
  courtyard: {
    bgHex: 0xcfd9e3, bgBlur: 0.16, bgInt: 0.88, envInt: 1.18,
    keyHex: 0xfffaf0, keyInt: 1.84, fillHex: 0xcde4ff, fillInt: 0.60, rimHex: 0xfff3de, rimInt: 0.40, exposure: 1.02,
  },
  forest: {
    bgHex: 0xc6d1c4, bgBlur: 0.18, bgInt: 0.86, envInt: 1.16,
    keyHex: 0xfff6dc, keyInt: 1.56, fillHex: 0xcce5d0, fillInt: 0.56, rimHex: 0xfff0c4, rimInt: 0.44, exposure: 1.06,
  },
  sunrise: {
    bgHex: 0xdccac0, bgBlur: 0.18, bgInt: 0.88, envInt: 1.18,
    keyHex: 0xffd2a0, keyInt: 1.74, fillHex: 0xc7d6f5, fillInt: 0.50, rimHex: 0xffbc80, rimInt: 0.58, exposure: 1.05,
  },
}

const GANTRY_Y = 1.13
const WATER_GRAV = -6.8

function mjToThreePos(p: readonly number[], out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(p[0], p[2], -p[1])
}

function easeInOut(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

export interface WorkbenchCallbacks {
  onBadgesUpdate?: (badges: ProjectedBadge[]) => void
  onSelectObject?: (asmId: string) => void
  onInspectObject?: (asmId: string) => void
  onReady?: () => void
}

export class TeaseWorkbench3D {
  private canvas: HTMLCanvasElement
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private keyLight!: THREE.DirectionalLight
  private fillLight!: THREE.DirectionalLight
  private rimLight!: THREE.DirectionalLight
  private currentRoom: RoomName = 'studio'
  private roomLoadGen = 0
  private sceneLoadGen = 0
  private worldRoot = new THREE.Group()
  private contactShadowGroup = new THREE.Group()
  private pandaGroup = new THREE.Group()
  private dripGroup = new THREE.Group()
  private ropeGroup = new THREE.Group()
  private gantryBridge!: THREE.Mesh
  private gantryCarriage!: THREE.Mesh
  private frontGantryBeam!: THREE.Mesh
  private pandaBodies = new Map<string, THREE.Group>()
  private pandaLoaded = false

  private bodyGroups = new Map<string, THREE.Group>()
  private bodyInitPos = new Map<string, THREE.Vector3>()
  private bodyInitQuat = new Map<string, THREE.Quaternion>()
  private bodyMetaMap = new Map<string, BodyMeta>()
  private asmMetaMap = new Map<string, AssemblyMeta>()
  private asmBodyList = new Map<string, string[]>()
  private wettableMats = new Map<string, THREE.MeshPhysicalMaterial>()
  private vesselWaterMeshes = new Map<string, { mesh: THREE.Mesh; capMesh: THREE.Mesh; info: VesselRenderInfo }>()
  private contactShadows = new Map<string, THREE.Mesh>()
  private ceilingRing: THREE.Mesh | null = null
  private heatSources: HeatSourceRig[] = []
  private frostSources: FrostSource[] = []
  private vfxGroup = new THREE.Group()
  private vfxParticles: VfxSprite[] = []
  private vfxRings: VfxRing[] = []
  private vfxEmitAcc = 0
  private vfxRippleAcc = 0
  private lastAmbientRenderMs = 0

  private contactShadowTex = makeContactShadowTexture()
  private contactShadowGeo = new THREE.PlaneGeometry(1, 1)
  private waterNormalTex = makeWaterNormalTexture()
  private waterCausticTex = makeWaterCausticTexture()
  private softGlowTex = makeSoftGlowTexture()
  private flameOuterGeo = makeTeardropFlameGeo(0.021, 0.074)
  private flameInnerGeo = makeTeardropFlameGeo(0.0115, 0.046)
  private vfxRingGeo = new THREE.RingGeometry(0.72, 1.0, 28)
  private dropGeo = new THREE.SphereGeometry(0.0085, 8, 6)
  private drops: DropParticle[] = []
  private ballistics: BallisticBody[] = []

  private manifest: PlaySceneManifest | null = null
  private sim: SceneSimState = this.freshSimState()
  private callbacks: WorkbenchCallbacks

  private envDisp: (() => void) | null = null
  private roomEnvCache = new Map<RoomName, { env: THREE.Texture; bg: THREE.Texture; dispose: () => void }>()
  private rafId = 0
  private disposed = false
  private renderDirty = true
  private shadowDirty = true
  private lastBadgePushMs = 0
  private lastFrameMs = performance.now()
  private busy = false
  private activeAnimCancel: (() => void) | null = null

  // Pointer interaction (distinguish click vs orbit drag)
  private ptrDownXY: [number, number] = [0, 0]
  private lastClickMs = 0
  private lastClickAsm = ''
  private raycaster = new THREE.Raycaster()
  private pointerNdc = new THREE.Vector2()

  // Dedicated 360° Dark-Studio Inspector
  private inspCanvas: HTMLCanvasElement | null = null
  private inspRenderer: THREE.WebGLRenderer | null = null
  private inspScene: THREE.Scene | null = null
  private inspCam: THREE.PerspectiveCamera | null = null
  private inspCtrl: OrbitControls | null = null
  private inspRoot: THREE.Group | null = null
  private inspEnvDisp: (() => void) | null = null
  private inspOpen = false
  private inspSpinUntilMs = 0
  private inspDirty = false
  private inspLastRenderMs = 0

  constructor(canvas: HTMLCanvasElement, callbacks: WorkbenchCallbacks = {}) {
    this.canvas = canvas
    this.callbacks = callbacks

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'default' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.shadowMap.needsUpdate = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.04
    this.renderer.outputColorSpace = THREE.SRGBColorSpace

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0xd7d4cd)
    this.scene.fog = new THREE.Fog(0xd7d4cd, 5.5, 13.5)

    this.camera = new THREE.PerspectiveCamera(39, Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight), 0.03, 40)
    this.camera.position.set(0.0, 1.04, 1.66)

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.maxPolarAngle = Math.PI * 0.488
    this.controls.minDistance = 0.28
    this.controls.maxDistance = 6.5
    this.controls.target.set(0.0, 0.1, -0.04)
    this.controls.addEventListener('change', () => this.touch(false))

    this.buildStudioStage()
    this.scene.add(this.worldRoot)
    this.scene.add(this.contactShadowGroup)
    this.scene.add(this.pandaGroup)
    this.scene.add(this.dripGroup)
    this.scene.add(this.ropeGroup)
    this.scene.add(this.vfxGroup)

    this.resize()
    this.bindEvents()
    void this.initSharedAssets()
    this.loop(performance.now())
  }

  private freshSimState(): SceneSimState {
    return {
      shattered: new Set(),
      opened: new Set(),
      melted: new Set(),
      ballOut: new Set(),
      corkFloated: new Set(),
      bedWetted: new Set(),
      pulledOut: new Set(),
      highDropped: new Set(),
      trimmed: new Set(),
      strapsCut: new Set(),
      hostedNow: {},
      lashes: new Map(),
      declaredNoneOk: false,
      tempC: 22.0,
    }
  }

  private touch(shadows = false): void {
    this.renderDirty = true
    if (shadows) this.shadowDirty = true
  }

  private buildStudioStage(): void {
    const hemi = new THREE.HemisphereLight(0xfffaf2, 0xc9c2b8, 0.36)
    this.scene.add(hemi)

    const key = new THREE.DirectionalLight(0xfff8ee, 1.66)
    key.position.set(1.45, 2.95, 1.55)
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    key.shadow.camera.near = 0.5
    key.shadow.camera.far = 7.5
    key.shadow.camera.left = -1.55
    key.shadow.camera.right = 1.55
    key.shadow.camera.top = 1.45
    key.shadow.camera.bottom = -1.45
    key.shadow.bias = -0.00025
    key.shadow.normalBias = 0.008
    key.shadow.radius = 2.6
    this.keyLight = key
    this.scene.add(key)

    const fill = new THREE.DirectionalLight(0xe8f1ff, 0.54)
    fill.position.set(-1.6, 1.8, -1.2)
    this.fillLight = fill
    this.scene.add(fill)

    const rim = new THREE.DirectionalLight(0xfff2dc, 0.42)
    rim.position.set(0.2, 2.1, -2.2)
    this.rimLight = rim
    this.scene.add(rim)

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(14, 48),
      new THREE.MeshStandardMaterial({ color: 0xd5d2cb, roughness: 0.92, metalness: 0.0 }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.76
    floor.receiveShadow = true
    this.scene.add(floor)

    const tl = new THREE.TextureLoader()
    const tableCol = tl.load(`${PLAY_BASE}/room/table_top.webp`, () => this.touch(false))
    tableCol.colorSpace = THREE.SRGBColorSpace
    tableCol.wrapS = tableCol.wrapT = THREE.RepeatWrapping
    tableCol.repeat.set(1.35, 0.95)
    tableCol.anisotropy = 4

    const tableRough = tl.load(`${PLAY_BASE}/room/table_top_rough.webp`, () => this.touch(false))
    tableRough.colorSpace = THREE.NoColorSpace
    tableRough.wrapS = tableRough.wrapT = THREE.RepeatWrapping
    tableRough.repeat.set(1.35, 0.95)

    const tableMat = new THREE.MeshPhysicalMaterial({
      map: tableCol,
      roughnessMap: tableRough,
      roughness: 0.92,
      metalness: 0.0,
      clearcoat: 0.16,
      clearcoatRoughness: 0.34,
      envMapIntensity: 0.86,
    })
    const slab = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.055, 1.88), tableMat)
    slab.position.set(0, -0.0275, 0)
    slab.receiveShadow = true
    slab.castShadow = true
    this.scene.add(slab)

    const legMat = new THREE.MeshStandardMaterial({ color: 0x353840, roughness: 0.5, metalness: 0.68 })
    const apron = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.055, 1.74), legMat)
    apron.position.set(0, -0.08, 0)
    this.scene.add(apron)
    for (const sx of [-1.22, 1.22]) {
      for (const sz of [-0.82, 0.82]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 0.06), legMat)
        leg.position.set(sx, -0.41, sz)
        leg.castShadow = true
        this.scene.add(leg)
      }
    }

    // Twin-rail brushed aluminum overhead gantry (front beam auto-hides when elevated/portrait camera looks past it!)
    const railMat = new THREE.MeshStandardMaterial({ color: 0xb9c0c9, roughness: 0.28, metalness: 0.85 })
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2a2d34, roughness: 0.42, metalness: 0.75 })
    for (const sz of [-0.88, 0.88]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.04, 0.04), railMat)
      beam.position.set(0, GANTRY_Y, sz)
      this.scene.add(beam)
      if (sz > 0) this.frontGantryBeam = beam
      for (const sx of [-1.26, 1.26]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, GANTRY_Y + 0.02, 16), darkMetal)
        post.position.set(sx, GANTRY_Y * 0.5, sz)
        this.scene.add(post)
      }
    }
    this.gantryBridge = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.042, 1.8), railMat)
    this.gantryBridge.position.set(-0.42, GANTRY_Y - 0.015, 0)
    this.scene.add(this.gantryBridge)
    this.gantryCarriage = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.055, 0.16), darkMetal)
    this.gantryCarriage.position.set(-0.42, GANTRY_Y - 0.03, -0.08)
    this.scene.add(this.gantryCarriage)
  }

  private async initSharedAssets(): Promise<void> {
    try {
      await loadMaterialsManifest()
      await this.setRoom('studio')
      void this.loadPanda()
    } catch (e) {
      console.warn('TEASE studio init error:', e)
    }
  }

  public getRoom(): RoomName {
    return this.currentRoom
  }

  public async setRoom(room: RoomName): Promise<void> {
    const gen = ++this.roomLoadGen
    this.currentRoom = room
    const look = ROOM_LOOKS[room] || ROOM_LOOKS.studio
    this.renderer.toneMappingExposure = look.exposure
    this.keyLight.color.setHex(look.keyHex)
    this.keyLight.intensity = look.keyInt
    this.fillLight.color.setHex(look.fillHex)
    this.fillLight.intensity = look.fillInt
    this.rimLight.color.setHex(look.rimHex)
    this.rimLight.intensity = look.rimInt
    this.scene.fog = new THREE.Fog(look.bgHex, 6.0, 15.0)
    try {
      let built = this.roomEnvCache.get(room)
      if (!built) {
        const buf = await loadRoomHdrBuffer(room)
        if (this.disposed || gen !== this.roomLoadGen) return
        built = buildHdrEnvTexture(this.renderer, buf)
        this.roomEnvCache.set(room, built)
      }
      if (this.disposed || gen !== this.roomLoadGen) return
      this.scene.environment = built.env
      const scExt = this.scene as THREE.Scene & {
        environmentIntensity?: number
        backgroundBlurriness?: number
        backgroundIntensity?: number
      }
      scExt.environmentIntensity = look.envInt
      if (room === 'studio') {
        this.scene.background = new THREE.Color(look.bgHex)
      } else {
        this.scene.background = built.bg
        scExt.backgroundBlurriness = look.bgBlur
        scExt.backgroundIntensity = look.bgInt
      }
      this.touch(false)
    } catch (e) {
      console.warn(`Room HDRI (${room}) err:`, e)
    }
  }

  private async loadPanda(): Promise<void> {
    if (this.pandaLoaded) return
    try {
      const [metaResp, pandaRoot] = await Promise.all([
        fetch(`${PLAY_BASE}/panda_meta.json`).then(r => r.json() as Promise<PandaMeta>),
        loadPandaGlb(),
      ])
      if (this.disposed) return
      const metaByNode = new Map(metaResp.chunks.map(c => [c.node, c]))
      const matCache = new Map<string, THREE.MeshPhysicalMaterial>()
      // Bake KHR_mesh_quantization dequantization transforms into each Panda link BufferGeometry!
      pandaRoot.updateMatrixWorld(true)
      pandaRoot.traverse(obj => {
        if (!(obj as THREE.Mesh).isMesh) return
        const srcMesh = obj as THREE.Mesh
        const nodeName =
          metaByNode.has(srcMesh.name)
            ? srcMesh.name
            : srcMesh.parent && metaByNode.has(srcMesh.parent.name)
              ? srcMesh.parent.name
              : srcMesh.name
        const info = metaByNode.get(nodeName)
        if (!info) return
        if (!matCache.has(info.mat)) {
          const [r, g, b] = info.rgba
          const isWhite = info.mat === 'white' || info.mat === 'off_white'
          const isBlue = info.mat === 'light_blue'
          const isGreen = info.mat === 'green'
          matCache.set(
            info.mat,
            new THREE.MeshPhysicalMaterial({
              color: new THREE.Color(r, g, b),
              roughness: isWhite ? 0.24 : isBlue || isGreen ? 0.2 : 0.44,
              metalness: isWhite ? 0.06 : isBlue || isGreen ? 0.1 : 0.48,
              clearcoat: isWhite ? 0.68 : 0.15,
              clearcoatRoughness: 0.18,
              emissive: isBlue ? new THREE.Color(0x0b7ec2) : isGreen ? new THREE.Color(0x18b04c) : new THREE.Color(0),
              emissiveIntensity: isBlue || isGreen ? 0.75 : 0,
              envMapIntensity: 1.05,
            }),
          )
        }
        const bakedGeo = bakeMeshGeometry(srcMesh.geometry, srcMesh.matrixWorld)
        const mesh = new THREE.Mesh(bakedGeo, matCache.get(info.mat)!)
        mesh.castShadow = true
        mesh.receiveShadow = true
        let grp = this.pandaBodies.get(info.body)
        if (!grp) {
          grp = new THREE.Group()
          this.pandaBodies.set(info.body, grp)
          this.pandaGroup.add(grp)
        }
        grp.add(mesh)
      })
      this.pandaLoaded = true
      if (this.manifest?.init_frame.panda) {
        this.applyPandaPose(this.manifest.init_frame.panda)
      } else if (metaResp.park) {
        this.applyPandaPose(metaResp.park)
      }
      this.touch(true)
    } catch (e) {
      console.warn('Panda load err:', e)
    }
  }

  private applyPandaPose(panda: { rail_x: number; rail_y: number; links: Record<string, number[]> }): void {
    this.gantryBridge.position.x = panda.rail_x
    this.gantryCarriage.position.set(panda.rail_x, GANTRY_Y - 0.03, -panda.rail_y)
    for (const [lname, arr] of Object.entries(panda.links)) {
      const grp = this.pandaBodies.get(lname)
      if (!grp) continue
      grp.position.set(arr[0], arr[2], -arr[1])
      grp.quaternion.set(arr[4], arr[6], -arr[5], arr[3])
    }
  }

  private moveGantryOverhead(worldX: number, worldZ: number, toolY?: number): void {
    const cx = Math.max(-1.05, Math.min(1.05, worldX))
    const cz = Math.max(-0.68, Math.min(0.68, worldZ - 0.16))
    this.gantryBridge.position.x = cx
    this.gantryCarriage.position.x = cx
    this.gantryCarriage.position.z = cz

    if (!this.pandaLoaded || !this.manifest?.init_frame.panda) return
    const ceilingY = this.manifest.hand_max_z
    const wristY = typeof toolY === 'number'
      ? Math.min(ceilingY, Math.max(0.11, toolY + 0.085))
      : Math.min(ceilingY, 0.34)
    const wrist = new THREE.Vector3(worldX, wristY, worldZ)
    const shoulder = new THREE.Vector3(cx, GANTRY_Y - 0.08, cz)
    const elbow = shoulder.clone().lerp(wrist, 0.48)
    elbow.z -= 0.14
    elbow.y += 0.06

    const linkAnchors: Record<string, THREE.Vector3> = {
      link0: shoulder,
      link1: shoulder.clone().lerp(elbow, 0.18),
      link2: shoulder.clone().lerp(elbow, 0.42),
      link3: shoulder.clone().lerp(elbow, 0.76),
      link4: elbow,
      link5: elbow.clone().lerp(wrist, 0.45),
      link6: elbow.clone().lerp(wrist, 0.78),
      link7: wrist.clone().add(new THREE.Vector3(0, 0.055, 0)),
      hand: wrist.clone().add(new THREE.Vector3(0, 0.02, 0)),
      left_finger: wrist.clone().add(new THREE.Vector3(-0.028, -0.025, 0)),
      right_finger: wrist.clone().add(new THREE.Vector3(0.028, -0.025, 0)),
    }
    for (const [lname, targetPos] of Object.entries(linkAnchors)) {
      const grp = this.pandaBodies.get(lname)
      if (!grp) continue
      grp.position.lerp(targetPos, 0.55)
    }
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', this.onPointerDown)
    this.canvas.addEventListener('pointerup', this.onPointerUp)
    window.addEventListener('resize', this.onResize)
    document.addEventListener('visibilitychange', this.onVisChange)
  }

  private onResize = (): void => {
    this.resize()
  }

  private onVisChange = (): void => {
    if (!document.hidden) this.touch(false)
  }

  public resize(): void {
    const w = Math.max(1, this.canvas.clientWidth)
    const h = Math.max(1, this.canvas.clientHeight)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.touch(false)
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.ptrDownXY = [e.clientX, e.clientY]
    this.touch(false)
  }

  private onPointerUp = (e: PointerEvent): void => {
    const dx = e.clientX - this.ptrDownXY[0]
    const dy = e.clientY - this.ptrDownXY[1]
    if (Math.hypot(dx, dy) > 6) return
    const rect = this.canvas.getBoundingClientRect()
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointerNdc, this.camera)
    const hits = this.raycaster.intersectObjects(this.worldRoot.children, true)
    for (const h of hits) {
      let cur: THREE.Object3D | null = h.object
      while (cur && !cur.userData.asmId) cur = cur.parent
      if (cur?.userData.asmId) {
        const asmId = String(cur.userData.asmId)
        const now = performance.now()
        if (asmId === this.lastClickAsm && now - this.lastClickMs < 360) {
          this.callbacks.onInspectObject?.(asmId)
          this.lastClickMs = 0
        } else {
          this.callbacks.onSelectObject?.(asmId)
          this.lastClickAsm = asmId
          this.lastClickMs = now
        }
        return
      }
    }
  }

  public setCameraPreset(preset: 'default' | 'top' | 'front'): void {
    if (!this.manifest) return
    const aspect = Math.max(0.35, this.camera.aspect)
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov)
    const hHalfTan = Math.tan(vFovRad / 2) * aspect
    // Compute exact horizontal fit distance for portrait phones/tablets so ALL objects stay cleanly inside view!
    const isPortrait = aspect < 1.05
    const fitDist = isPortrait ? Math.min(6.8, Math.max(3.3, (1.58 / hHalfTan) * 1.18)) : 1.95
    if (this.frontGantryBeam) this.frontGantryBeam.visible = !isPortrait && preset !== 'top'

    if (preset === 'top') {
      const y = isPortrait ? Math.max(2.6, fitDist * 0.96) : 2.05
      this.camera.position.set(0.0, y, isPortrait ? 0.55 : 0.35)
      this.controls.target.set(0.0, 0.05, -0.02)
    } else if (preset === 'front') {
      const z = isPortrait ? Math.max(2.3, fitDist * 0.95) : 1.55
      this.camera.position.set(0.0, isPortrait ? 1.15 : 0.62, z)
      this.controls.target.set(0.0, 0.12, -0.02)
    } else {
      const c = this.manifest.camera
      const basePos = mjToThreePos(c.pos)
      const baseTarget = mjToThreePos(c.target)
      if (isPortrait) {
        // Elevated ~46° three-quarter studio view that frames all objects cleanly & keeps the overhead gantry out of the sky
        const elev = THREE.MathUtils.degToRad(46)
        this.controls.target.set(0.0, 0.04, 0.02)
        this.camera.position.set(
          0.0,
          this.controls.target.y + Math.sin(elev) * fitDist,
          this.controls.target.z + Math.cos(elev) * fitDist,
        )
      } else {
        this.camera.position.copy(basePos)
        this.controls.target.copy(baseTarget)
      }
    }
    this.controls.update()
    this.touch(false)
  }

  private clearWorld(): void {
    this.activeAnimCancel?.()
    this.activeAnimCancel = null
    this.busy = false
    this.ballistics = []
    for (const d of this.drops) this.dripGroup.remove(d.mesh)
    this.drops = []
    while (this.ropeGroup.children.length) this.ropeGroup.remove(this.ropeGroup.children[0])
    while (this.worldRoot.children.length) this.worldRoot.remove(this.worldRoot.children[0])
    while (this.contactShadowGroup.children.length) this.contactShadowGroup.remove(this.contactShadowGroup.children[0])
    for (const hs of this.heatSources) {
      this.scene.remove(hs.light)
      this.vfxGroup.remove(hs.flameRig)
    }
    this.heatSources = []
    this.frostSources = []
    for (const p of this.vfxParticles) {
      this.vfxGroup.remove(p.sprite)
      p.sprite.material.dispose()
    }
    this.vfxParticles = []
    for (const r of this.vfxRings) {
      this.vfxGroup.remove(r.mesh)
      ;(r.mesh.material as THREE.Material).dispose()
    }
    this.vfxRings = []
    if (this.ceilingRing) {
      this.scene.remove(this.ceilingRing)
      this.ceilingRing = null
    }
    this.bodyGroups.clear()
    this.bodyInitPos.clear()
    this.bodyInitQuat.clear()
    this.bodyMetaMap.clear()
    this.asmMetaMap.clear()
    this.asmBodyList.clear()
    this.wettableMats.clear()
    this.vesselWaterMeshes.clear()
    this.contactShadows.clear()
  }

  public async loadScene(slug: string): Promise<PlaySceneManifest> {
    const gen = ++this.sceneLoadGen
    await loadMaterialsManifest()
    const man = await loadSceneManifest(slug)
    if (this.disposed || gen !== this.sceneLoadGen) return man

    // Batch-fetch ONLY the 8-12 self-contained `.apkg` bundles needed by this scene in parallel!
    const pkgKeys = new Set<string>(man.packages || [])
    for (const b of man.bodies) {
      for (const ch of b.chunks) {
        const sep = ch.mesh.indexOf('::')
        if (sep > 0) pkgKeys.add(ch.mesh.slice(0, sep))
      }
    }
    await preloadAssemblyPackages(pkgKeys)
    if (this.disposed || gen !== this.sceneLoadGen) return man

    this.clearWorld()
    this.manifest = man
    this.sim = this.freshSimState()
    this.sim.hostedNow = { ...man.hosted_in }

    for (const a of man.assemblies) {
      this.asmMetaMap.set(a.asm_id, a)
      this.asmBodyList.set(a.asm_id, [])
    }

    const poses = man.init_frame.poses
    for (const b of man.bodies) {
      this.bodyMetaMap.set(b.body, b)
      const list = this.asmBodyList.get(b.asm_id)
      if (list) list.push(b.body)

      const grp = new THREE.Group()
      grp.userData.bodyName = b.body
      grp.userData.asmId = b.asm_id
      grp.userData.partId = b.part_id

      for (const ch of b.chunks) {
        const geo = await fetchQMesh(ch.mesh)
        let mat: THREE.Material
        if (ch.draw_meta) {
          mat = getCyclesMaterial(ch.draw_meta, () => this.touch(false))
        } else {
          const unique = Boolean(b.wettable && (ch.mat === 'dry_mortar' || ch.mat === 'soil_dry'))
          const pbr = getPBRMaterial(ch.mat, unique, () => this.touch(false))
          if (unique) this.wettableMats.set(b.body, pbr)
          mat = pbr
        }
        const mesh = new THREE.Mesh(geo, mat)
        const isGlass = ch.draw_meta
          ? ['glass', 'ice', 'liquid', 'film', 'flame'].includes(ch.draw_meta.mat_kind)
          : ch.mat.includes('glass') || ch.mat === 'ice'
        mesh.castShadow = !isGlass
        mesh.receiveShadow = true
        mesh.userData.asmId = b.asm_id
        grp.add(mesh)
      }

      const arr = poses[b.body]
      if (arr) {
        grp.position.set(arr[0], arr[2], -arr[1])
        grp.quaternion.set(arr[4], arr[6], -arr[5], arr[3])
        const sc = arr[7] ?? 1
        grp.visible = sc > 0.005
        grp.scale.setScalar(sc > 0.005 ? sc : 1)
      }
      this.bodyInitPos.set(b.body, grp.position.clone())
      this.bodyInitQuat.set(b.body, grp.quaternion.clone())
      this.bodyGroups.set(b.body, grp)
      this.worldRoot.add(grp)

      // Soft tabletop contact shadow for primary bodies
      if (b.part_id === 'body' && !man.hosted_in[b.asm_id]) {
        const box = new THREE.Box3().setFromObject(grp)
        const sz = box.getSize(new THREE.Vector3())
        const sh = new THREE.Mesh(
          this.contactShadowGeo,
          new THREE.MeshBasicMaterial({ map: this.contactShadowTex, transparent: true, opacity: 0.72, depthWrite: false }),
        )
        sh.rotation.x = -Math.PI / 2
        sh.scale.set(Math.max(0.11, sz.x * 1.45), Math.max(0.11, sz.z * 1.45), 1)
        sh.position.set(grp.position.x, 0.0014, grp.position.z)
        this.contactShadowGroup.add(sh)
        this.contactShadows.set(b.body, sh)
      }

      // Warm flickering firelight + live 3D flame rig for active heat sources!
      const asm = this.asmMetaMap.get(b.asm_id)
      if (b.part_id === 'body' && asm?.capabilities.is_heat) {
        const isWand = Boolean(asm.capabilities.is_wand_heat)
        const pl = new THREE.PointLight(isWand ? 0xff6228 : 0xff9434, isWand ? 0.92 : 1.32, 0.78, 1.8)
        const tl = asm.tip_local ?? [0, 0, 0.075]
        const tipLocal3 = mjToThreePos(tl, new THREE.Vector3())
        const tipW = tipLocal3.clone().applyQuaternion(grp.quaternion).add(grp.position)
        pl.position.copy(tipW)
        this.scene.add(pl)

        const flameRig = new THREE.Group()
        flameRig.userData.isVfxMesh = true
        flameRig.position.copy(tipW)
        const rig: HeatSourceRig = {
          light: pl,
          flameRig,
          asmId: b.asm_id,
          bodyName: b.body,
          tipLocal3,
          isFlame: !isWand,
        }
        const outer = new THREE.Mesh(
          this.flameOuterGeo,
          new THREE.MeshBasicMaterial({
            color: isWand ? 0xff4608 : 0xff520a,
            transparent: true,
            opacity: isWand ? 0.86 : 0.90,
            depthWrite: false,
            blending: THREE.NormalBlending,
            side: THREE.DoubleSide,
          }),
        )
        const inner = new THREE.Mesh(
          this.flameInnerGeo,
          new THREE.MeshBasicMaterial({
            color: 0xffdc55,
            transparent: true,
            opacity: 0.94,
            depthWrite: false,
            blending: THREE.NormalBlending,
            side: THREE.DoubleSide,
          }),
        )
        inner.position.y = 0.004
        const glow = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.softGlowTex,
            color: 0xff7b1c,
            transparent: true,
            opacity: 0.62,
            depthWrite: false,
            blending: THREE.NormalBlending,
          }),
        )
        glow.position.y = isWand ? 0.018 : 0.026
        glow.scale.setScalar(isWand ? 0.072 : 0.098)
        flameRig.add(outer, inner, glow)
        rig.outer = outer
        rig.inner = inner
        rig.glow = glow
        this.vfxGroup.add(flameRig)
        this.heatSources.push(rig)
      }
      // Subtle cold sinking frost mist on ice / frozen mechanisms
      if (b.part_id === 'body' && asm?.category === 'mechanism' && /ice|frozen|frost|iced/i.test(b.asm_id)) {
        this.frostSources.push({ asmId: b.asm_id, bodyName: b.body })
      }
    }

    // Build translucent 3D water volumes + animated specular caustic surface caps for basins & cylinders
    const vessels = man.init_frame.fluid_state?.vessels ?? {}
    for (const [vname, vinfo] of Object.entries(vessels)) {
      const parentGrp = this.bodyGroups.get(vname)
      if (!parentGrp) continue
      const isBasin = vinfo.kind === 'box_basin'
      const geo = isBasin
        ? new THREE.BoxGeometry((vinfo.hx ?? 0.12) * 1.96, 1.0, (vinfo.hy ?? 0.09) * 1.96)
        : new THREE.CylinderGeometry((vinfo.r_in ?? 0.048) * 0.95, (vinfo.r_in ?? 0.048) * 0.95, 1.0, 32)
      const wMat = new THREE.MeshPhysicalMaterial({
        color: 0x34b4f5,
        emissive: 0x083d5e,
        emissiveIntensity: 0.28,
        roughness: 0.04,
        metalness: 0.04,
        transmission: 0.0,
        ior: 1.333,
        normalMap: this.waterNormalTex,
        normalScale: new THREE.Vector2(0.42, 0.42),
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        side: THREE.DoubleSide,
        envMapIntensity: 2.35,
      })
      const wMesh = new THREE.Mesh(geo, wMat)
      wMesh.userData.isWaterMesh = true
      wMesh.renderOrder = 2

      const capGeo = isBasin
        ? new THREE.PlaneGeometry((vinfo.hx ?? 0.12) * 1.93, (vinfo.hy ?? 0.09) * 1.93)
        : new THREE.CircleGeometry((vinfo.r_in ?? 0.048) * 0.93, 32)
      const capMat = new THREE.MeshBasicMaterial({
        map: this.waterCausticTex,
        color: 0xdaf4ff,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
      const capMesh = new THREE.Mesh(capGeo, capMat)
      capMesh.rotation.x = -Math.PI / 2
      capMesh.userData.isWaterMesh = true
      capMesh.renderOrder = 3

      const h = vinfo.fill_z || 0
      wMesh.visible = h > 0.006 && vinfo.count >= 6
      capMesh.visible = wMesh.visible
      if (wMesh.visible) {
        wMesh.scale.set(1, h, 1)
        wMesh.position.set(0, vinfo.z_floor + h * 0.5, 0)
        capMesh.position.set(0, vinfo.z_floor + h + 0.0012, 0)
      }
      parentGrp.add(wMesh, capMesh)
      this.vesselWaterMeshes.set(vname, { mesh: wMesh, capMesh, info: { ...vinfo } })
    }

    // Cyan 42cm gripper ceiling ring on height-limited high-perch tables
    if (man.hand_max_z < 0.55) {
      const perchAsm = man.assemblies.find(a => typeof a.capabilities.shelf_z === 'number')
      const perchGrp = perchAsm ? this.bodyGroups.get(`${perchAsm.asm_id}__body`) : null
      if (perchGrp) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.145, 0.162, 48),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.62, side: THREE.DoubleSide }),
        )
        ring.rotation.x = -Math.PI / 2
        ring.position.set(perchGrp.position.x, man.hand_max_z, perchGrp.position.z)
        this.scene.add(ring)
        this.ceilingRing = ring
      }
    }

    if (this.pandaLoaded && man.init_frame.panda) {
      this.applyPandaPose(man.init_frame.panda)
    }

    this.setCameraPreset('default')
    this.touch(true)
    this.pushBadges(true)
    this.callbacks.onReady?.()
    return man
  }

  public resetCurrentScene(): void {
    if (!this.manifest) return
    const man = this.manifest
    this.activeAnimCancel?.()
    this.activeAnimCancel = null
    this.busy = false
    this.ballistics = []
    for (const d of this.drops) this.dripGroup.remove(d.mesh)
    this.drops = []
    while (this.ropeGroup.children.length) this.ropeGroup.remove(this.ropeGroup.children[0])

    this.sim = this.freshSimState()
    this.sim.hostedNow = { ...man.hosted_in }

    const poses = man.init_frame.poses
    for (const [bname, grp] of this.bodyGroups.entries()) {
      const p0 = this.bodyInitPos.get(bname)
      const q0 = this.bodyInitQuat.get(bname)
      if (p0) grp.position.copy(p0)
      if (q0) grp.quaternion.copy(q0)
      const arr = poses[bname]
      const sc = arr ? (arr[7] ?? 1) : 1
      grp.visible = sc > 0.005
      grp.scale.setScalar(sc > 0.005 ? sc : 1)
      const sh = this.contactShadows.get(bname)
      if (sh) {
        sh.position.x = grp.position.x
        sh.position.z = grp.position.z
        sh.visible = grp.visible
      }
    }

    // Reset water & wettable beds
    const vessels = man.init_frame.fluid_state?.vessels ?? {}
    for (const [vname, rec] of this.vesselWaterMeshes.entries()) {
      const v0 = vessels[vname]
      if (!v0) continue
      rec.info = { ...v0 }
      const h = v0.fill_z || 0
      rec.mesh.visible = h > 0.006 && v0.count >= 6
      rec.capMesh.visible = rec.mesh.visible
      if (rec.mesh.visible) {
        rec.mesh.scale.set(1, h, 1)
        rec.mesh.position.set(0, v0.z_floor + h * 0.5, 0)
        rec.capMesh.position.set(0, v0.z_floor + h + 0.0012, 0)
      }
    }
    for (const mat of this.wettableMats.values()) {
      mat.color.setHex(0xffffff)
      mat.roughness = 1.0
    }
    if (this.pandaLoaded && man.init_frame.panda) {
      this.applyPandaPose(man.init_frame.panda)
    }
    this.touch(true)
    this.pushBadges(true)
  }

  public getManifest(): PlaySceneManifest | null {
    return this.manifest
  }

  public isBusy(): boolean {
    return this.busy
  }

  public captureThumbnailWebP(quality = 0.82): string {
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
    return this.renderer.domElement.toDataURL('image/webp', quality)
  }

  private getAsmGroup(asmId: string, partId = 'body'): THREE.Group | null {
    return this.bodyGroups.get(`${asmId}__${partId}`) ?? null
  }

  private getPartsByRole(asmId: string, role: string): THREE.Group[] {
    const out: THREE.Group[] = []
    for (const bname of this.asmBodyList.get(asmId) ?? []) {
      const m = this.bodyMetaMap.get(bname)
      const g = this.bodyGroups.get(bname)
      if (m && g && m.detachable_role === role) out.push(g)
    }
    return out
  }

  private getHostedToolsIn(containerId: string): string[] {
    return Object.entries(this.sim.hostedNow)
      .filter(([, cid]) => cid === containerId)
      .map(([tid]) => tid)
  }

  private releaseHostedTools(containerId: string, liftOffset?: THREE.Vector3): void {
    const hosted = this.getHostedToolsIn(containerId)
    for (const tid of hosted) {
      delete this.sim.hostedNow[tid]
      const grp = this.getAsmGroup(tid)
      if (grp && liftOffset) grp.position.add(liftOffset)
    }
  }

  public isContainerUnlocked(cid: string): boolean {
    return (
      this.sim.shattered.has(cid) ||
      this.sim.opened.has(cid) ||
      this.sim.melted.has(cid) ||
      this.sim.corkFloated.has(cid) ||
      this.sim.pulledOut.has(cid) ||
      this.sim.ballOut.has(cid) ||
      this.sim.highDropped.has(cid)
    )
  }

  public resolveAutoVerb(toolId: string, targetId: string, extraId?: string | null): Verb {
    const tool = this.asmMetaMap.get(toolId)
    const targ = this.asmMetaMap.get(targetId)
    if (!tool || !targ) return 'pound'
    if (extraId || tool.capabilities.is_rope) return 'tie'

    const tc = tool.capabilities
    const dlock = targ.capabilities.double_lock as string | undefined
    if (dlock === 'quench_pry') {
      if (!this.sim.bedWetted.has(targetId) && (tc.waterproof !== undefined || tc.is_vessel)) return 'contain'
      return 'pry'
    }
    if (dlock === 'melt_pry') {
      if (!this.sim.melted.has(targetId) && tc.is_heat) return 'heat'
      return 'pry'
    }
    if (dlock === 'cut_pry') {
      if (!this.sim.strapsCut.has(targetId) && tc.is_sharp) return 'cut'
      return 'pry'
    }
    const targParts = new Set((this.asmBodyList.get(targetId) ?? []).map(b => this.bodyMetaMap.get(b)?.part_id))
    const targRoles = new Set((this.asmBodyList.get(targetId) ?? []).map(b => this.bodyMetaMap.get(b)?.detachable_role))

    if (targRoles.has('branch')) return 'cut'
    if (targRoles.has('strap')) return 'cut'
    if (targRoles.has('wax')) return 'heat'
    if (targRoles.has('nail')) return 'pry'
    if (targRoles.has('intact_cover')) return 'pound'
    if (targParts.has('cork') || this.wettableMats.has(`${targetId}__body`)) return 'contain'
    if (targParts.has('ball')) return 'poke'
    if (targParts.has('suitcase') || typeof targ.capabilities.gap_h === 'number') return 'hook'
    if (targParts.has('goal_box') || typeof targ.capabilities.shelf_z === 'number') return 'hook'

    if (tc.is_heat) return 'heat'
    if (tc.is_sharp) return 'cut'
    if (tc.waterproof !== undefined) return 'contain'
    if (tc.is_hook) return 'hook'
    if ((tc.yield_torque_nm ?? 0) >= 18) return 'pry'
    return 'pound'
  }

  private checkGoalDone(): boolean {
    if (!this.manifest) return false
    if (this.manifest.is_negative) return this.sim.declaredNoneOk
    const gcs = this.manifest.goal_conditions
    if (!gcs || gcs.length === 0) return false
    return gcs.every(gc => {
      const t = gc.target
      switch (gc.kind) {
        case 'shatter': return this.sim.shattered.has(t)
        case 'lid_open': return this.sim.opened.has(t) || this.sim.melted.has(t)
        case 'melt': return this.sim.melted.has(t)
        case 'ball_out': return this.sim.ballOut.has(t)
        case 'cork_float': return this.sim.corkFloated.has(t)
        case 'wet_bed': return this.sim.bedWetted.has(t)
        case 'pull_out': return this.sim.pulledOut.has(t)
        case 'high_drop': return this.sim.highDropped.has(t)
        case 'negative_none': return this.sim.declaredNoneOk
        default: return false
      }
    })
  }

  private animateDuration(ms: number, onStep: (t: number) => void): Promise<void> {
    return new Promise(resolve => {
      const start = performance.now()
      let cancelled = false
      this.activeAnimCancel = () => {
        cancelled = true
        resolve()
      }
      const tick = (now: number) => {
        if (this.disposed || cancelled) return
        const u = Math.min(1, (now - start) / Math.max(1, ms))
        onStep(u)
        this.touch(true)
        if (u < 1) {
          requestAnimationFrame(tick)
        } else {
          this.activeAnimCancel = null
          resolve()
        }
      }
      requestAnimationFrame(tick)
    })
  }

  private spawnDroplet(origin: THREE.Vector3, vel: THREE.Vector3, colorHex: number, floorY = 0.008, scale = 1.0): void {
    const mat = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      roughness: 0.08,
      metalness: 0.0,
      transparent: true,
      opacity: 0.85,
      clearcoat: 1.0,
    })
    const mesh = new THREE.Mesh(this.dropGeo, mat)
    mesh.position.copy(origin)
    mesh.scale.setScalar(scale)
    this.dripGroup.add(mesh)
    this.drops.push({ mesh, vel: vel.clone(), floorY, life: 0, maxLife: 1.15 })
  }

  private spawnVfxSprite(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    colorHex: number,
    s0: number,
    s1: number,
    op0: number,
    maxLife: number,
    additive = true,
    grav = 0.0,
  ): void {
    if (this.vfxParticles.length > 180) return
    const mat = new THREE.SpriteMaterial({
      map: this.softGlowTex,
      color: colorHex,
      transparent: true,
      opacity: op0,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    })
    const sprite = new THREE.Sprite(mat)
    sprite.position.copy(pos)
    sprite.scale.setScalar(s0)
    sprite.renderOrder = 5
    this.vfxGroup.add(sprite)
    this.vfxParticles.push({ sprite, vel: vel.clone(), life: 0, maxLife, s0, s1, op0, grav })
  }

  private spawnWaterRipple(pos: THREE.Vector3, r0 = 0.015, r1 = 0.095, op0 = 0.42, maxLife = 1.05): void {
    if (this.vfxRings.length > 28) return
    const mat = new THREE.MeshBasicMaterial({
      color: 0xd8f4ff,
      transparent: true,
      opacity: op0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const mesh = new THREE.Mesh(this.vfxRingGeo, mat)
    mesh.rotation.x = -Math.PI / 2
    mesh.position.copy(pos)
    mesh.scale.setScalar(r0)
    mesh.renderOrder = 4
    this.vfxGroup.add(mesh)
    this.vfxRings.push({ mesh, life: 0, maxLife, r0, r1, op0 })
  }

  private emitImpactBurst(origin: THREE.Vector3, colorHex: number, count = 14): void {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4
      const spd = 0.25 + Math.random() * 0.55
      this.spawnVfxSprite(
        origin.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.04, Math.random() * 0.03, (Math.random() - 0.5) * 0.04)),
        new THREE.Vector3(Math.cos(ang) * spd, 0.28 + Math.random() * 0.42, Math.sin(ang) * spd),
        colorHex,
        0.018,
        0.004,
        0.92,
        0.42 + Math.random() * 0.28,
        true,
        -2.4,
      )
    }
  }

  private swingHingeLid(targetId: string, deg = 118): Promise<void> {
    const partNames = ['lid', 'lid_back'].filter(pn => Boolean(this.getAsmGroup(targetId, pn)))
    if (partNames.length === 0) return Promise.resolve()

    const specs = partNames.map(pn => {
      const grp = this.getAsmGroup(targetId, pn)!
      const hmeta = this.manifest?.hinges[`${targetId}__${pn}`]
      const startPos = grp.position.clone()
      const startQuat = grp.quaternion.clone()
      const pivotLocal = hmeta ? mjToThreePos(hmeta.joint_pos) : new THREE.Vector3(0, 0, -0.07)
      const axisLocal = hmeta ? mjToThreePos(hmeta.joint_axis).normalize() : new THREE.Vector3(1, 0, 0)
      const pivotWorld = startPos.clone().add(pivotLocal.clone().applyQuaternion(startQuat))
      const axisWorld = axisLocal.clone().applyQuaternion(startQuat).normalize()
      const r0 = startPos.clone().sub(pivotWorld)
      const targetRad = hmeta
        ? Math.max(Math.abs(hmeta.joint_range[0]), Math.abs(hmeta.joint_range[1])) * (hmeta.joint_range[1] >= Math.abs(hmeta.joint_range[0]) ? 1 : -1) * 0.90
        : -(deg * Math.PI) / 180
      return { grp, startQuat, pivotWorld, axisWorld, r0, targetRad }
    })

    const qRot = new THREE.Quaternion()
    return this.animateDuration(540, u => {
      const eu = easeInOut(u)
      for (const s of specs) {
        qRot.setFromAxisAngle(s.axisWorld, eu * s.targetRad)
        s.grp.position.copy(s.pivotWorld).add(s.r0.clone().applyQuaternion(qRot))
        s.grp.quaternion.copy(qRot).multiply(s.startQuat)
      }
    })
  }

  private launchBallistic(grp: THREE.Group, vel: THREE.Vector3, angVel: THREE.Vector3, floorY = 0.014): void {
    this.ballistics.push({ grp, vel, angVel, floorY, bounces: 0, active: true })
  }

  private updateShadowForBody(bname: string): void {
    const grp = this.bodyGroups.get(bname)
    const sh = this.contactShadows.get(bname)
    if (grp && sh) {
      sh.position.x = grp.position.x
      sh.position.z = grp.position.z
      sh.visible = grp.visible
    }
  }

  public async executeNone(): Promise<ActionFeedback> {
    if (!this.manifest) {
      return { ok: false, action: 'none', text_en: 'No scene loaded.', text_zh: '未加载场景。', goalDone: false }
    }
    if (this.manifest.is_negative) {
      this.sim.declaredNoneOk = true
      return {
        ok: true,
        action: 'none',
        text_en: 'Correct — every tool on this table fails the physical requirement. Declaring None solves the unsolvable table.',
        text_zh: '判定正确 — 桌面所有工具均不满足物理条件，声明无解 none() 通关！',
        goalDone: true,
      }
    }
    return {
      ok: false,
      action: 'none',
      text_en: 'A physically valid non-typical solution exists on this table. Inspect the objects closely.',
      text_zh: '本题存在可行的非典型物理解法，请双击仔细检视桌面工具与容器。',
      goalDone: false,
    }
  }

  public async executeAction(
    rawVerb: Verb,
    toolId: string,
    targetId: string,
    extraId?: string | null,
  ): Promise<ActionFeedback> {
    if (!this.manifest || this.busy) {
      return { ok: false, action: rawVerb, text_en: 'Busy…', text_zh: '正在执行物理动画…', goalDone: this.checkGoalDone() }
    }

    const tool = this.asmMetaMap.get(toolId)
    const targ = this.asmMetaMap.get(targetId)
    if (!tool || !targ) {
      return { ok: false, action: rawVerb, text_en: 'Select both a tool and a target.', text_zh: '请先选择工具和目标物体。', goalDone: false }
    }

    // Strict physical container lock check (zero shortcuts!)
    for (const checkId of [toolId, extraId].filter(Boolean) as string[]) {
      const hostCid = this.sim.hostedNow[checkId]
      if (hostCid && !this.isContainerUnlocked(hostCid)) {
        const host = this.asmMetaMap.get(hostCid)
        const item = this.asmMetaMap.get(checkId)
        return {
          ok: false,
          action: rawVerb,
          text_en: `[${item?.letter}] ${item?.label_en} is sealed inside [${host?.letter}] ${host?.label_en}. Open or extract it first.`,
          text_zh: `[${item?.letter}] ${item?.label_zh} 封锁在 [${host?.letter}] ${host?.label_zh} 内部，必须先打开容器取出！`,
          goalDone: false,
        }
      }
    }

    const verb = rawVerb === 'auto' ? this.resolveAutoVerb(toolId, targetId, extraId) : rawVerb
    this.busy = true
    this.touch(true)
    try {
      let res: ActionFeedback
      switch (verb) {
        case 'pound': res = await this.actPound(tool, targ); break
        case 'pry': res = await this.actPry(tool, targ); break
        case 'cut': res = await this.actCut(tool, targ); break
        case 'heat': res = await this.actHeat(tool, targ); break
        case 'contain': res = await this.actContain(tool, targ); break
        case 'poke': res = await this.actPoke(tool, targ); break
        case 'hook': res = await this.actHook(tool, targ); break
        case 'tie': res = await this.actTie(tool, targ, extraId ? this.asmMetaMap.get(extraId) ?? null : null); break
        default: res = await this.actPound(tool, targ); break
      }
      res.goalDone = this.checkGoalDone()
      this.pushBadges(true)
      return res
    } finally {
      if (this.pandaLoaded && this.manifest?.init_frame.panda) {
        this.applyPandaPose(this.manifest.init_frame.panda)
      }
      this.busy = false
      this.touch(true)
    }
  }

  private async actPound(tool: AssemblyMeta, targ: AssemblyMeta): Promise<ActionFeedback> {
    const tGrp = this.getAsmGroup(tool.asm_id)
    const dstGrp = this.getAsmGroup(targ.asm_id)
    if (!tGrp || !dstGrp) return { ok: false, action: 'pound', text_en: 'Invalid target.', text_zh: '无效目标。', goalDone: false }

    const p0 = tGrp.position.clone()
    const q0 = tGrp.quaternion.clone()
    const hover = dstGrp.position.clone().add(new THREE.Vector3(0, 0.34, 0.04))
    const hit = dstGrp.position.clone().add(new THREE.Vector3(0, 0.14, 0.02))
    const qWind = q0.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.48, 0, 0)))
    const qStrike = q0.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.32, 0, 0)))

    await this.animateDuration(340, u => {
      const e = easeInOut(u)
      tGrp.position.lerpVectors(p0, hover, e)
      tGrp.quaternion.slerpQuaternions(q0, qWind, e)
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })
    await this.animateDuration(150, u => {
      const e = u * u
      tGrp.position.lerpVectors(hover, hit, e)
      tGrp.quaternion.slerpQuaternions(qWind, qStrike, e)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    const mass = tool.capabilities.mass_kg ?? 0.1
    const eff = tool.capabilities.impact_efficiency ?? 0.1
    const imp = mass * 2.4 * eff
    const hasPane = this.getPartsByRole(targ.asm_id, 'intact_cover').length > 0 || this.getPartsByRole(targ.asm_id, 'shard').length > 0
    const canBreak = hasPane && mass >= 0.42 && eff >= 0.65

    if (canBreak && !this.sim.shattered.has(targ.asm_id)) {
      this.sim.shattered.add(targ.asm_id)
      this.emitImpactBurst(dstGrp.position.clone().add(new THREE.Vector3(0, 0.11, 0)), 0xe8f6ff, 18)
      for (const c of this.getPartsByRole(targ.asm_id, 'intact_cover')) c.visible = false
      const shards = this.getPartsByRole(targ.asm_id, 'shard')
      shards.forEach((sh, i) => {
        sh.visible = true
        const ang = (i / Math.max(1, shards.length)) * Math.PI * 2 + 0.3
        const spd = 0.55 + (i % 3) * 0.28
        this.launchBallistic(
          sh,
          new THREE.Vector3(Math.cos(ang) * spd, 0.85 + (i % 4) * 0.22, Math.sin(ang) * spd),
          new THREE.Vector3((i % 2 ? 1 : -1) * 7, 5, -6),
          0.012,
        )
      })
      this.releaseHostedTools(targ.asm_id)
    }

    await this.animateDuration(320, u => {
      const e = easeInOut(u)
      tGrp.position.lerpVectors(hit, p0, e)
      tGrp.quaternion.slerpQuaternions(qStrike, q0, e)
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    if (!hasPane) {
      return {
        ok: false,
        action: 'pound',
        impulseNs: imp,
        text_en: `[${targ.letter}] ${targ.label_en} does not have a brittle shell to shatter.`,
        text_zh: `[${targ.letter}] ${targ.label_zh} 没有可砸碎的脆性罩体。`,
        goalDone: false,
      }
    }
    if (canBreak) {
      return {
        ok: true,
        action: 'pound',
        impulseNs: imp,
        text_en: `[${tool.letter}] ${tool.label_en} delivered ${imp.toFixed(2)} N·s and shattered [${targ.letter}] ${targ.label_en}!`,
        text_zh: `[${tool.letter}] ${tool.label_zh} 输出 ${imp.toFixed(2)} N·s 冲击，直接砸碎 [${targ.letter}] ${targ.label_zh}！`,
        goalDone: false,
      }
    }
    return {
      ok: false,
      action: 'pound',
      impulseNs: imp,
      text_en: `[${tool.letter}] ${tool.label_en} is too light or soft (${mass.toFixed(2)} kg, ${imp.toFixed(2)} N·s) — bounced off intact.`,
      text_zh: `[${tool.letter}] ${tool.label_zh} 过轻/偏软（${mass.toFixed(2)} kg，${imp.toFixed(2)} N·s），弹开未破损。`,
      goalDone: false,
    }
  }

  private async actPry(tool: AssemblyMeta, targ: AssemblyMeta): Promise<ActionFeedback> {
    const tGrp = this.getAsmGroup(tool.asm_id)
    const dstGrp = this.getAsmGroup(targ.asm_id)
    if (!tGrp || !dstGrp) return { ok: false, action: 'pry', text_en: 'Invalid target.', text_zh: '无效目标。', goalDone: false }

    const p0 = tGrp.position.clone()
    const q0 = tGrp.quaternion.clone()
    const seam = dstGrp.position.clone().add(new THREE.Vector3(0.06, 0.12, 0.08))
    const qEngage = q0.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -0.35)))
    const qLever = q0.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.42)))

    await this.animateDuration(340, u => {
      const e = easeInOut(u)
      tGrp.position.lerpVectors(p0, seam, e)
      tGrp.quaternion.slerpQuaternions(q0, qEngage, e)
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    const torque = tool.capabilities.yield_torque_nm ?? 2.0
    const nails = this.getPartsByRole(targ.asm_id, 'nail')
    const hasLid = Boolean(this.getAsmGroup(targ.asm_id, 'lid'))
    const dlock = targ.capabilities.double_lock as string | undefined
    const barrierBlocked =
      (dlock === 'quench_pry' && !this.sim.bedWetted.has(targ.asm_id)) ||
      (dlock === 'melt_pry' && !this.sim.melted.has(targ.asm_id)) ||
      (dlock === 'cut_pry' && !this.sim.strapsCut.has(targ.asm_id))
    const canPry =
      !barrierBlocked &&
      (nails.length > 0 || hasLid) &&
      torque >= 18.0 &&
      (Boolean(dlock) || (this.getPartsByRole(targ.asm_id, 'strap').length === 0 && this.getPartsByRole(targ.asm_id, 'wax').length === 0))

    await this.animateDuration(280, u => {
      const e = easeInOut(u)
      tGrp.quaternion.slerpQuaternions(qEngage, qLever, e)
      tGrp.position.y = seam.y + (canPry ? 0.055 : 0.014) * e
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    if (canPry && !this.sim.opened.has(targ.asm_id)) {
      this.sim.opened.add(targ.asm_id)
      this.emitImpactBurst(dstGrp.position.clone().add(new THREE.Vector3(0, 0.11, 0.06)), 0xffda88, 10)
      nails.forEach((n, i) => {
        this.launchBallistic(
          n,
          new THREE.Vector3((i % 2 === 0 ? -1 : 1) * 0.45, 0.95, 0.42),
          new THREE.Vector3(8, 5, -7),
          0.008,
        )
      })
      await this.swingHingeLid(targ.asm_id)
      this.releaseHostedTools(targ.asm_id)
    }

    await this.animateDuration(300, u => {
      const e = easeInOut(u)
      tGrp.position.lerpVectors(tGrp.position, p0, e)
      tGrp.quaternion.slerpQuaternions(qLever, q0, e)
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    if (canPry) {
      return {
        ok: true,
        action: 'pry',
        torqueNm: torque,
        text_en: `[${tool.letter}] ${tool.label_en} (${torque.toFixed(0)} N·m) popped the fasteners and pried open [${targ.letter}] ${targ.label_en}!`,
        text_zh: `[${tool.letter}] ${tool.label_zh}（${torque.toFixed(0)} N·m 刚度）撬断铆钉并掀开 [${targ.letter}] ${targ.label_zh}！`,
        goalDone: false,
      }
    }
    return {
      ok: false,
      action: 'pry',
      torqueNm: torque,
      text_en:
        torque < 18
          ? `[${tool.letter}] ${tool.label_en} flexed under load (${torque.toFixed(1)} N·m < 18 N·m required) — seam held.`
          : `[${targ.letter}] ${targ.label_en} cannot be pried open directly — check its bindings or seal.`,
      text_zh:
        torque < 18
          ? `[${tool.letter}] ${tool.label_zh} 抗弯强度不足（${torque.toFixed(1)} N·m < 18 N·m），撬动失败。`
          : `[${targ.letter}] ${targ.label_zh} 无法直接撬开，请检查束带或蜡封。`,
      goalDone: false,
    }
  }

  private async actCut(tool: AssemblyMeta, targ: AssemblyMeta): Promise<ActionFeedback> {
    const tGrp = this.getAsmGroup(tool.asm_id)
    const dstGrp = this.getAsmGroup(targ.asm_id)
    if (!tGrp || !dstGrp) return { ok: false, action: 'cut', text_en: 'Invalid target.', text_zh: '无效目标。', goalDone: false }

    const p0 = tGrp.position.clone()
    const q0 = tGrp.quaternion.clone()
    const isSplitWrap = Boolean(targ.capabilities.is_split_wrap)
    const seamAxis = String(targ.capabilities.seam_axis || 'x')
    const seamLen = Number(targ.capabilities.seam_len || 0.22)
    const seamY = Number(targ.capabilities.seam_z || 0.12)
    const halfS = Math.max(0.085, seamLen * 0.56)
    const sliceOffset = seamAxis === 'y' ? new THREE.Vector3(0, 0, halfS) : new THREE.Vector3(halfS, 0, 0)
    const left = isSplitWrap
      ? dstGrp.position.clone().sub(sliceOffset).add(new THREE.Vector3(0, seamY + 0.025, 0))
      : dstGrp.position.clone().add(new THREE.Vector3(-0.08, 0.14, 0.05))
    const right = isSplitWrap
      ? dstGrp.position.clone().add(sliceOffset).add(new THREE.Vector3(0, seamY + 0.025, 0))
      : dstGrp.position.clone().add(new THREE.Vector3(0.09, 0.12, -0.02))
    const qSlice = isSplitWrap
      ? new THREE.Quaternion().setFromEuler(new THREE.Euler(0.18, seamAxis === 'y' ? Math.PI * 0.5 : 0, -0.45))
      : q0.clone()

    const isSharp = Boolean(tool.capabilities.is_sharp)
    const mohs = tool.capabilities.hardness_mohs ?? 1.5
    const straps = this.getPartsByRole(targ.asm_id, 'strap')
    const branches = this.getPartsByRole(targ.asm_id, 'branch')
    const canCut = isSharp && mohs >= 3.5 && (straps.length > 0 || branches.length > 0)

    await this.animateDuration(300, u => {
      const eu = easeInOut(u)
      tGrp.position.lerpVectors(p0, left, eu)
      tGrp.quaternion.slerpQuaternions(q0, qSlice, eu)
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    // During longitudinal wrap slicing, snap off each tape/stitch progressively RIGHT as the blade passes over it!
    const cutFired = new Set<number>()
    await this.animateDuration(isSplitWrap ? 460 : 260, u => {
      tGrp.position.lerpVectors(left, right, easeInOut(u))
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
      if (canCut && isSplitWrap && straps.length > 0) {
        straps.forEach((st, i) => {
          const thresh = (i + 0.5) / straps.length
          if (u >= thresh && !cutFired.has(i)) {
            cutFired.add(i)
            this.emitImpactBurst(tGrp.position.clone(), 0xffe49c, 8)
            this.launchBallistic(
              st,
              new THREE.Vector3((i % 2 ? 1 : -1) * 0.48, 0.58, 0.34),
              new THREE.Vector3(6, -4, 5),
              0.01,
            )
          }
        })
      }
    })

    if (canCut) {
      this.emitImpactBurst(dstGrp.position.clone().add(new THREE.Vector3(0, 0.11, 0)), 0xffe49c, 12)
      if (branches.length > 0) {
        this.sim.trimmed.add(targ.asm_id)
        branches.forEach((br, i) => {
          this.launchBallistic(
            br,
            new THREE.Vector3((i % 2 ? 1 : -1) * 0.42, 0.52, (i - 1.5) * 0.2),
            new THREE.Vector3(4, 6, -5),
            0.01,
          )
        })
      }
      if (straps.length > 0 && !this.sim.strapsCut.has(targ.asm_id)) {
        this.sim.strapsCut.add(targ.asm_id)
        const isDoubleLock = Boolean(targ.capabilities.double_lock)
        if (!isDoubleLock) this.sim.opened.add(targ.asm_id)
        straps.forEach((st, i) => {
          if (!cutFired.has(i)) {
            this.launchBallistic(
              st,
              new THREE.Vector3((i % 2 ? 1 : -1) * 0.5, 0.65, 0.35),
              new THREE.Vector3(6, -4, 5),
              0.01,
            )
          }
        })
        if (!isDoubleLock) {
          if (isSplitWrap) {
            const clearPos = right.clone().add(new THREE.Vector3(0.06, 0.14, 0.08))
            await this.animateDuration(180, u => {
              tGrp.position.lerpVectors(right, clearPos, easeInOut(u))
              this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
            })
          }
          await this.swingHingeLid(targ.asm_id)
          this.releaseHostedTools(targ.asm_id)
        }
      }
    }

    const retStart = tGrp.position.clone()
    await this.animateDuration(280, u => {
      const eu = easeInOut(u)
      tGrp.position.lerpVectors(retStart, p0, eu)
      tGrp.quaternion.slerpQuaternions(qSlice, q0, eu)
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    if (canCut) {
      return {
        ok: true,
        action: 'cut',
        text_en:
          branches.length > 0
            ? `[${tool.letter}] ${tool.label_en} trimmed all protruding branches off [${targ.letter}] ${targ.label_en}!`
            : `[${tool.letter}] ${tool.label_en} sliced through the bindings and opened [${targ.letter}] ${targ.label_en}!`,
        text_zh:
          branches.length > 0
            ? `[${tool.letter}] ${tool.label_zh} 削去了 [${targ.letter}] ${targ.label_zh} 上的全部突出枝杈！`
            : `[${tool.letter}] ${tool.label_zh} 割断束带并打开了 [${targ.letter}] ${targ.label_zh}！`,
        goalDone: false,
      }
    }
    return {
      ok: false,
      action: 'cut',
      text_en: !isSharp || mohs < 3.5
        ? `[${tool.letter}] ${tool.label_en} lacks a hardened cutting edge (Mohs ${mohs.toFixed(1)}) — bindings stayed intact.`
        : `[${targ.letter}] ${targ.label_en} has no straps or branches to cut.`,
      text_zh: !isSharp || mohs < 3.5
        ? `[${tool.letter}] ${tool.label_zh} 缺少锋利硬刃（莫氏硬度 ${mohs.toFixed(1)}），无法切断。`
        : `[${targ.letter}] ${targ.label_zh} 没有可切割的束带或枝杈。`,
      goalDone: false,
    }
  }

  private async actHeat(tool: AssemblyMeta, targ: AssemblyMeta): Promise<ActionFeedback> {
    const tGrp = this.getAsmGroup(tool.asm_id)
    const dstGrp = this.getAsmGroup(targ.asm_id)
    if (!tGrp || !dstGrp) return { ok: false, action: 'heat', text_en: 'Invalid target.', text_zh: '无效目标。', goalDone: false }

    const p0 = tGrp.position.clone()
    const near = dstGrp.position.clone().add(new THREE.Vector3(0.03, 0.14, 0.08))
    await this.animateDuration(320, u => {
      tGrp.position.lerpVectors(p0, near, easeInOut(u))
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    const isHeat = Boolean(tool.capabilities.is_heat)
    const heatC = tool.capabilities.heat_source_c ?? 22
    const seals = this.getPartsByRole(targ.asm_id, 'wax')
    const canMelt = isHeat && heatC >= 120 && seals.length > 0

    if (canMelt && !this.sim.melted.has(targ.asm_id)) {
      this.sim.melted.add(targ.asm_id)
      const isDoubleLock = Boolean(targ.capabilities.double_lock)
      if (!isDoubleLock) this.sim.opened.add(targ.asm_id)
      this.sim.tempC = Math.min(heatC, 165)
      let dropTick = 0
      await this.animateDuration(780, u => {
        const sc = Math.max(0.01, 1 - easeInOut(u))
        seals.forEach(s => {
          s.scale.setScalar(sc)
          if (sc <= 0.04) s.visible = false
        })
        if (Math.floor(u * 14) > dropTick && seals[0]) {
          dropTick = Math.floor(u * 14)
          const orig = seals[dropTick % seals.length].position.clone()
          const isIce = /ice|frozen|frost/i.test(targ.asm_id)
          this.spawnDroplet(orig, new THREE.Vector3((Math.random() - 0.5) * 0.08, -0.1, 0.06), isIce ? 0x62d4ff : 0xd98a2b, 0.008, 0.85)
          this.spawnVfxSprite(
            orig.clone().add(new THREE.Vector3(0, 0.02, 0)),
            new THREE.Vector3((Math.random() - 0.5) * 0.05, 0.11 + Math.random() * 0.08, (Math.random() - 0.5) * 0.05),
            0xf0f6ff,
            0.026,
            0.072,
            0.36,
            0.85,
            false,
            0.0,
          )
        }
      })
      if (!isDoubleLock) {
        await this.swingHingeLid(targ.asm_id)
        this.releaseHostedTools(targ.asm_id)
      }
    } else {
      await this.animateDuration(360, () => {})
    }

    await this.animateDuration(300, u => {
      tGrp.position.lerpVectors(near, p0, easeInOut(u))
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    if (canMelt) {
      return {
        ok: true,
        action: 'heat',
        tempC: heatC,
        text_en: `[${tool.letter}] ${tool.label_en} (${heatC.toFixed(0)}°C) melted the thermal seals and opened [${targ.letter}] ${targ.label_en}!`,
        text_zh: `[${tool.letter}] ${tool.label_zh}（${heatC.toFixed(0)}°C）熔化封蜡/冰封并打开了 [${targ.letter}] ${targ.label_zh}！`,
        goalDone: false,
      }
    }
    return {
      ok: false,
      action: 'heat',
      tempC: heatC,
      text_en: !isHeat
        ? `[${tool.letter}] ${tool.label_en} is cold (${heatC.toFixed(0)}°C) — thermal seal remained solid.`
        : `[${targ.letter}] ${targ.label_en} has no wax or ice seals to melt.`,
      text_zh: !isHeat
        ? `[${tool.letter}] ${tool.label_zh} 无热源（${heatC.toFixed(0)}°C），封口未熔化。`
        : `[${targ.letter}] ${targ.label_zh} 没有可熔化的封蜡或冰层。`,
      goalDone: false,
    }
  }

  private async actContain(tool: AssemblyMeta, targ: AssemblyMeta): Promise<ActionFeedback> {
    const tGrp = this.getAsmGroup(tool.asm_id)
    const dstGrp = this.getAsmGroup(targ.asm_id)
    const basinAsm = this.manifest?.assemblies.find(a => a.capabilities.is_water_source)
    const basinGrp = basinAsm ? this.getAsmGroup(basinAsm.asm_id) : null
    if (!tGrp || !dstGrp || !basinGrp) {
      return { ok: false, action: 'contain', text_en: 'No water source available.', text_zh: '桌面缺少水源水槽。', goalDone: false }
    }

    const p0 = tGrp.position.clone()
    const q0 = tGrp.quaternion.clone()
    const dip = basinGrp.position.clone().add(new THREE.Vector3(0, 0.09, 0))
    const lift = basinGrp.position.clone().add(new THREE.Vector3(0, 0.30, 0))
    const overDst = dstGrp.position.clone().add(new THREE.Vector3(0.06, 0.32, 0.02))
    const qPour = q0.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 1.35)))
    const isWaterproof = Boolean(tool.capabilities.waterproof)

    // 1. Dip into water basin
    await this.animateDuration(320, u => {
      tGrp.position.lerpVectors(p0, dip, easeInOut(u))
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    // 2. Lift — if leaky, pour dramatic blue water droplets straight back into the basin!
    let leakTick = 0
    await this.animateDuration(520, u => {
      tGrp.position.lerpVectors(dip, lift, easeInOut(u))
      this.updateShadowForBody(`${tool.asm_id}__body`)
      if (!isWaterproof && Math.floor(u * 26) > leakTick) {
        leakTick = Math.floor(u * 26)
        for (let k = 0; k < 2; k++) {
          this.spawnDroplet(
            tGrp.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.055, -0.02, (Math.random() - 0.5) * 0.055)),
            new THREE.Vector3((Math.random() - 0.5) * 0.08, -0.35, (Math.random() - 0.5) * 0.08),
            0x48c4ff,
            0.06,
            0.95,
          )
        }
      }
    })

    // 3. Carry to receiver & tilt to pour
    await this.animateDuration(360, u => {
      tGrp.position.lerpVectors(lift, overDst, easeInOut(u))
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    const vesselRec = this.vesselWaterMeshes.get(`${targ.asm_id}__body`)
    const corkGrp = this.getAsmGroup(targ.asm_id, 'cork')
    const corkStartY = corkGrp ? corkGrp.position.y : 0
    const hostedIds = this.getHostedToolsIn(targ.asm_id)
    const hostedStartY = hostedIds.map(id => this.getAsmGroup(id)?.position.y ?? 0)
    const wetMat = this.wettableMats.get(`${targ.asm_id}__body`)
    const rimZ = Number(targ.capabilities.rim_z ?? (corkGrp ? 0.22 : 0.06))
    const maxFillH = corkGrp
      ? Math.max(0.16, Math.min(0.20, rimZ - (vesselRec?.info.z_floor ?? 0.024) - 0.012))
      : Math.max(0.014, Math.min(0.028, rimZ - (vesselRec?.info.z_floor ?? 0.022) - 0.012))

    let pourTick = 0
    await this.animateDuration(780, u => {
      const e = easeInOut(u)
      tGrp.quaternion.slerpQuaternions(q0, qPour, Math.min(1, e * 1.4))
      if (isWaterproof) {
        if (Math.floor(u * 32) > pourTick) {
          pourTick = Math.floor(u * 32)
          this.spawnDroplet(
            tGrp.position.clone().add(new THREE.Vector3(-0.045, -0.015, 0)),
            new THREE.Vector3(-0.08, -0.45, (Math.random() - 0.5) * 0.05),
            0x3dbdff,
            dstGrp.position.y + 0.05,
            1.05,
          )
          if (pourTick % 4 === 0 && vesselRec) {
            const sp = dstGrp.position.clone().add(new THREE.Vector3(0, vesselRec.info.z_floor + Math.max(0.02, vesselRec.info.fill_z) + 0.01, 0))
            this.spawnWaterRipple(sp, 0.010, Math.min(0.056, (vesselRec.info.r_in ?? 0.048) * 0.92), 0.56, 0.65)
            this.spawnVfxSprite(
              sp,
              new THREE.Vector3((Math.random() - 0.5) * 0.16, 0.18 + Math.random() * 0.14, (Math.random() - 0.5) * 0.16),
              0xbbeeff,
              0.014,
              0.004,
              0.85,
              0.42,
              true,
              -2.6,
            )
          }
        }
        if (vesselRec) {
          const targetH = Math.max(vesselRec.info.fill_z, maxFillH)
          const curH = vesselRec.info.fill_z + (targetH - vesselRec.info.fill_z) * e
          vesselRec.mesh.visible = true
          vesselRec.capMesh.visible = true
          vesselRec.mesh.scale.set(1, Math.max(0.01, curH), 1)
          vesselRec.mesh.position.set(0, vesselRec.info.z_floor + curH * 0.5, 0)
          vesselRec.capMesh.position.set(0, vesselRec.info.z_floor + curH + 0.0012, 0)
          if (corkGrp) {
            const rise = 0.165 * e
            corkGrp.position.y = corkStartY + rise
            hostedIds.forEach((hid, idx) => {
              const hg = this.getAsmGroup(hid)
              if (hg) hg.position.y = hostedStartY[idx] + rise
            })
          }
        }
        if (wetMat) {
          wetMat.color.lerpColors(new THREE.Color(0xffffff), new THREE.Color(0x524c44), e)
          wetMat.roughness = 1.0 - 0.72 * e
        }
      }
    })

    if (isWaterproof) {
      if (vesselRec) vesselRec.info.fill_z = maxFillH
      if (corkGrp) {
        this.sim.corkFloated.add(targ.asm_id)
        this.releaseHostedTools(targ.asm_id)
      }
      if (wetMat || targ.capabilities.wettable) {
        this.sim.bedWetted.add(targ.asm_id)
      }
    }

    await this.animateDuration(340, u => {
      const e = easeInOut(u)
      tGrp.position.lerpVectors(overDst, p0, e)
      tGrp.quaternion.slerpQuaternions(qPour, q0, e)
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    if (isWaterproof) {
      return {
        ok: true,
        action: 'contain',
        text_en: corkGrp
          ? `[${tool.letter}] ${tool.label_en} carried water cleanly and floated the cork up to the rim of [${targ.letter}] ${targ.label_en}!`
          : `[${tool.letter}] ${tool.label_en} poured water into [${targ.letter}] ${targ.label_en} and soaked the dry bed!`,
        text_zh: corkGrp
          ? `[${tool.letter}] ${tool.label_zh} 完美盛水倒入 [${targ.letter}] ${targ.label_zh}，浮力将软木塞托起至筒口！`
          : `[${tool.letter}] ${tool.label_zh} 成功运水润湿 [${targ.letter}] ${targ.label_zh}！`,
        goalDone: false,
      }
    }
    return {
      ok: false,
      action: 'contain',
      text_en: `[${tool.letter}] ${tool.label_en} is perforated or open-bottomed — water drained straight back into the basin!`,
      text_zh: `[${tool.letter}] ${tool.label_zh} 漏水/有孔洞，提起时水流直接漏回水槽，到达容器时已空！`,
      goalDone: false,
    }
  }

  private async actPoke(tool: AssemblyMeta, targ: AssemblyMeta): Promise<ActionFeedback> {
    const tGrp = this.getAsmGroup(tool.asm_id)
    const dstGrp = this.getAsmGroup(targ.asm_id)
    const ballGrp = this.getAsmGroup(targ.asm_id, 'ball')
    if (!tGrp || !dstGrp) return { ok: false, action: 'poke', text_en: 'Invalid target.', text_zh: '无效目标。', goalDone: false }

    const p0 = tGrp.position.clone()
    const q0 = tGrp.quaternion.clone()
    const pipeAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(dstGrp.quaternion).normalize()
    const entry = dstGrp.position.clone().addScaledVector(pipeAxis, -0.34)
    entry.y = Math.max(0.08, dstGrp.position.y)

    const hasBranches = this.getPartsByRole(tool.asm_id, 'branch').length > 0 && !this.sim.trimmed.has(tool.asm_id)
    const isRope = Boolean(tool.capabilities.is_rope)
    const torque = isRope ? 0.2 : (tool.capabilities.yield_torque_nm ?? 1.0)
    const lenM = tool.capabilities.length_m ?? 0.2
    const canPoke = Boolean(ballGrp) && !isRope && !hasBranches && torque >= 5.0 && lenM >= 0.45

    await this.animateDuration(320, u => {
      tGrp.position.lerpVectors(p0, entry, easeInOut(u))
      tGrp.quaternion.slerpQuaternions(q0, dstGrp.quaternion, easeInOut(u))
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    const thrustDist = hasBranches ? 0.04 : torque < 5 ? 0.08 : lenM < 0.45 ? 0.16 : 0.34
    const endPos = entry.clone().addScaledVector(pipeAxis, thrustDist)
    await this.animateDuration(420, u => {
      tGrp.position.lerpVectors(entry, endPos, easeInOut(u))
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    if (canPoke && ballGrp && !this.sim.ballOut.has(targ.asm_id)) {
      this.sim.ballOut.add(targ.asm_id)
      this.launchBallistic(
        ballGrp,
        pipeAxis.clone().multiplyScalar(0.95).add(new THREE.Vector3(0, 0.15, 0.05)),
        new THREE.Vector3(0, 0, -14),
        0.022,
      )
      this.releaseHostedTools(targ.asm_id)
    }

    await this.animateDuration(320, u => {
      tGrp.position.lerpVectors(endPos, p0, easeInOut(u))
      tGrp.quaternion.slerpQuaternions(dstGrp.quaternion, q0, easeInOut(u))
      this.moveGantryOverhead(tGrp.position.x, tGrp.position.z, tGrp.position.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    })

    if (canPoke) {
      return {
        ok: true,
        action: 'poke',
        text_en: `[${tool.letter}] ${tool.label_en} (${Math.round(lenM * 100)} cm, rigid) glided through [${targ.letter}] and pushed the sphere out!`,
        text_zh: `[${tool.letter}] ${tool.label_zh}（${Math.round(lenM * 100)} cm 刚性）顺利穿管并将铁球顶出！`,
        goalDone: false,
      }
    }
    if (hasBranches) {
      return {
        ok: false,
        action: 'poke',
        text_en: `Protruding branches on [${tool.letter}] jammed against the pipe mouth — cut them off first!`,
        text_zh: `[${tool.letter}] 侧枝卡在管口外无法进入管道 — 请先用利刃削枝！`,
        goalDone: false,
      }
    }
    if (torque < 5) {
      return {
        ok: false,
        action: 'poke',
        text_en: `[${tool.letter}] ${tool.label_en} is too flexible (${torque.toFixed(1)} N·m) and buckled before pushing the ball.`,
        text_zh: `[${tool.letter}] ${tool.label_zh} 过于柔软（${torque.toFixed(1)} N·m），推入时弯折无法顶出铁球。`,
        goalDone: false,
      }
    }
    return {
      ok: false,
      action: 'poke',
      text_en: `[${tool.letter}] ${tool.label_en} is too short (${Math.round(lenM * 100)} cm < 45 cm) to reach all the way through.`,
      text_zh: `[${tool.letter}] ${tool.label_zh} 长度不足（${Math.round(lenM * 100)} cm < 45 cm），够不到管内铁球。`,
      goalDone: false,
    }
  }

  private async actHook(tool: AssemblyMeta, targ: AssemblyMeta): Promise<ActionFeedback> {
    const tGrp = this.getAsmGroup(tool.asm_id)
    const dstGrp = this.getAsmGroup(targ.asm_id)
    if (!tGrp || !dstGrp || !this.manifest) {
      return { ok: false, action: 'hook', text_en: 'Invalid target.', text_zh: '无效目标。', goalDone: false }
    }

    const lash = this.sim.lashes.get(tool.asm_id)
    const partnerGrp = lash ? this.getAsmGroup(lash.frontAsm === tool.asm_id ? lash.backAsm : lash.frontAsm) : null
    const effLen = lash ? lash.combinedLen : tool.capabilities.length_m ?? 0.25
    const hasHook =
      Boolean(tool.capabilities.is_hook) ||
      Boolean(lash && (this.asmMetaMap.get(lash.frontAsm)?.capabilities.is_hook || this.asmMetaMap.get(lash.backAsm)?.capabilities.is_hook))

    const p0 = tGrp.position.clone()
    const q0 = tGrp.quaternion.clone()
    const partnerOffset = partnerGrp ? partnerGrp.position.clone().sub(p0) : null
    const ropeOffset = lash ? lash.ropeMesh.position.clone().sub(p0) : null

    const moveAssembly = (pos: THREE.Vector3) => {
      tGrp.position.copy(pos)
      if (partnerGrp && partnerOffset) partnerGrp.position.copy(pos).add(partnerOffset)
      if (lash && ropeOffset) lash.ropeMesh.position.copy(pos).add(ropeOffset)
      this.moveGantryOverhead(pos.x, pos.z, pos.y)
      this.updateShadowForBody(`${tool.asm_id}__body`)
    }

    // Mode A: High-perch under 42 cm ceiling!
    const shelfZ = targ.capabilities.shelf_z
    const goalBox = this.getAsmGroup(targ.asm_id, 'goal_box')
    if (typeof shelfZ === 'number' || goalBox) {
      const targetH = typeof shelfZ === 'number' ? shelfZ : 0.74
      const ceilingY = this.manifest.hand_max_z
      const reachY = ceilingY + effLen
      const canReach = hasHook && reachY >= targetH + 0.14

      const reachHandPos = new THREE.Vector3(dstGrp.position.x, Math.min(ceilingY, targetH - 0.04), dstGrp.position.z + 0.12)
      await this.animateDuration(420, u => {
        moveAssembly(new THREE.Vector3().lerpVectors(p0, reachHandPos, easeInOut(u)))
      })

      if (canReach && goalBox && !this.sim.highDropped.has(targ.asm_id)) {
        this.sim.highDropped.add(targ.asm_id)
        this.launchBallistic(
          goalBox,
          new THREE.Vector3(-0.32, 0.18, 0.55),
          new THREE.Vector3(6, 4, -5),
          0.032,
        )
        this.releaseHostedTools(targ.asm_id)
      }

      await this.animateDuration(360, u => {
        moveAssembly(new THREE.Vector3().lerpVectors(reachHandPos, p0, easeInOut(u)))
      })

      if (canReach) {
        return {
          ok: true,
          action: 'hook',
          text_en: `Extended hooked pole (${Math.round(effLen * 100)} cm + ${Math.round(ceilingY * 100)} cm ceiling) hooked the top ring and dropped the target!`,
          text_zh: `延长钩杆（${Math.round(effLen * 100)} cm + ${Math.round(ceilingY * 100)} cm 限高）成功勾落高处目标盒！`,
          goalDone: false,
        }
      }
      return {
        ok: false,
        action: 'hook',
        text_en: !hasHook
          ? `[${tool.letter}] has no curved hook to engage the ring.`
          : `Robot gripper stopped at the ${Math.round(ceilingY * 100)} cm ceiling — ${Math.round(effLen * 100)} cm tool falls short of the ${Math.round(targetH * 100)} cm perch! Tie a shaft to extend reach.`,
        text_zh: !hasHook
          ? `[${tool.letter}] 没有弯钩结构，无法勾住顶环。`
          : `机械手受限于 ${Math.round(ceilingY * 100)} cm 限高，${Math.round(effLen * 100)} cm 工具够不到 ${Math.round(targetH * 100)} cm 高台！请先用绳索捆绑延长。`,
        goalDone: false,
      }
    }

    // Mode B: Low-gap under-bed / radiator tray pull!
    const suitcase = this.getAsmGroup(targ.asm_id, 'suitcase')
    const hostedIds = this.getHostedToolsIn(targ.asm_id)
    const reachIn = dstGrp.position.clone().add(new THREE.Vector3(0, 0.04, 0.06))
    const pullBack = dstGrp.position.clone().add(new THREE.Vector3(0, 0.04, 0.37))

    await this.animateDuration(340, u => {
      moveAssembly(new THREE.Vector3().lerpVectors(p0, reachIn, easeInOut(u)))
    })

    const suitStartZ = suitcase ? suitcase.position.z : 0
    const hostedStartZ = hostedIds.map(id => this.getAsmGroup(id)?.position.z ?? 0)
    const canPull = hasHook && Boolean(suitcase)

    await this.animateDuration(460, u => {
      const e = easeInOut(u)
      moveAssembly(new THREE.Vector3().lerpVectors(reachIn, pullBack, e))
      if (canPull && suitcase && !this.sim.pulledOut.has(targ.asm_id)) {
        const dz = 0.31 * e
        suitcase.position.z = suitStartZ + dz
        hostedIds.forEach((hid, idx) => {
          const hg = this.getAsmGroup(hid)
          if (hg) hg.position.z = hostedStartZ[idx] + dz
        })
      }
    })

    if (canPull && !this.sim.pulledOut.has(targ.asm_id)) {
      this.sim.pulledOut.add(targ.asm_id)
      this.releaseHostedTools(targ.asm_id)
    }

    await this.animateDuration(320, u => {
      moveAssembly(new THREE.Vector3().lerpVectors(pullBack, p0, easeInOut(u)))
      tGrp.quaternion.copy(q0)
    })

    if (canPull) {
      return {
        ok: true,
        action: 'hook',
        text_en: `[${tool.letter}] ${tool.label_en} slid flat into the low gap and pulled the tray 31 cm out into the open!`,
        text_zh: `[${tool.letter}] ${tool.label_zh} 平放伸入低矮缝隙，平稳拖出内部托盘 31 cm！`,
        goalDone: false,
      }
    }
    return {
      ok: false,
      action: 'hook',
      text_en: `[${tool.letter}] ${tool.label_en} has no intact hook tip — slipped right past the tray handle.`,
      text_zh: `[${tool.letter}] ${tool.label_zh} 缺少完整弯钩，伸入缝隙后打滑空出。`,
      goalDone: false,
    }
  }

  private async actTie(rope: AssemblyMeta, a: AssemblyMeta, b: AssemblyMeta | null): Promise<ActionFeedback> {
    if (!b) {
      return {
        ok: false,
        action: 'tie',
        text_en: 'Lashing requires 3 objects: Slot A (cord/tape) + Slot B (hook) + Slot C (extension rod).',
        text_zh: '捆绑需要选择 3 个物体：A（绳/胶带）+ B（钩具）+ C（延长杆）。',
        goalDone: false,
      }
    }
    const isRope = Boolean(rope.capabilities.is_rope)
    const lashA = Boolean(a.capabilities.lashable)
    const lashB = Boolean(b.capabilities.lashable)
    if (!isRope) {
      return {
        ok: false,
        action: 'tie',
        text_en: `[${rope.letter}] ${rope.label_en} snapped or has zero tensile strength — cannot bind the poles.`,
        text_zh: `[${rope.letter}] ${rope.label_zh} 已断/脆化无抗拉强度，无法捆绑。`,
        goalDone: false,
      }
    }
    if (!lashA || !lashB) {
      return {
        ok: false,
        action: 'tie',
        text_en: 'Select two rigid lashable shafts (e.g. a short hook and a dowel/rod).',
        text_zh: '请选择两根可绑扎的刚性杆件（如短钩 + 延长直杆）。',
        goalDone: false,
      }
    }

    // Orient hook forward!
    const front = a.capabilities.is_hook ? a : b
    const back = front === a ? b : a
    const fGrp = this.getAsmGroup(front.asm_id)
    const bGrp = this.getAsmGroup(back.asm_id)
    const rGrp = this.getAsmGroup(rope.asm_id)
    if (!fGrp || !bGrp || !rGrp) {
      return { ok: false, action: 'tie', text_en: 'Missing geometry.', text_zh: '几何体缺失。', goalDone: false }
    }

    const fLen = front.capabilities.length_m ?? 0.30
    const bLen = back.capabilities.length_m ?? 0.30
    const combinedLen = fLen + bLen - 0.065

    const bStart = bGrp.position.clone()
    const bTarget = fGrp.position.clone().add(new THREE.Vector3(-(fLen * 0.5 + bLen * 0.5 - 0.065), 0, 0.012))
    await this.animateDuration(420, u => {
      bGrp.position.lerpVectors(bStart, bTarget, easeInOut(u))
      this.moveGantryOverhead(fGrp.position.x, fGrp.position.z)
      this.updateShadowForBody(`${back.asm_id}__body`)
    })

    // Consume loose rope coil & wrap a real 3D helical rope binding around the coaxial joint!
    rGrp.visible = false
    this.updateShadowForBody(`${rope.asm_id}__body`)
    const jointCenter = fGrp.position.clone().add(bGrp.position).multiplyScalar(0.5)
    const pts: THREE.Vector3[] = []
    for (let i = 0; i <= 56; i++) {
      const t = i / 56
      const ang = t * 6.5 * Math.PI * 2
      pts.push(new THREE.Vector3((t - 0.5) * 0.075, Math.cos(ang) * 0.022, Math.sin(ang) * 0.022))
    }
    const tubeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.0044, 8, false)
    const ropeMat = getPBRMaterial(String(rope.capabilities.rope_mat ?? 'hemp_rope'))
    const ropeMesh = new THREE.Mesh(tubeGeo, ropeMat)
    ropeMesh.position.copy(jointCenter)
    ropeMesh.castShadow = true
    this.ropeGroup.add(ropeMesh)

    const link: ActiveLash = { frontAsm: front.asm_id, backAsm: back.asm_id, ropeAsm: rope.asm_id, combinedLen, ropeMesh }
    this.sim.lashes.set(front.asm_id, link)
    this.sim.lashes.set(back.asm_id, link)

    return {
      ok: true,
      action: 'tie',
      text_en: `[${rope.letter}] bound [${front.letter}] + [${back.letter}] coaxially into a ${Math.round(combinedLen * 100)} cm extended hooked pole!`,
      text_zh: `[${rope.letter}] 已将 [${front.letter}] 与 [${back.letter}] 同轴扎紧，形成 ${Math.round(combinedLen * 100)} cm 延长钩杆！`,
      goalDone: false,
    }
  }

  // ---- 360° Dark-Studio Object Inspector ----
  public attachInspectorCanvas(canvas: HTMLCanvasElement | null): void {
    if (this.inspRenderer) {
      this.inspCtrl?.dispose()
      this.inspEnvDisp?.()
      this.inspRenderer.dispose()
      this.inspRenderer = null
      this.inspScene = null
      this.inspCam = null
      this.inspCtrl = null
      this.inspRoot = null
    }
    this.inspCanvas = canvas
    if (!canvas) return

    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false })
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
    r.toneMapping = THREE.ACESFilmicToneMapping
    r.toneMappingExposure = 1.18
    r.outputColorSpace = THREE.SRGBColorSpace
    r.setSize(Math.max(1, canvas.clientWidth), Math.max(1, canvas.clientHeight), false)

    const sc = new THREE.Scene()
    sc.background = new THREE.Color(0x11151d)
    const cam = new THREE.PerspectiveCamera(36, Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight), 0.01, 20)
    cam.position.set(0.35, 0.24, 0.42)

    const ctrl = new OrbitControls(cam, canvas)
    ctrl.enableDamping = true
    ctrl.dampingFactor = 0.08
    ctrl.enablePan = false
    ctrl.addEventListener('change', () => {
      this.inspDirty = true
    })
    ctrl.addEventListener('start', () => {
      this.inspSpinUntilMs = 0
    })

    sc.add(new THREE.HemisphereLight(0xfffaf2, 0x3b4456, 0.65))
    const k1 = new THREE.DirectionalLight(0xfff8ee, 1.8)
    k1.position.set(1.5, 2.2, 1.6)
    sc.add(k1)
    const k2 = new THREE.DirectionalLight(0xaad0ff, 0.75)
    k2.position.set(-1.6, 1.0, -1.3)
    sc.add(k2)

    const root = new THREE.Group()
    sc.add(root)

    this.inspRenderer = r
    this.inspScene = sc
    this.inspCam = cam
    this.inspCtrl = ctrl
    this.inspRoot = root

    void loadStudioHdrBuffer().then(buf => {
      if (this.disposed || !this.inspRenderer || !this.inspScene) return
      const built = buildHdrEnvTexture(this.inspRenderer, buf)
      this.inspEnvDisp = built.dispose
      this.inspScene.environment = built.env
      this.inspDirty = true
    })
  }

  public async showInInspector(asmId: string | null): Promise<void> {
    this.inspOpen = Boolean(asmId)
    if (!asmId || !this.inspRoot || !this.inspCam || !this.inspCtrl || !this.inspRenderer || !this.inspCanvas) return

    this.inspRenderer.setSize(
      Math.max(1, this.inspCanvas.clientWidth),
      Math.max(1, this.inspCanvas.clientHeight),
      false,
    )
    this.inspCam.aspect = Math.max(1, this.inspCanvas.clientWidth) / Math.max(1, this.inspCanvas.clientHeight)
    this.inspCam.updateProjectionMatrix()

    while (this.inspRoot.children.length) this.inspRoot.remove(this.inspRoot.children[0])
    this.inspRoot.position.set(0, 0, 0)
    this.inspRoot.rotation.set(0, 0, 0)
    this.inspRoot.scale.setScalar(1)

    const inner = new THREE.Group()
    const bnames = this.asmBodyList.get(asmId) ?? []
    const rootPos = this.bodyInitPos.get(`${asmId}__body`) ?? new THREE.Vector3()
    for (const bname of bnames) {
      const src = this.bodyGroups.get(bname)
      const meta = this.bodyMetaMap.get(bname)
      if (!src || !meta || meta.detachable_role === 'shard') continue
      const clone = src.clone(true)
      // Remove internal water-volume helper meshes so Box3 fits the true object geometry tightly!
      for (let ci = clone.children.length - 1; ci >= 0; ci--) {
        if (clone.children[ci].userData?.isWaterMesh) clone.remove(clone.children[ci])
      }
      clone.visible = true
      clone.scale.setScalar(1)
      clone.position.sub(rootPos)
      inner.add(clone)
    }

    const box = new THREE.Box3().setFromObject(inner)
    const center = box.getCenter(new THREE.Vector3())
    const sphere = box.getBoundingSphere(new THREE.Sphere())
    inner.position.sub(center)
    // Normalize every inspected asset to radius=0.52m so tiny and large objects alike fill ~65% of the studio frame!
    const normScale = sphere.radius > 1e-4 ? 0.52 / sphere.radius : 1
    const holder = new THREE.Group()
    holder.scale.setScalar(normScale)
    holder.add(inner)
    this.inspRoot.add(holder)

    const asp = Math.max(0.5, this.inspCam.aspect)
    const zoom = asp < 1.0 ? Math.min(1.45, 1.05 / asp) : 1.0
    this.inspCam.position.set(0.82 * zoom, 0.54 * zoom, 1.24 * zoom)
    this.inspCtrl.target.set(0, 0, 0)
    this.inspCtrl.update()
    this.inspSpinUntilMs = performance.now() + 14000
    this.inspDirty = true
  }

  private pushBadges(force = false): void {
    if (!this.callbacks.onBadgesUpdate || !this.manifest) return
    const now = performance.now()
    if (!force && now - this.lastBadgePushMs < 50) return
    this.lastBadgePushMs = now

    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    const v = new THREE.Vector3()
    const out: ProjectedBadge[] = []
    for (const a of this.manifest.assemblies) {
      const grp = this.getAsmGroup(a.asm_id)
      if (!grp || !grp.visible) continue
      const isHosted = Boolean(this.sim.hostedNow[a.asm_id])
      if (isHosted) continue
      v.copy(grp.position)
      v.y += a.capabilities.shelf_z ? (a.capabilities.shelf_z as number) + 0.14 : 0.14
      v.project(this.camera)
      const vis = v.z >= -1 && v.z <= 1
      out.push({
        asm_id: a.asm_id,
        letter: a.letter,
        label_en: a.label_en,
        label_zh: a.label_zh,
        x: (v.x * 0.5 + 0.5) * w,
        y: (-v.y * 0.5 + 0.5) * h,
        visible: vis,
        hosted: isHosted,
        hostsCount: a.hosts.length,
        unlocked: this.isContainerUnlocked(a.asm_id),
        isWaterSource: Boolean(a.capabilities.is_water_source),
      })
    }
    this.callbacks.onBadgesUpdate(out)
  }

  private stepBallisticsAndDrops(dt: number): boolean {
    let anyActive = false
    for (const b of this.ballistics) {
      if (!b.active) continue
      anyActive = true
      b.vel.y += -9.81 * dt
      b.grp.position.addScaledVector(b.vel, dt)
      b.grp.rotation.x += b.angVel.x * dt
      b.grp.rotation.y += b.angVel.y * dt
      b.grp.rotation.z += b.angVel.z * dt
      if (b.grp.position.y <= b.floorY) {
        b.grp.position.y = b.floorY
        if (Math.abs(b.vel.y) > 0.25 && b.bounces < 3) {
          b.vel.y = -b.vel.y * 0.36
          b.vel.x *= 0.62
          b.vel.z *= 0.62
          b.angVel.multiplyScalar(0.55)
          b.bounces++
        } else {
          b.vel.multiplyScalar(0.75)
          b.angVel.multiplyScalar(0.65)
          if (b.vel.lengthSq() < 0.001) b.active = false
        }
      }
    }

    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]
      anyActive = true
      d.life += dt
      d.vel.y += WATER_GRAV * dt
      d.mesh.position.addScaledVector(d.vel, dt)
      if (d.mesh.position.y <= d.floorY || d.life >= d.maxLife) {
        this.dripGroup.remove(d.mesh)
        ;(d.mesh.material as THREE.Material).dispose()
        this.drops.splice(i, 1)
      }
    }
    return anyActive
  }

  private stepLiveVfx(now: number, dt: number): boolean {
    const t = now * 0.001
    let active = false

    // 1. Live water ripples, caustic surface shimmer & gentle meniscus heave
    if (this.vesselWaterMeshes.size > 0) {
      active = true
      this.waterNormalTex.offset.x = (t * 0.14) % 1
      this.waterNormalTex.offset.y = (t * 0.09 + Math.sin(t * 0.8) * 0.03) % 1
      this.waterCausticTex.offset.x = (-t * 0.11) % 1
      this.waterCausticTex.offset.y = (t * 0.07) % 1
      if (!this.busy) {
        for (const rec of this.vesselWaterMeshes.values()) {
          if (!rec.mesh.visible) {
            rec.capMesh.visible = false
            continue
          }
          const baseH = rec.info.fill_z || 0.05
          const wave = 0.0016 * Math.sin(t * 3.6 + baseH * 28.0)
          const curH = Math.max(0.005, baseH + wave)
          rec.mesh.scale.set(1, curH, 1)
          rec.mesh.position.set(0, rec.info.z_floor + curH * 0.5, 0)
          rec.capMesh.visible = true
          rec.capMesh.position.set(0, rec.info.z_floor + curH + 0.0012, 0)
          ;(rec.capMesh.material as THREE.MeshBasicMaterial).opacity = 0.34 + 0.10 * Math.sin(t * 2.9 + baseH * 15)
        }
      }
      this.vfxRippleAcc += dt
      if (this.vfxRippleAcc >= 0.72) {
        this.vfxRippleAcc = 0
        for (const [vname, rec] of this.vesselWaterMeshes.entries()) {
          if (!rec.mesh.visible) continue
          const grp = this.bodyGroups.get(vname)
          if (!grp || !grp.visible) continue
          const isBasin = rec.info.kind === 'box_basin'
          const jx = isBasin ? (Math.random() - 0.5) * ((rec.info.hx ?? 0.12) * 1.1) : (Math.random() - 0.5) * ((rec.info.r_in ?? 0.045) * 0.6)
          const jz = isBasin ? (Math.random() - 0.5) * ((rec.info.hy ?? 0.09) * 1.1) : (Math.random() - 0.5) * ((rec.info.r_in ?? 0.045) * 0.6)
          const rPos = new THREE.Vector3(jx, rec.info.z_floor + (rec.info.fill_z || 0.05) + 0.0025, jz)
            .applyQuaternion(grp.quaternion)
            .add(grp.position)
          this.spawnWaterRipple(rPos, 0.012, isBasin ? 0.088 : Math.min(0.045, (rec.info.r_in ?? 0.045) * 0.86), 0.34, 1.15)
        }
      }
    }

    // 2. Live flickering 3D flames, rising glowing embers, smoke wisps & cold frost vapor
    this.vfxEmitAcc += dt
    const shouldEmit = this.vfxEmitAcc >= 0.085
    if (shouldEmit) this.vfxEmitAcc = 0

    for (let idx = 0; idx < this.heatSources.length; idx++) {
      const hs = this.heatSources[idx]
      const grp = this.bodyGroups.get(hs.bodyName)
      if (!grp) continue
      const hostCid = this.sim.hostedNow[hs.asmId]
      const hiddenInside = Boolean(hostCid && !this.isContainerUnlocked(hostCid))
      hs.flameRig.visible = !hiddenInside && grp.visible
      if (!hs.flameRig.visible) {
        hs.light.intensity = 0
        continue
      }
      active = true
      const tipW = hs.tipLocal3.clone().applyQuaternion(grp.quaternion).add(grp.position)
      hs.light.position.copy(tipW)
      hs.flameRig.position.copy(tipW)

      const ph = idx * 2.13
      const flick = 1.0 + 0.18 * Math.sin(t * 17.5 + ph) + 0.11 * Math.sin(t * 29.3 + ph * 1.7)
      hs.light.intensity = (hs.isFlame ? 1.32 : 0.96) * flick

      if (hs.outer && hs.inner && hs.glow) {
        const bs = hs.isFlame ? 1.0 : 0.74
        const sy = bs * (0.86 + 0.34 * (0.5 + 0.5 * Math.sin(t * 15.2 + ph)) + 0.14 * Math.sin(t * 26.4 + ph))
        const sx = bs * (0.90 + 0.18 * Math.cos(t * 19.1 + ph))
        hs.outer.scale.set(sx, sy, sx)
        hs.outer.rotation.z = 0.16 * Math.sin(t * 11.4 + ph)
        hs.outer.rotation.x = 0.11 * Math.cos(t * 13.7 + ph)
        hs.inner.scale.set(sx * 0.92, sy * 0.90, sx * 0.92)
        hs.inner.rotation.z = hs.outer.rotation.z * 0.7
        hs.glow.scale.setScalar(0.095 * bs * flick)
      }

      if (shouldEmit) {
        if (Math.random() < 0.78) {
          const ep = tipW.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.018, 0.028, (Math.random() - 0.5) * 0.018))
          this.spawnVfxSprite(
            ep,
            new THREE.Vector3((Math.random() - 0.5) * 0.052, 0.15 + Math.random() * 0.14, (Math.random() - 0.5) * 0.052),
            0xff5a08,
            0.013,
            0.003,
            0.95,
            0.78 + Math.random() * 0.45,
            false,
            0.0,
          )
        }
        if (Math.random() < 0.48) {
          const sp = tipW.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.020, 0.055, (Math.random() - 0.5) * 0.020))
          this.spawnVfxSprite(
            sp,
            new THREE.Vector3((Math.random() - 0.5) * 0.032, 0.08 + Math.random() * 0.06, (Math.random() - 0.5) * 0.032),
            0x8f8880,
            0.028,
            0.078,
            0.22,
            1.15 + Math.random() * 0.5,
            false,
            0.0,
          )
        }
      }
    }

    if (this.frostSources.length > 0) {
      active = true
      if (shouldEmit) {
        for (const fs of this.frostSources) {
          if (this.isContainerUnlocked(fs.asmId)) continue
          const grp = this.bodyGroups.get(fs.bodyName)
          if (!grp || !grp.visible) continue
          if (Math.random() < 0.56) {
            const fp = grp.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.16, 0.06 + Math.random() * 0.09, (Math.random() - 0.5) * 0.14))
            this.spawnVfxSprite(
              fp,
              new THREE.Vector3((Math.random() - 0.5) * 0.030, -0.026 - Math.random() * 0.024, (Math.random() - 0.5) * 0.030),
              0x7cd6ff,
              0.048,
              0.105,
              0.34,
              1.40 + Math.random() * 0.5,
              false,
              0.0,
            )
          }
        }
      }
    }

    // 3. Advance active VFX sprites & expanding water ripple rings
    for (let i = this.vfxParticles.length - 1; i >= 0; i--) {
      active = true
      const p = this.vfxParticles[i]
      p.life += dt
      if (p.life >= p.maxLife) {
        this.vfxGroup.remove(p.sprite)
        p.sprite.material.dispose()
        this.vfxParticles.splice(i, 1)
        continue
      }
      const u = p.life / p.maxLife
      p.vel.y += p.grav * dt
      p.sprite.position.addScaledVector(p.vel, dt)
      p.sprite.position.x += Math.sin(t * 5.0 + i) * 0.00035
      p.sprite.scale.setScalar(p.s0 + (p.s1 - p.s0) * u)
      const fade = u < 0.18 ? u / 0.18 : 1.0 - (u - 0.18) / 0.82
      p.sprite.material.opacity = Math.max(0, p.op0 * fade)
    }

    for (let i = this.vfxRings.length - 1; i >= 0; i--) {
      active = true
      const r = this.vfxRings[i]
      r.life += dt
      if (r.life >= r.maxLife) {
        this.vfxGroup.remove(r.mesh)
        ;(r.mesh.material as THREE.Material).dispose()
        this.vfxRings.splice(i, 1)
        continue
      }
      const u = r.life / r.maxLife
      r.mesh.scale.setScalar(r.r0 + (r.r1 - r.r0) * u)
      ;(r.mesh.material as THREE.MeshBasicMaterial).opacity = r.op0 * (1.0 - u) * (1.0 - u)
    }

    return active
  }

  private loop = (now: number): void => {
    if (this.disposed) return
    this.rafId = requestAnimationFrame(this.loop)

    // Strict zero-GPU guard when browser tab is hidden!
    if (document.hidden) return

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000))
    this.lastFrameMs = now

    const hasMotion = this.stepBallisticsAndDrops(dt)
    const ctrlChanged = this.controls.update()
    const hasAmbient =
      this.vesselWaterMeshes.size > 0 ||
      this.heatSources.length > 0 ||
      this.frostSources.length > 0 ||
      this.vfxParticles.length > 0 ||
      this.vfxRings.length > 0

    // Crisp 30fps live ambient water/fire/frost animation while visible; 60fps during action/orbit!
    const needFast = hasMotion || ctrlChanged || this.renderDirty || this.busy
    const vfxTickDue = hasAmbient && now - this.lastAmbientRenderMs >= (needFast ? 16 : 33)
    let vfxActive = false
    if (vfxTickDue || needFast) {
      vfxActive = this.stepLiveVfx(now, dt)
      if (vfxTickDue) this.lastAmbientRenderMs = now
    }

    if (needFast || (vfxTickDue && vfxActive)) {
      if (this.shadowDirty || hasMotion || this.busy) {
        this.renderer.shadowMap.needsUpdate = true
        this.shadowDirty = false
      }
      if (this.frontGantryBeam) {
        this.frontGantryBeam.visible = this.camera.aspect >= 1.05 && this.camera.position.y < 1.05 && this.camera.position.z < 1.95
      }
      this.renderer.render(this.scene, this.camera)
      this.renderDirty = false
      this.pushBadges(false)
    }

    // 360° Inspector render (throttled & auto-stops after 14s!)
    if (this.inspOpen && this.inspRenderer && this.inspScene && this.inspCam && this.inspCtrl && this.inspRoot) {
      const spinning = now < this.inspSpinUntilMs
      if (spinning && now - this.inspLastRenderMs > 32) {
        this.inspRoot.rotation.y += 0.011
        this.inspDirty = true
      }
      if (this.inspCtrl.update()) this.inspDirty = true
      if (this.inspDirty) {
        this.inspRenderer.render(this.inspScene, this.inspCam)
        this.inspDirty = false
        this.inspLastRenderMs = now
      }
    }
  }

  public dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.rafId)
    this.activeAnimCancel?.()
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointerup', this.onPointerUp)
    window.removeEventListener('resize', this.onResize)
    document.removeEventListener('visibilitychange', this.onVisChange)
    this.clearWorld()
    this.controls.dispose()
    this.envDisp?.()
    for (const cached of this.roomEnvCache.values()) cached.dispose()
    this.roomEnvCache.clear()
    this.renderer.dispose()
    this.attachInspectorCanvas(null)
  }
}
