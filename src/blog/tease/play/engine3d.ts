import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  PLAY_BASE,
  buildHdrEnvTexture,
  fetchJsonGz,
  getAssetMeta,
  loadAssetsManifest,
  loadCyclesAssetGroup,
  loadPandaGlb,
  loadRoomHdrBuffer,
  makeContactShadowTexture,
  makeWaterNormalTexture,
} from './qmesh'
import type {
  ActionFeedback,
  InspectableEntity,
  ProjectedBadge,
  RoomName,
  UniverseItem,
  UniversePlace,
  UniverseSceneManifest,
  Verb,
} from './types'

interface DropParticle {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  floorY: number
  life: number
  maxLife: number
  grav: number
}

interface ShardBody {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  angVel: THREE.Vector3
  floorY: number
  bounces: number
  life: number
}

interface ActiveLash {
  tipNid: string
  extNid: string
  cordNid: string
  ropeMesh: THREE.Mesh
  offsetInTip: THREE.Vector3
  relQuat: THREE.Quaternion
}

interface PandaMeta {
  chunks: Array<{ node: string; body: string; mat: string; rgba: [number, number, number, number] }>
  park: {
    rail_x: number
    rail_y: number
    rail_z: number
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
    bgHex: 0xd9d6cf,
    bgBlur: 0.62,
    bgInt: 0.78,
    envInt: 1.05,
    keyHex: 0xfff8ee,
    keyInt: 1.72,
    fillHex: 0xe8f1ff,
    fillInt: 0.56,
    rimHex: 0xfff2dc,
    rimInt: 0.42,
    exposure: 1.06,
  },
  interior: {
    bgHex: 0xcfc7bc,
    bgBlur: 0.18,
    bgInt: 0.86,
    envInt: 1.15,
    keyHex: 0xffe8c8,
    keyInt: 1.65,
    fillHex: 0xd8e8ff,
    fillInt: 0.52,
    rimHex: 0xffd7a8,
    rimInt: 0.48,
    exposure: 1.04,
  },
  courtyard: {
    bgHex: 0xcfd9e3,
    bgBlur: 0.16,
    bgInt: 0.88,
    envInt: 1.18,
    keyHex: 0xfffaf0,
    keyInt: 1.88,
    fillHex: 0xcde4ff,
    fillInt: 0.62,
    rimHex: 0xfff3de,
    rimInt: 0.4,
    exposure: 1.02,
  },
  forest: {
    bgHex: 0xc6d1c4,
    bgBlur: 0.18,
    bgInt: 0.86,
    envInt: 1.16,
    keyHex: 0xfff6dc,
    keyInt: 1.58,
    fillHex: 0xcce5d0,
    fillInt: 0.58,
    rimHex: 0xfff0c4,
    rimInt: 0.44,
    exposure: 1.06,
  },
  sunrise: {
    bgHex: 0xdccac0,
    bgBlur: 0.18,
    bgInt: 0.88,
    envInt: 1.18,
    keyHex: 0xffd2a0,
    keyInt: 1.78,
    fillHex: 0xc7d6f5,
    fillInt: 0.52,
    rimHex: 0xffbc80,
    rimInt: 0.6,
    exposure: 1.05,
  },
}

const GANTRY_Y = 1.14
const WATER_GRAV = -7.2

function easeInOut(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

function xyToWorld(xy: readonly [number, number], y = 0): THREE.Vector3 {
  return new THREE.Vector3(xy[0], y, -xy[1])
}

export interface WorkbenchCallbacks {
  onBadgesUpdate?: (badges: ProjectedBadge[]) => void
  onSelectObject?: (nid: string) => void
  onInspectObject?: (nid: string) => void
  onStateChange?: () => void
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
  private hemiLight!: THREE.HemisphereLight

  private worldRoot = new THREE.Group()
  private contactShadowGroup = new THREE.Group()
  private pandaGroup = new THREE.Group()
  private vfxGroup = new THREE.Group()
  private ropeGroup = new THREE.Group()
  private gantryBridge!: THREE.Mesh
  private gantryCarriage!: THREE.Mesh
  private frontGantryBeam!: THREE.Mesh

  private pandaBodies = new Map<string, THREE.Group>()
  private pandaPark: PandaMeta['park'] | null = null
  private pandaLoaded = false

  // Entity groups & scene records
  private manifest: UniverseSceneManifest | null = null
  private itemsByNid = new Map<string, UniverseItem>()
  private placesByNid = new Map<string, UniversePlace>()
  private entityGroups = new Map<string, THREE.Group>()
  private entityInitPos = new Map<string, THREE.Vector3>()
  private entityInitYaw = new Map<string, number>()
  private placeBeforeGroups = new Map<string, THREE.Group>()
  private placeAfterGroups = new Map<string, THREE.Group>()
  private contactShadows = new Map<string, THREE.Mesh>()
  private waterTubGroup: THREE.Group | null = null
  private waterTubPos = new THREE.Vector3(-0.88, 0, -0.38)
  private ceilingRings: THREE.Mesh[] = []
  private heatLights: THREE.PointLight[] = []

  // Simulation state
  private solvedPlaces = new Set<string>()
  private freedItems = new Set<string>()
  private craftedItems = new Set<string>()
  private lashes: ActiveLash[] = []
  private declaredNoneOk = false

  // Shared VFX geometry/textures
  private contactShadowTex = makeContactShadowTexture()
  private contactShadowGeo = new THREE.PlaneGeometry(1, 1)
  private waterNormalTex = makeWaterNormalTexture()
  private dropGeo = new THREE.SphereGeometry(0.0085, 8, 6)
  private shardGeo = new THREE.DodecahedronGeometry(0.015, 0)
  private drops: DropParticle[] = []
  private shards: ShardBody[] = []

  // Lighting & HDRI rooms
  private currentRoom: RoomName = 'studio'
  private envDisp: (() => void) | null = null
  private roomLoadGen = 0

  // Frame loop & idle guard
  private callbacks: WorkbenchCallbacks
  private rafId = 0
  private disposed = false
  private renderDirty = true
  private shadowDirty = true
  private lastActivityMs = performance.now()
  private lastBadgePushMs = 0
  private lastFrameMs = performance.now()
  private busy = false
  private activeAnimCancel: (() => void) | null = null
  private sceneLoadGen = 0

  // Pointer interaction
  private ptrDownXY: [number, number] = [0, 0]
  private lastClickMs = 0
  private lastClickNid = ''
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
  private inspLoadGen = 0

  constructor(canvas: HTMLCanvasElement, callbacks: WorkbenchCallbacks = {}) {
    this.canvas = canvas
    this.callbacks = callbacks

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'default' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.0))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.shadowMap.needsUpdate = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = ROOM_LOOKS.studio.exposure
    this.renderer.outputColorSpace = THREE.SRGBColorSpace

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(ROOM_LOOKS.studio.bgHex)

    this.camera = new THREE.PerspectiveCamera(
      38,
      Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight),
      0.03,
      40,
    )
    this.camera.position.set(0.0, 1.08, 1.72)

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.maxPolarAngle = Math.PI * 0.488
    this.controls.minDistance = 0.3
    this.controls.maxDistance = 6.5
    this.controls.target.set(0.0, 0.08, -0.02)
    this.controls.addEventListener('change', () => this.touch(false))

    this.buildStudioStage()
    this.scene.add(this.worldRoot)
    this.scene.add(this.contactShadowGroup)
    this.scene.add(this.pandaGroup)
    this.scene.add(this.vfxGroup)
    this.scene.add(this.ropeGroup)

    this.resize()
    this.bindEvents()
    void this.initSharedAssets()
    this.loop(performance.now())
  }

  private touch(shadows = false): void {
    this.renderDirty = true
    if (shadows) this.shadowDirty = true
    this.lastActivityMs = performance.now()
  }

  private buildStudioStage(): void {
    const lk = ROOM_LOOKS.studio
    this.hemiLight = new THREE.HemisphereLight(0xfffaf2, 0xc7c0b5, 0.42)
    this.scene.add(this.hemiLight)

    this.keyLight = new THREE.DirectionalLight(lk.keyHex, lk.keyInt)
    this.keyLight.position.set(1.55, 3.1, 1.6)
    this.keyLight.castShadow = true
    this.keyLight.shadow.mapSize.set(2048, 2048)
    this.keyLight.shadow.camera.near = 0.5
    this.keyLight.shadow.camera.far = 8.0
    this.keyLight.shadow.camera.left = -1.6
    this.keyLight.shadow.camera.right = 1.6
    this.keyLight.shadow.camera.top = 1.45
    this.keyLight.shadow.camera.bottom = -1.45
    this.keyLight.shadow.bias = -0.00022
    this.keyLight.shadow.normalBias = 0.007
    this.keyLight.shadow.radius = 2.4
    this.scene.add(this.keyLight)

    this.fillLight = new THREE.DirectionalLight(lk.fillHex, lk.fillInt)
    this.fillLight.position.set(-1.75, 1.9, -1.1)
    this.scene.add(this.fillLight)

    this.rimLight = new THREE.DirectionalLight(lk.rimHex, lk.rimInt)
    this.rimLight.position.set(0.3, 1.5, -2.1)
    this.scene.add(this.rimLight)

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(14, 48),
      new THREE.MeshStandardMaterial({ color: 0xd2cfc8, roughness: 0.92, metalness: 0.0 }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.76
    floor.receiveShadow = true
    this.scene.add(floor)

    // Real white-oak workbench tabletop
    const tl = new THREE.TextureLoader()
    const tableCol = tl.load(`${PLAY_BASE}/room/table_top.webp`, () => this.touch(false))
    tableCol.colorSpace = THREE.SRGBColorSpace
    tableCol.wrapS = tableCol.wrapT = THREE.RepeatWrapping
    tableCol.repeat.set(1.4, 0.98)
    tableCol.anisotropy = 8

    const tableRough = tl.load(`${PLAY_BASE}/room/table_top_rough.webp`, () => this.touch(false))
    tableRough.colorSpace = THREE.NoColorSpace
    tableRough.wrapS = tableRough.wrapT = THREE.RepeatWrapping
    tableRough.repeat.set(1.4, 0.98)
    tableRough.anisotropy = 8

    const tableMat = new THREE.MeshPhysicalMaterial({
      map: tableCol,
      roughnessMap: tableRough,
      roughness: 0.88,
      metalness: 0.0,
      clearcoat: 0.14,
      clearcoatRoughness: 0.34,
      envMapIntensity: 0.88,
    })
    const slab = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.056, 1.92), tableMat)
    slab.position.set(0, -0.028, 0)
    slab.receiveShadow = true
    slab.castShadow = true
    this.scene.add(slab)

    const legMat = new THREE.MeshStandardMaterial({ color: 0x30333b, roughness: 0.46, metalness: 0.72 })
    const apron = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.055, 1.78), legMat)
    apron.position.set(0, -0.082, 0)
    this.scene.add(apron)
    for (const sx of [-1.25, 1.25]) {
      for (const sz of [-0.84, 0.84]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 0.06), legMat)
        leg.position.set(sx, -0.41, sz)
        leg.castShadow = true
        this.scene.add(leg)
      }
    }

    // Brushed aluminum overhead twin-rail gantry
    const railMat = new THREE.MeshStandardMaterial({ color: 0xbfc6cf, roughness: 0.25, metalness: 0.88 })
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.4, metalness: 0.78 })
    for (const sz of [-0.9, 0.9]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.04, 0.04), railMat)
      beam.position.set(0, GANTRY_Y, sz)
      this.scene.add(beam)
      if (sz > 0) this.frontGantryBeam = beam
      for (const sx of [-1.29, 1.29]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, GANTRY_Y + 0.02, 16), darkMetal)
        post.position.set(sx, GANTRY_Y * 0.5, sz)
        this.scene.add(post)
      }
    }
    this.gantryBridge = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.042, 1.84), railMat)
    this.gantryBridge.position.set(-0.92, GANTRY_Y - 0.015, 0)
    this.scene.add(this.gantryBridge)
    this.gantryCarriage = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.055, 0.16), darkMetal)
    this.gantryCarriage.position.set(-0.92, GANTRY_Y - 0.03, 0.02)
    this.scene.add(this.gantryCarriage)
  }

  private async initSharedAssets(): Promise<void> {
    try {
      await loadAssetsManifest()
      await this.setRoom('studio')
      void this.loadPanda()
    } catch (e) {
      console.warn('TEASE studio init error:', e)
    }
  }

  public async setRoom(room: RoomName): Promise<void> {
    const gen = ++this.roomLoadGen
    this.currentRoom = room
    const look = ROOM_LOOKS[room] ?? ROOM_LOOKS.studio
    this.keyLight.color.setHex(look.keyHex)
    this.keyLight.intensity = look.keyInt
    this.fillLight.color.setHex(look.fillHex)
    this.fillLight.intensity = look.fillInt
    this.rimLight.color.setHex(look.rimHex)
    this.rimLight.intensity = look.rimInt
    this.renderer.toneMappingExposure = look.exposure

    try {
      const buf = await loadRoomHdrBuffer(room)
      if (this.disposed || gen !== this.roomLoadGen) return
      const built = buildHdrEnvTexture(this.renderer, buf)
      this.envDisp?.()
      this.envDisp = built.dispose
      this.scene.environment = built.env
      const scAny = this.scene as THREE.Scene & {
        environmentIntensity?: number
        backgroundBlurriness?: number
        backgroundIntensity?: number
      }
      scAny.environmentIntensity = look.envInt
      this.scene.background = room === 'studio' ? new THREE.Color(look.bgHex) : built.bg
      scAny.backgroundBlurriness = look.bgBlur
      scAny.backgroundIntensity = look.bgInt
      this.touch(false)
    } catch (e) {
      console.warn('HDRI room load error:', room, e)
    }
  }

  public getRoom(): RoomName {
    return this.currentRoom
  }

  private async loadPanda(): Promise<void> {
    if (this.pandaLoaded) return
    try {
      const [metaResp, root] = await Promise.all([
        fetch(`${PLAY_BASE}/panda_meta.json`).then(r => r.json() as Promise<PandaMeta>),
        loadPandaGlb(),
      ])
      if (this.disposed) return
      this.pandaPark = metaResp.park
      const chunkByNode = new Map(metaResp.chunks.map(c => [c.node, c]))
      const matCache = new Map<string, THREE.MeshPhysicalMaterial>()

      const meshes: THREE.Mesh[] = []
      root.traverse(obj => {
        if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh)
      })

      for (const mesh of meshes) {
        let cur: THREE.Object3D | null = mesh
        let meta: PandaMeta['chunks'][number] | undefined
        while (cur && !meta) {
          meta = chunkByNode.get(cur.name)
          cur = cur.parent
        }
        if (!meta) continue
        if (!matCache.has(meta.mat)) {
          const [r, g, b] = meta.rgba
          const isWhite = meta.mat === 'white' || meta.mat === 'off_white'
          const isBlue = meta.mat === 'light_blue'
          const isGreen = meta.mat === 'green'
          matCache.set(
            meta.mat,
            new THREE.MeshPhysicalMaterial({
              color: new THREE.Color(r, g, b),
              roughness: isWhite ? 0.22 : isBlue || isGreen ? 0.18 : 0.42,
              metalness: isWhite ? 0.06 : isBlue || isGreen ? 0.1 : 0.5,
              clearcoat: isWhite ? 0.72 : 0.18,
              clearcoatRoughness: 0.16,
              emissive: isBlue ? new THREE.Color(0x0b7ec2) : isGreen ? new THREE.Color(0x18b04c) : new THREE.Color(0),
              emissiveIntensity: isBlue || isGreen ? 0.8 : 0,
              envMapIntensity: 1.15,
            }),
          )
        }
        mesh.material = matCache.get(meta.mat)!
        mesh.castShadow = true
        mesh.receiveShadow = true

        let grp = this.pandaBodies.get(meta.body)
        if (!grp) {
          grp = new THREE.Group()
          this.pandaBodies.set(meta.body, grp)
          this.pandaGroup.add(grp)
        }
        const cloned = mesh.clone(false)
        cloned.castShadow = true
        cloned.receiveShadow = true
        grp.add(cloned)
      }

      this.pandaLoaded = true
      this.parkPanda()
      this.touch(true)
    } catch (e) {
      console.warn('Panda load err:', e)
    }
  }

  private parkPanda(): void {
    if (!this.pandaLoaded || !this.pandaPark) return
    const p = this.pandaPark
    this.gantryBridge.position.x = p.rail_x
    this.gantryCarriage.position.set(p.rail_x, GANTRY_Y - 0.03, -p.rail_y)
    for (const [lname, arr] of Object.entries(p.links)) {
      const grp = this.pandaBodies.get(lname)
      if (!grp) continue
      grp.position.set(arr[0], arr[2], -arr[1])
      grp.quaternion.set(arr[4], arr[6], -arr[5], arr[3])
    }
  }

  private moveGantryOverhead(worldX: number, worldZ: number, targetY: number): void {
    const cx = Math.max(-1.08, Math.min(1.08, worldX))
    const cz = Math.max(-0.7, Math.min(0.7, worldZ - 0.15))
    this.gantryBridge.position.x = cx
    this.gantryCarriage.position.x = cx
    this.gantryCarriage.position.z = cz

    if (!this.pandaLoaded) return
    const ceilingY = this.manifest?.hand_max_z ?? 0.62
    const wristY = Math.min(ceilingY, Math.max(0.11, targetY + 0.09))
    const wrist = new THREE.Vector3(worldX, wristY, worldZ)
    const shoulder = new THREE.Vector3(cx, GANTRY_Y - 0.08, cz)
    const elbow = shoulder.clone().lerp(wrist, 0.48)
    elbow.z -= 0.14
    elbow.y += 0.06

    const anchors: Record<string, THREE.Vector3> = {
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
    for (const [lname, pos] of Object.entries(anchors)) {
      const grp = this.pandaBodies.get(lname)
      if (!grp) continue
      grp.position.lerp(pos, 0.55)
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
      while (cur && !cur.userData.nid) cur = cur.parent
      if (cur?.userData.nid) {
        const nid = String(cur.userData.nid)
        const now = performance.now()
        if (nid === this.lastClickNid && now - this.lastClickMs < 360) {
          if (nid !== 'water') this.callbacks.onInspectObject?.(nid)
          this.lastClickMs = 0
        } else {
          this.callbacks.onSelectObject?.(nid)
          this.lastClickNid = nid
          this.lastClickMs = now
        }
        return
      }
    }
  }

  public setCameraPreset(preset: 'default' | 'top' | 'front'): void {
    const aspect = Math.max(0.35, this.camera.aspect)
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov)
    const hHalfTan = Math.tan(vFovRad / 2) * aspect
    const isPortrait = aspect < 1.05
    const fitDist = isPortrait ? Math.min(5.8, Math.max(3.15, (1.36 / hHalfTan) * 1.12)) : 2.02
    if (this.frontGantryBeam) this.frontGantryBeam.visible = !isPortrait && preset !== 'top'

    if (preset === 'top') {
      const y = isPortrait ? Math.max(2.65, fitDist * 0.96) : 2.12
      this.camera.position.set(0.0, y, isPortrait ? 0.52 : 0.36)
      this.controls.target.set(0.0, 0.05, -0.02)
    } else if (preset === 'front') {
      const z = isPortrait ? Math.max(2.35, fitDist * 0.95) : 1.62
      this.camera.position.set(0.0, isPortrait ? 1.16 : 0.62, z)
      this.controls.target.set(0.0, 0.12, -0.02)
    } else if (isPortrait) {
      const elev = THREE.MathUtils.degToRad(46)
      this.controls.target.set(0.0, 0.05, 0.0)
      this.camera.position.set(
        0.0,
        this.controls.target.y + Math.sin(elev) * fitDist,
        this.controls.target.z + Math.cos(elev) * fitDist,
      )
    } else {
      // Generous Cycles studio 3/4 framing keeping ALL back-row badges cleanly below .tp-mission
      // and framing tall 42 cm reach perches with generous headroom!
      const nObjects = (this.manifest?.items.length ?? 4) + (this.manifest?.places.length ?? 2)
      const hasHighPerch = (this.manifest?.hand_max_z ?? 0.62) <= 0.48
      if (hasHighPerch) {
        this.camera.position.set(0.0, 1.08, 2.04)
        this.controls.target.set(0.0, 0.28, -0.08)
      } else if (nObjects > 10) {
        this.camera.position.set(0.0, 1.24, 2.06)
        this.controls.target.set(0.0, 0.16, -0.14)
      } else {
        this.camera.position.set(0.0, 1.12, 1.84)
        this.controls.target.set(0.0, 0.14, -0.1)
      }
    }
    this.controls.update()
    this.touch(false)
  }

  private clearWorld(): void {
    this.activeAnimCancel?.()
    this.activeAnimCancel = null
    this.busy = false
    for (const d of this.drops) this.vfxGroup.remove(d.mesh)
    this.drops = []
    for (const s of this.shards) this.vfxGroup.remove(s.mesh)
    this.shards = []
    while (this.ropeGroup.children.length) this.ropeGroup.remove(this.ropeGroup.children[0])
    while (this.worldRoot.children.length) this.worldRoot.remove(this.worldRoot.children[0])
    while (this.contactShadowGroup.children.length) this.contactShadowGroup.remove(this.contactShadowGroup.children[0])
    for (const l of this.heatLights) this.scene.remove(l)
    this.heatLights = []
    for (const r of this.ceilingRings) this.scene.remove(r)
    this.ceilingRings = []

    this.itemsByNid.clear()
    this.placesByNid.clear()
    this.entityGroups.clear()
    this.entityInitPos.clear()
    this.entityInitYaw.clear()
    this.placeBeforeGroups.clear()
    this.placeAfterGroups.clear()
    this.contactShadows.clear()
    this.waterTubGroup = null

    this.solvedPlaces.clear()
    this.freedItems.clear()
    this.craftedItems.clear()
    this.lashes = []
    this.declaredNoneOk = false
  }

  private buildWaterBasin(posXY: [number, number]): THREE.Group {
    const grp = new THREE.Group()
    grp.userData.nid = 'water'
    const W = 0.34
    const D = 0.25
    const H = 0.125
    const T = 0.01

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4fbff,
      roughness: 0.04,
      metalness: 0.0,
      transmission: 0.9,
      ior: 1.5,
      thickness: 0.025,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.9,
      transparent: true,
      opacity: 1.0,
    })

    const addWall = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), glassMat)
      m.position.set(x, y, z)
      m.receiveShadow = true
      m.userData.nid = 'water'
      grp.add(m)
    }
    // Base + 4 crystal acrylic walls
    addWall(W, T, D, 0, T * 0.5, 0)
    addWall(W, H, T, 0, H * 0.5, D * 0.5 - T * 0.5)
    addWall(W, H, T, 0, H * 0.5, -D * 0.5 + T * 0.5)
    addWall(T, H, D - 2 * T, W * 0.5 - T * 0.5, H * 0.5, 0)
    addWall(T, H, D - 2 * T, -W * 0.5 + T * 0.5, H * 0.5, 0)

    // Glistening translucent 3D water volume inside
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0xc2ecff,
      roughness: 0.025,
      metalness: 0.0,
      transmission: 0.9,
      ior: 1.333,
      thickness: 0.16,
      normalMap: this.waterNormalTex,
      normalScale: new THREE.Vector2(0.16, 0.16),
      attenuationColor: new THREE.Color(0x1680b8),
      attenuationDistance: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      transparent: true,
      opacity: 0.92,
      envMapIntensity: 2.2,
    })
    const wVol = new THREE.Mesh(new THREE.BoxGeometry(W - 2.3 * T, H * 0.72, D - 2.3 * T), waterMat)
    wVol.position.set(0, T + H * 0.36, 0)
    wVol.userData.nid = 'water'
    wVol.userData.isWaterMesh = true
    grp.add(wVol)

    const p = xyToWorld(posXY, 0)
    grp.position.copy(p)
    this.waterTubPos.copy(p)
    return grp
  }

  private addContactShadow(nid: string, sx: number, sz: number, pos: THREE.Vector3, visible: boolean): void {
    const sh = new THREE.Mesh(
      this.contactShadowGeo,
      new THREE.MeshBasicMaterial({ map: this.contactShadowTex, transparent: true, opacity: 0.72, depthWrite: false }),
    )
    sh.rotation.x = -Math.PI / 2
    sh.scale.set(Math.max(0.12, sx * 1.48), Math.max(0.12, sz * 1.48), 1)
    sh.position.set(pos.x, 0.0014, pos.z)
    sh.visible = visible
    this.contactShadowGroup.add(sh)
    this.contactShadows.set(nid, sh)
  }

  public async loadScene(slug: string): Promise<UniverseSceneManifest> {
    const gen = ++this.sceneLoadGen
    await loadAssetsManifest()
    const man = await fetchJsonGz<UniverseSceneManifest>(`${PLAY_BASE}/scenes/${slug}.json.gz`)
    if (this.disposed || gen !== this.sceneLoadGen) return man

    this.clearWorld()
    this.manifest = man

    for (const it of man.items) this.itemsByNid.set(it.nid, it)
    for (const pl of man.places) this.placesByNid.set(pl.nid, pl)

    // Pre-fetch ALL real Blender Cycles GLBs for visible items + places (.before) in parallel!
    const drawKeys = new Set<string>()
    for (const it of man.items) drawKeys.add(it.draw_key)
    for (const pl of man.places) {
      drawKeys.add(pl.draw_before)
      if (pl.draw_after) drawKeys.add(pl.draw_after)
    }
    const onTex = () => this.touch(false)
    await Promise.all([...drawKeys].map(dk => loadCyclesAssetGroup(dk, onTex).catch(() => null)))
    if (this.disposed || gen !== this.sceneLoadGen) return man

    // 1. Place all sculpted real Cycles places (.before visible, .after pre-mounted hidden!)
    for (const pl of man.places) {
      const container = new THREE.Group()
      container.userData.nid = pl.nid
      const pos = xyToWorld(pl.pos_xy, 0)
      const yaw = THREE.MathUtils.degToRad(pl.yaw_deg || 0)
      container.position.copy(pos)
      container.rotation.y = yaw

      const gBefore = await loadCyclesAssetGroup(pl.draw_before, onTex)
      gBefore.traverse(o => { o.userData.nid = pl.nid })
      container.add(gBefore)
      this.placeBeforeGroups.set(pl.nid, gBefore)

      if (pl.draw_after && pl.draw_after !== pl.draw_before) {
        const gAfter = await loadCyclesAssetGroup(pl.draw_after, onTex).catch(() => null)
        if (gAfter) {
          gAfter.visible = false
          gAfter.traverse(o => { o.userData.nid = pl.nid })
          container.add(gAfter)
          this.placeAfterGroups.set(pl.nid, gAfter)
        }
      }

      this.worldRoot.add(container)
      this.entityGroups.set(pl.nid, container)
      this.entityInitPos.set(pl.nid, pos.clone())
      this.entityInitYaw.set(pl.nid, yaw)

      const meta = getAssetMeta(pl.draw_before)
      const sx = meta?.s?.[0] ?? 0.28
      const sz = meta?.s?.[1] ?? 0.28
      this.addContactShadow(pl.nid, sx, sz, pos, true)

      // Cyan 42 cm gripper ceiling indicator around height-limited perches!
      const hCap = pl.hand_max_z ?? (pl.kind === 'reach_cavity' && man.hand_max_z <= 0.45 ? man.hand_max_z : null)
      if (hCap !== null && hCap <= 0.48) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.16, 0.18, 48),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.68, side: THREE.DoubleSide }),
        )
        ring.rotation.x = -Math.PI / 2
        ring.position.set(pos.x, hCap, pos.z)
        this.scene.add(ring)
        this.ceilingRings.push(ring)
      }
    }

    // 2. Place all real Cycles items (visible on table, or hidden if inside a sealed place / uncrafted!)
    for (const it of man.items) {
      const container = new THREE.Group()
      container.userData.nid = it.nid
      const gItem = await loadCyclesAssetGroup(it.draw_key, onTex)
      gItem.traverse(o => { o.userData.nid = it.nid })
      container.add(gItem)

      const visibleNow = !it.loc && !it.crafted_from
      const pos = xyToWorld(it.pos_xy, 0)
      const yaw = THREE.MathUtils.degToRad(it.yaw_deg || 0)
      container.position.copy(pos)
      container.rotation.y = yaw
      container.visible = visibleNow

      this.worldRoot.add(container)
      this.entityGroups.set(it.nid, container)
      this.entityInitPos.set(it.nid, pos.clone())
      this.entityInitYaw.set(it.nid, yaw)

      const meta = getAssetMeta(it.draw_key)
      const sx = meta?.s?.[0] ?? it.size_m[0] ?? 0.16
      const sz = meta?.s?.[1] ?? it.size_m[1] ?? 0.16
      this.addContactShadow(it.nid, sx, sz, pos, visibleNow)

      // Warm point light for active heat sources (lit lamps, red-hot pans, heated irons)
      if (visibleNow && (it.specs.heat_C ?? 0) >= 120) {
        const plLight = new THREE.PointLight(0xff8e36, 0.65, 0.62)
        plLight.position.set(pos.x, pos.y + 0.11, pos.z)
        this.scene.add(plLight)
        this.heatLights.push(plLight)
      }
    }

    // 3. Optional crystal-clear 3D Water Basin [W]
    if (man.water) {
      const tub = this.buildWaterBasin(man.water.pos_xy)
      this.waterTubGroup = tub
      this.worldRoot.add(tub)
      this.entityGroups.set('water', tub)
      this.addContactShadow('water', 0.36, 0.27, tub.position, true)
    }

    this.parkPanda()
    this.setCameraPreset('default')
    this.touch(true)
    this.pushBadges(true)
    this.callbacks.onStateChange?.()
    this.callbacks.onReady?.()
    return man
  }

  public resetCurrentScene(): void {
    if (!this.manifest) return
    this.activeAnimCancel?.()
    this.activeAnimCancel = null
    this.busy = false
    for (const d of this.drops) this.vfxGroup.remove(d.mesh)
    this.drops = []
    for (const s of this.shards) this.vfxGroup.remove(s.mesh)
    this.shards = []
    while (this.ropeGroup.children.length) this.ropeGroup.remove(this.ropeGroup.children[0])

    this.solvedPlaces.clear()
    this.freedItems.clear()
    this.craftedItems.clear()
    this.lashes = []
    this.declaredNoneOk = false

    for (const pl of this.manifest.places) {
      const gB = this.placeBeforeGroups.get(pl.nid)
      const gA = this.placeAfterGroups.get(pl.nid)
      if (gB) gB.visible = true
      if (gA) gA.visible = false
    }

    for (const it of this.manifest.items) {
      const grp = this.entityGroups.get(it.nid)
      if (!grp) continue
      const p0 = this.entityInitPos.get(it.nid)
      const y0 = this.entityInitYaw.get(it.nid) ?? 0
      if (p0) grp.position.copy(p0)
      grp.rotation.set(0, y0, 0)
      const vis = !it.loc && !it.crafted_from
      grp.visible = vis
      const sh = this.contactShadows.get(it.nid)
      if (sh && p0) {
        sh.position.set(p0.x, 0.0014, p0.z)
        sh.visible = vis
      }
    }

    this.parkPanda()
    this.touch(true)
    this.pushBadges(true)
    this.callbacks.onStateChange?.()
  }

  public isItemAvailable(it: UniverseItem): boolean {
    if (it.loc && !this.freedItems.has(it.nid) && !this.solvedPlaces.has(it.loc)) return false
    if (it.crafted_from && !this.craftedItems.has(it.nid)) return false
    return true
  }

  public getEntityByNid(nid: string): InspectableEntity | null {
    if (!this.manifest) return null
    if (nid === 'water' && this.manifest.water) {
      return {
        nid: 'water',
        letter: this.manifest.water.letter,
        kind: 'water',
        en: 'Water Basin',
        zh: '透明储水槽',
        drawKey: '',
        hosts: [],
        unlocked: true,
      }
    }
    const it = this.itemsByNid.get(nid)
    if (it) {
      return {
        nid: it.nid,
        letter: it.letter,
        kind: 'item',
        en: it.en,
        zh: it.zh,
        drawKey: it.draw_key,
        item: it,
        hosts: [],
        unlocked: this.isItemAvailable(it),
      }
    }
    const pl = this.placesByNid.get(nid)
    if (pl) {
      const unlocked = this.solvedPlaces.has(pl.nid)
      const hosts = this.manifest.items.filter(x => x.loc === pl.nid || x.crafted_from === pl.nid)
      return {
        nid: pl.nid,
        letter: pl.letter,
        kind: 'place',
        en: pl.en,
        zh: pl.zh,
        drawKey: unlocked && pl.draw_after ? pl.draw_after : pl.draw_before,
        place: pl,
        hosts,
        unlocked,
      }
    }
    return null
  }

  public getAllEntities(): InspectableEntity[] {
    if (!this.manifest) return []
    const out: InspectableEntity[] = []
    for (const pl of this.manifest.places) {
      const e = this.getEntityByNid(pl.nid)
      if (e) out.push(e)
    }
    if (this.manifest.water) {
      const e = this.getEntityByNid('water')
      if (e) out.push(e)
    }
    for (const it of this.manifest.items) {
      const e = this.getEntityByNid(it.nid)
      if (e) out.push(e)
    }
    return out
  }

  public getNidByLetter(letter: string): string | null {
    if (!this.manifest) return null
    if (this.manifest.water?.letter === letter) return 'water'
    const it = this.manifest.items.find(x => x.letter === letter)
    if (it) return it.nid
    const pl = this.manifest.places.find(x => x.letter === letter)
    if (pl) return pl.nid
    return null
  }

  public resolveAutoVerb(slotA: string | null, slotB: string | null, slotC: string | null): Verb {
    if (!this.manifest || !slotA || !slotB) return 'pound'
    // 3 slots: either tie(cord, tip, ext) OR contain(vessel, water, place)
    if (slotC) {
      if (slotA === 'water' || slotB === 'water' || slotC === 'water') return 'contain'
      return 'tie'
    }
    if (slotA === 'water' || slotB === 'water') return 'contain'

    const itA = this.itemsByNid.get(slotA)
    const plB = this.placesByNid.get(slotB)
    const itB = this.itemsByNid.get(slotB)
    const plA = this.placesByNid.get(slotA)

    const item = itA ?? itB
    const place = plB ?? plA
    if (item && place) {
      const allowed = this.manifest.compat[item.nid]?.[place.nid]
      if (allowed && allowed.length > 0) return allowed[0] as Verb
      // Also check lashed tool compatibility
      const lashMatch = this.findMatchingLash(item.nid, place.nid)
      if (lashMatch) return lashMatch.atom as Verb

      // Infer from place physical kind or fluid_mode
      if (place.fluid_mode) return 'contain'
      if (place.kind === 'fluid_cavity') return 'contain'
      if (place.kind === 'tie_target') return 'tie'
      if (place.kind === 'reach_cavity') return place.poke_reach_m && !place.hook_reach_m ? 'poke' : 'hook'
      if (place.kind === 'hinged_lid') return place.cut_res && !place.pry_Nm ? 'cut' : 'pry'
      if (place.melt_C || place.ignite_C) return 'heat'
      if (place.cut_res && !place.break_J) return 'cut'
      if (place.pry_Nm && !place.break_J) return 'pry'
      return 'pound'
    }
    if (itA && itB) return 'tie'
    return 'pound'
  }

  private findMatchingLash(toolNid: string, placeNid: string): { atom: string; lash: ActiveLash } | null {
    if (!this.manifest) return null
    for (const lash of this.lashes) {
      if (lash.tipNid !== toolNid && lash.extNid !== toolNid) continue
      const hit = this.manifest.lash_compat.find(
        lc =>
          lc.place === placeNid &&
          ((lc.tip === lash.tipNid && lc.ext === lash.extNid) ||
            (lc.tip === lash.extNid && lc.ext === lash.tipNid)),
      )
      if (hit) return { atom: hit.atom, lash }
    }
    return null
  }

  private checkGoalDone(): boolean {
    if (!this.manifest) return false
    if (this.manifest.is_negative) return this.declaredNoneOk
    if (this.manifest.scene_id === 'sandbox/all_8_atoms') {
      return this.manifest.places.every(p => this.solvedPlaces.has(p.nid))
    }
    if (this.manifest.goal_type === 'fetch' && this.manifest.goal_item) {
      const gi = this.itemsByNid.get(this.manifest.goal_item)
      return gi ? this.isItemAvailable(gi) : false
    }
    if (this.manifest.goal_place) {
      return this.solvedPlaces.has(this.manifest.goal_place)
    }
    return false
  }

  private spawnDrops(origin: THREE.Vector3, count: number, colorHex: number, spread = 0.032, grav = WATER_GRAV): void {
    const mat = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      roughness: 0.08,
      metalness: 0.0,
      transmission: 0.72,
      ior: 1.333,
      transparent: true,
      opacity: 0.9,
    })
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.dropGeo, mat)
      mesh.position.copy(origin).add(
        new THREE.Vector3((Math.random() - 0.5) * spread, (Math.random() - 0.5) * 0.02, (Math.random() - 0.5) * spread),
      )
      mesh.scale.setScalar(0.65 + Math.random() * 0.65)
      this.vfxGroup.add(mesh)
      this.drops.push({
        mesh,
        vel: new THREE.Vector3((Math.random() - 0.5) * 0.28, (Math.random() - 0.3) * 0.22, (Math.random() - 0.5) * 0.28),
        floorY: 0.009,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.45,
        grav,
      })
    }
    this.touch(false)
  }

  private spawnShards(origin: THREE.Vector3, colorHex = 0xd8d2c6, count = 14): void {
    const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.48, metalness: 0.08 })
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.shardGeo, mat)
      mesh.position.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 0.09, 0.06 + Math.random() * 0.08, (Math.random() - 0.5) * 0.09))
      mesh.scale.set(0.6 + Math.random() * 1.1, 0.4 + Math.random() * 0.8, 0.6 + Math.random() * 1.0)
      mesh.castShadow = true
      this.vfxGroup.add(mesh)
      const ang = Math.random() * Math.PI * 2
      const spd = 0.55 + Math.random() * 0.95
      this.shards.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 0.7 + Math.random() * 0.9, Math.sin(ang) * spd),
        angVel: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14),
        floorY: 0.014,
        bounces: 0,
        life: 0,
      })
    }
    this.touch(true)
  }

  private runAnim(durationMs: number, stepFn: (u: number) => void): Promise<void> {
    return new Promise(resolve => {
      const t0 = performance.now()
      let cancelled = false
      this.activeAnimCancel = () => {
        cancelled = true
        resolve()
      }
      const tick = (now: number) => {
        if (cancelled || this.disposed) return
        const u = Math.min(1, (now - t0) / Math.max(1, durationMs))
        stepFn(u)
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

  private syncItemShadow(nid: string): void {
    const grp = this.entityGroups.get(nid)
    const sh = this.contactShadows.get(nid)
    if (!grp || !sh) return
    sh.visible = grp.visible
    sh.position.set(grp.position.x, 0.0014, grp.position.z)
    const liftFade = Math.max(0.18, 1 - grp.position.y * 1.5)
    ;(sh.material as THREE.MeshBasicMaterial).opacity = 0.72 * liftFade
  }

  private syncLashedCompanion(toolNid: string): void {
    const grp = this.entityGroups.get(toolNid)
    if (!grp) return
    for (const l of this.lashes) {
      if (l.tipNid === toolNid) {
        const ext = this.entityGroups.get(l.extNid)
        if (ext) {
          const worldOff = l.offsetInTip.clone().applyQuaternion(grp.quaternion)
          ext.position.copy(grp.position).add(worldOff)
          ext.quaternion.copy(grp.quaternion).multiply(l.relQuat)
          this.syncItemShadow(l.extNid)
        }
        l.ropeMesh.position.copy(grp.position).add(l.offsetInTip.clone().multiplyScalar(0.5).applyQuaternion(grp.quaternion))
        l.ropeMesh.quaternion.copy(grp.quaternion)
      } else if (l.extNid === toolNid) {
        const tip = this.entityGroups.get(l.tipNid)
        if (tip) {
          const invOff = l.offsetInTip.clone().negate().applyQuaternion(grp.quaternion)
          tip.position.copy(grp.position).add(invOff)
          tip.quaternion.copy(grp.quaternion)
          this.syncItemShadow(l.tipNid)
        }
        l.ropeMesh.position.copy(grp.position).add(l.offsetInTip.clone().multiplyScalar(-0.5).applyQuaternion(grp.quaternion))
        l.ropeMesh.quaternion.copy(grp.quaternion)
      }
    }
  }

  private async revealPlaceContents(place: UniversePlace, usedAtom: string): Promise<string[]> {
    if (!this.manifest) return []
    const unlockedNames: string[] = []
    this.solvedPlaces.add(place.nid)

    // Swap real Blender Cycles .before.glb -> .after.glb!
    const gB = this.placeBeforeGroups.get(place.nid)
    const gA = this.placeAfterGroups.get(place.nid)
    if (gB && gA) {
      gB.visible = false
      gA.visible = true
    }

    const placePos = this.entityInitPos.get(place.nid) ?? xyToWorld(place.pos_xy, 0)
    const toReveal = this.manifest.items.filter(
      it =>
        (it.loc === place.nid && !this.freedItems.has(it.nid)) ||
        (it.crafted_from === place.nid && !this.craftedItems.has(it.nid) && (!it.crafted_by_atom || it.crafted_by_atom === usedAtom)),
    )

    let idx = 0
    for (const it of toReveal) {
      if (it.loc === place.nid) this.freedItems.add(it.nid)
      if (it.crafted_from === place.nid) this.craftedItems.add(it.nid)
      unlockedNames.push(`${it.letter} (${it.en})`)

      const grp = this.entityGroups.get(it.nid)
      if (!grp) continue

      const dest = it.in_place_transform
        ? placePos.clone().add(new THREE.Vector3(0.0, 0.0, 0.16))
        : new THREE.Vector3(
            Math.max(-1.05, Math.min(1.05, placePos.x + (idx % 2 === 0 ? -0.18 : 0.18))),
            0,
            Math.max(-0.7, Math.min(0.68, placePos.z + 0.22 + idx * 0.05)),
          )
      const start = placePos.clone().add(new THREE.Vector3(0, 0.09, 0))
      grp.position.copy(start)
      grp.visible = true
      this.entityInitPos.set(it.nid, dest.clone())

      if ((it.specs.heat_C ?? 0) >= 120) {
        const plLight = new THREE.PointLight(0xff8e36, 0.65, 0.62)
        plLight.position.set(dest.x, dest.y + 0.11, dest.z)
        this.scene.add(plLight)
        this.heatLights.push(plLight)
      }

      await this.runAnim(320, u => {
        const e = easeInOut(u)
        grp.position.lerpVectors(start, dest, e)
        grp.position.y += Math.sin(u * Math.PI) * 0.14
        this.syncItemShadow(it.nid)
      })
      idx++
    }
    this.touch(true)
    this.pushBadges(true)
    this.callbacks.onStateChange?.()
    return unlockedNames
  }

  public async executeNone(): Promise<ActionFeedback> {
    if (!this.manifest) {
      return { ok: false, action: 'none', text_en: 'No scene loaded.', text_zh: '场景尚未加载。', goalDone: false }
    }
    if (this.manifest.is_negative) {
      this.declaredNoneOk = true
      this.callbacks.onStateChange?.()
      return {
        ok: true,
        action: 'none',
        text_en: 'Correct abstention! Every candidate object violates a physical requirement — no valid solution exists on this table.',
        text_zh: '正确判定无解！桌面上所有候选物体都违反关键物理约束，确实不存在有效物理解法。',
        goalDone: true,
        metricLabel: 'None() ✓',
      }
    }
    return {
      ok: false,
      action: 'none',
      text_en: 'A physically valid solution DOES exist on this table — inspect the non-typical objects closely!',
      text_zh: '当前桌面其实存在有效物理解法——请仔细 360° 检视非典型物体的真实材质与结构！',
      goalDone: false,
      metricLabel: 'Solvable',
    }
  }

  public async executeAction(
    requestedVerb: Verb,
    slotA: string,
    slotB: string,
    slotC: string | null = null,
  ): Promise<ActionFeedback> {
    if (!this.manifest || this.busy) {
      return { ok: false, action: requestedVerb, text_en: 'Busy.', text_zh: '执行中。', goalDone: false }
    }
    this.busy = true
    try {
      const verb: Verb = requestedVerb === 'auto' ? this.resolveAutoVerb(slotA, slotB, slotC) : requestedVerb

      // Handle 3-slot coaxial rope lashing: tie(cord, tip, ext)
      if (slotC && slotA !== 'water' && slotB !== 'water' && slotC !== 'water') {
        return await this.runCoaxialLash(slotA, slotB, slotC)
      }

      // Normalize (toolItem, targetPlace) even if user passed Water Basin [W] or swapped order
      const rawSlots = [slotA, slotB, slotC].filter(Boolean) as string[]
      const nonWater = rawSlots.filter(id => id !== 'water')
      let tool: UniverseItem | undefined
      let place: UniversePlace | undefined
      for (const nid of nonWater) {
        if (!tool && this.itemsByNid.has(nid)) tool = this.itemsByNid.get(nid)
        else if (!place && this.placesByNid.has(nid)) place = this.placesByNid.get(nid)
      }

      if (!tool && nonWater.length === 2 && this.itemsByNid.has(nonWater[0]) && this.itemsByNid.has(nonWater[1])) {
        return {
          ok: false,
          action: verb,
          text_en: 'To lash two shafts into an extended pole, select 3 items: Cord + Hook/Tip + Extension Rod.',
          text_zh: '捆绑延长杆需要选中 3 个物品：绳索 + 勾头/杆件 + 延长杆。',
          goalDone: false,
        }
      }

      if (!tool || !place) {
        return {
          ok: false,
          action: verb,
          text_en: 'Select a tool on the table and a target container/mechanism.',
          text_zh: '请先选择桌面上的一个工具和一个目标机关/容器。',
          goalDone: false,
        }
      }

      if (!this.isItemAvailable(tool)) {
        return {
          ok: false,
          action: verb,
          text_en: `${tool.en} is still sealed inside an unopened container.`,
          text_zh: `${tool.zh} 仍被封闭在未打开的容器内，必须先解开上游机关。`,
          goalDone: false,
        }
      }

      if (this.solvedPlaces.has(place.nid)) {
        return {
          ok: false,
          action: verb,
          text_en: `${place.en} is already open / solved.`,
          text_zh: `${place.zh} 已经解开。`,
          goalDone: this.checkGoalDone(),
        }
      }

      // Evaluate exact calibrated SI physics compatibility!
      const compatAtoms = this.manifest.compat[tool.nid]?.[place.nid] ?? []
      const lashHit = this.findMatchingLash(tool.nid, place.nid)
      const directPass = compatAtoms.includes(verb)
      const lashPass = Boolean(lashHit && (lashHit.atom === verb || requestedVerb === 'auto'))
      const effectiveVerb = lashPass && lashHit ? (lashHit.atom as Verb) : verb
      const willSucceed = directPass || lashPass

      return await this.animateToolOnPlace(tool, place, effectiveVerb, willSucceed, Boolean(lashPass))
    } finally {
      this.busy = false
      this.parkPanda()
      this.touch(true)
      this.pushBadges(true)
    }
  }

  private async runCoaxialLash(id1: string, id2: string, id3: string): Promise<ActionFeedback> {
    if (!this.manifest) {
      return { ok: false, action: 'tie', text_en: 'No scene.', text_zh: '无场景。', goalDone: false }
    }
    const items = [id1, id2, id3].map(id => this.itemsByNid.get(id)).filter(Boolean) as UniverseItem[]
    if (items.length < 3) {
      return {
        ok: false,
        action: 'tie',
        text_en: 'Lashing requires 3 items: a flexible cord plus two rigid shafts.',
        text_zh: '捆绑延长需要 3 个物品：一根柔韧绳索和两根刚性杆件。',
        goalDone: false,
      }
    }
    for (const it of items) {
      if (!this.isItemAvailable(it)) {
        return {
          ok: false,
          action: 'tie',
          text_en: `${it.en} is still locked inside a container.`,
          text_zh: `${it.zh} 还在密封容器内。`,
          goalDone: false,
        }
      }
    }

    // Identify cord (highest tie_m / tie_N) and the two shafts
    const sorted = [...items].sort((a, b) => (b.specs.tie_N ?? 0) - (a.specs.tie_N ?? 0))
    const cord = sorted[0]
    const shaftA = sorted[1]
    const shaftB = sorted[2]

    const gCord = this.entityGroups.get(cord.nid)!
    const gA = this.entityGroups.get(shaftA.nid)!
    const gB = this.entityGroups.get(shaftB.nid)!

    const aPos0 = gA.position.clone()
    const bPos0 = gB.position.clone()
    const cPos0 = gCord.position.clone()
    const mid = aPos0.clone().lerp(bPos0, 0.5)
    mid.y = 0.08

    const cordValid = (cord.specs.tie_N ?? 0) >= 18 && (cord.specs.tie_m ?? 0) >= 0.25
    const matchesLash = this.manifest.lash_compat.some(
      lc =>
        (lc.tip === shaftA.nid && lc.ext === shaftB.nid) ||
        (lc.tip === shaftB.nid && lc.ext === shaftA.nid),
    )

    // Move cord & shafts together with Panda arm
    await this.runAnim(560, u => {
      const e = easeInOut(u)
      gA.position.lerpVectors(aPos0, mid.clone().add(new THREE.Vector3(-0.14, 0, 0)), e)
      gB.position.lerpVectors(bPos0, mid.clone().add(new THREE.Vector3(0.14, 0, 0)), e)
      gCord.position.lerpVectors(cPos0, mid.clone().add(new THREE.Vector3(0, 0.05, 0)), e)
      this.moveGantryOverhead(mid.x, mid.z, mid.y + 0.09)
      this.syncItemShadow(shaftA.nid)
      this.syncItemShadow(shaftB.nid)
      this.syncItemShadow(cord.nid)
    })

    if (!cordValid || !matchesLash) {
      // Snap back with honest physical failure
      await this.runAnim(320, u => {
        const e = easeInOut(u)
        gA.position.lerp(aPos0, e)
        gB.position.lerp(bPos0, e)
        gCord.position.lerp(cPos0, e)
        this.syncItemShadow(shaftA.nid)
        this.syncItemShadow(shaftB.nid)
        this.syncItemShadow(cord.nid)
      })
      const reasonEn = !cordValid
        ? `${cord.en} lacks tensile strength or continuous length to bind the joint securely.`
        : `${shaftA.en} and ${shaftB.en} do not form a valid rigid reach extension for any perch here.`
      const reasonZh = !cordValid
        ? `${cord.zh} 抗拉强度或连续长度不足，受力即断裂，无法扎紧两根杆件。`
        : `${shaftA.zh} 与 ${shaftB.zh} 无法组成有效的加长刚性勾/戳杆。`
      return {
        ok: false,
        action: 'tie',
        text_en: reasonEn,
        text_zh: reasonZh,
        goalDone: false,
        metricLabel: cord.specs.tie_N ? `${cord.specs.tie_N.toFixed(0)} N` : 'Snapped',
      }
    }

    // Build 3D helical lashing coil around the coaxial joint!
    const pts: THREE.Vector3[] = []
    const turns = 6
    for (let i = 0; i <= 72; i++) {
      const t = i / 72
      const a = t * turns * Math.PI * 2
      pts.push(new THREE.Vector3((t - 0.5) * 0.11, Math.cos(a) * 0.024, Math.sin(a) * 0.024))
    }
    const curve = new THREE.CatmullRomCurve3(pts)
    const ropeGeo = new THREE.TubeGeometry(curve, 80, 0.0042, 8, false)
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xd99b4e, roughness: 0.78, metalness: 0.02 })
    const ropeMesh = new THREE.Mesh(ropeGeo, ropeMat)
    ropeMesh.castShadow = true
    ropeMesh.position.copy(mid)
    this.ropeGroup.add(ropeMesh)

    // Hide original loose cord coil once wrapped around the joint
    gCord.visible = false
    const cSh = this.contactShadows.get(cord.nid)
    if (cSh) cSh.visible = false

    // Settle coaxial extended pole back on oak table
    const settleA = mid.clone().setY(0).add(new THREE.Vector3(-0.14, 0, 0))
    const settleB = mid.clone().setY(0).add(new THREE.Vector3(0.14, 0, 0))
    await this.runAnim(260, u => {
      const e = easeInOut(u)
      gA.position.lerp(settleA, e)
      gB.position.lerp(settleB, e)
      ropeMesh.position.copy(gA.position).lerp(gB.position, 0.5).setY(0.028)
      this.syncItemShadow(shaftA.nid)
      this.syncItemShadow(shaftB.nid)
    })

    const offsetInTip = gB.position.clone().sub(gA.position)
    this.lashes.push({
      tipNid: shaftA.nid,
      extNid: shaftB.nid,
      cordNid: cord.nid,
      ropeMesh,
      offsetInTip,
      relQuat: new THREE.Quaternion(),
    })
    this.entityInitPos.set(shaftA.nid, gA.position.clone())
    this.entityInitPos.set(shaftB.nid, gB.position.clone())

    const combinedCm = Math.round(((shaftA.specs.hook_m ?? shaftA.size_m[0]) + (shaftB.specs.poke_m ?? shaftB.size_m[0])) * 100)
    return {
      ok: true,
      action: 'tie',
      text_en: `Lashed ${shaftA.en} + ${shaftB.en} coaxially with ${cord.en}! Now use ${shaftA.letter} on the high target.`,
      text_zh: `已用 ${cord.zh} 将 ${shaftA.zh} 与 ${shaftB.zh} 同轴扎紧！现在可用 ${shaftA.letter} 够取高处目标。`,
      goalDone: this.checkGoalDone(),
      metricLabel: `~${Math.max(58, combinedCm)} cm pole`,
    }
  }

  private async animateToolOnPlace(
    tool: UniverseItem,
    place: UniversePlace,
    verb: Verb,
    willSucceed: boolean,
    isLashed: boolean,
  ): Promise<ActionFeedback> {
    const gTool = this.entityGroups.get(tool.nid)!
    const gPlace = this.entityGroups.get(place.nid)!
    const startPos = gTool.position.clone()
    const startQuat = gTool.quaternion.clone()
    const targetPos = gPlace.position.clone()

    const placeMeta = getAssetMeta(place.draw_before)
    const placeH = placeMeta?.s?.[2] ?? 0.24
    const handCap = place.hand_max_z ?? this.manifest?.hand_max_z ?? 0.62

    // Special 2-stage fluid scoop-and-pour animation for `contain`!
    if (verb === 'contain') {
      const needsScoop = !tool.specs.holds_water_now && Boolean(this.waterTubGroup)
      const tubTop = this.waterTubPos.clone().add(new THREE.Vector3(0, 0.08, 0))
      const tubHover = this.waterTubPos.clone().add(new THREE.Vector3(0, 0.28, 0))
      const pourPos = targetPos.clone().add(new THREE.Vector3(0, Math.min(handCap - 0.05, Math.max(0.26, placeH + 0.14)), 0))

      if (needsScoop) {
        // 1. Move to water basin & dip
        await this.runAnim(440, u => {
          const e = easeInOut(u)
          gTool.position.lerpVectors(startPos, tubTop, e)
          gTool.position.y += Math.sin(u * Math.PI) * 0.18
          this.moveGantryOverhead(gTool.position.x, gTool.position.z, gTool.position.y)
          this.syncItemShadow(tool.nid)
        })
        this.spawnDrops(tubTop.clone().add(new THREE.Vector3(0, 0.03, 0)), 14, 0x38bdf8, 0.05)

        // 2. Lift out of water basin — if perforated/non-watertight lure, drain straight back into basin!
        const isLeaky = tool.specs.watertight !== true
        await this.runAnim(420, u => {
          const e = easeInOut(u)
          gTool.position.lerpVectors(tubTop, tubHover, e)
          this.moveGantryOverhead(gTool.position.x, gTool.position.z, gTool.position.y)
          this.syncItemShadow(tool.nid)
          if (isLeaky && Math.random() < 0.55) {
            this.spawnDrops(gTool.position.clone().add(new THREE.Vector3(0, -0.02, 0)), 4, 0x38bdf8, 0.055)
          }
        })

        if (isLeaky) {
          // Return leaky lure to table & report honest leak failure
          await this.runAnim(360, u => {
            const e = easeInOut(u)
            gTool.position.lerpVectors(tubHover, startPos, e)
            this.moveGantryOverhead(gTool.position.x, gTool.position.z, gTool.position.y)
            this.syncItemShadow(tool.nid)
          })
          return {
            ok: false,
            action: 'contain',
            text_en: `${tool.en} is not watertight — every drop leaked straight back into the basin mid-air!`,
            text_zh: `${tool.zh} 并不密封（存在孔洞/缝隙或无有效容腔），刚提起水就全部漏回水槽！`,
            goalDone: false,
            metricLabel: 'Leaked 0 mL',
          }
        }
      }

      // 3. Carry to target & pour blue water stream
      const carryFrom = needsScoop ? tubHover : startPos
      await this.runAnim(520, u => {
        const e = easeInOut(u)
        gTool.position.lerpVectors(carryFrom, pourPos, e)
        gTool.position.y += Math.sin(u * Math.PI) * 0.1
        this.moveGantryOverhead(gTool.position.x, gTool.position.z, gTool.position.y)
        this.syncItemShadow(tool.nid)
      })

      await this.runAnim(540, u => {
        const tilt = Math.sin(u * Math.PI) * 1.18
        gTool.quaternion.copy(startQuat).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), tilt))
        if (u > 0.15 && u < 0.85 && Math.random() < 0.72) {
          this.spawnDrops(gTool.position.clone().add(new THREE.Vector3(-0.04, -0.02, 0)), 4, 0x22a6f2, 0.035)
        }
        this.moveGantryOverhead(gTool.position.x, gTool.position.z, gTool.position.y)
      })

      let unlocked: string[] = []
      if (willSucceed) {
        unlocked = await this.revealPlaceContents(place, 'contain')
      }

      await this.runAnim(360, u => {
        const e = easeInOut(u)
        gTool.position.lerpVectors(pourPos, startPos, e)
        gTool.quaternion.slerpQuaternions(gTool.quaternion, startQuat, e)
        this.moveGantryOverhead(gTool.position.x, gTool.position.z, gTool.position.y)
        this.syncItemShadow(tool.nid)
      })

      return this.formatOutcome(tool, place, 'contain', willSucceed, unlocked, isLashed)
    }

    // Standard physical trajectories for pound / pry / cut / heat / poke / hook / tie
    const isHighLimited = place.kind === 'reach_cavity' && handCap <= 0.48
    const approachY = isHighLimited && !isLashed
      ? handCap - 0.02
      : Math.min(handCap + (isLashed ? 0.34 : 0.0), Math.max(0.14, placeH + 0.1))
    const approachPos = targetPos.clone().add(new THREE.Vector3(0, approachY, verb === 'poke' || verb === 'hook' ? 0.24 : 0.02))

    // 1. Lift & move to target
    await this.runAnim(460, u => {
      const e = easeInOut(u)
      gTool.position.lerpVectors(startPos, approachPos, e)
      gTool.position.y += Math.sin(u * Math.PI) * (isHighLimited && !isLashed ? 0.04 : 0.14)
      this.moveGantryOverhead(gTool.position.x, gTool.position.z, isLashed ? Math.min(handCap - 0.04, gTool.position.y - 0.24) : gTool.position.y)
      this.syncItemShadow(tool.nid)
      if (isLashed) this.syncLashedCompanion(tool.nid)
    })

    // 2. Verb-specific physical interaction stroke + VFX
    await this.runAnim(480, u => {
      if (verb === 'pound') {
        const strike = u < 0.45 ? easeInOut(u / 0.45) : 1 - easeInOut((u - 0.45) / 0.55) * 0.45
        gTool.position.y = approachPos.y + 0.16 * (1 - strike) - 0.1 * strike
        const pitch = -0.65 * strike
        gTool.quaternion.copy(startQuat).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch))
      } else if (verb === 'pry') {
        const rock = Math.sin(u * Math.PI * 2) * 0.45
        gTool.position.y = approachPos.y - 0.06 + Math.abs(rock) * 0.05
        gTool.quaternion.copy(startQuat).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rock))
      } else if (verb === 'cut') {
        const sweep = Math.sin(u * Math.PI * 3) * 0.11
        gTool.position.x = approachPos.x + sweep
        gTool.position.y = approachPos.y - 0.05
      } else if (verb === 'heat') {
        gTool.position.y = approachPos.y - 0.04 + Math.sin(u * Math.PI * 4) * 0.015
        if (willSucceed && Math.random() < 0.45) {
          this.spawnDrops(targetPos.clone().add(new THREE.Vector3(0, placeH * 0.65, 0)), 2, 0xff922b, 0.06, 0.85)
        }
      } else if (verb === 'poke') {
        const thrust = Math.sin(u * Math.PI) * 0.24
        gTool.position.z = approachPos.z - thrust
      } else if (verb === 'hook') {
        if (isHighLimited && !isLashed) {
          // Stop visibly short at the 42 cm ceiling ring!
          gTool.position.y = handCap - 0.02 + Math.sin(u * Math.PI * 2) * 0.015
        } else {
          const pull = Math.sin(u * Math.PI) * 0.22
          gTool.position.z = approachPos.z - 0.18 + pull
        }
      } else if (verb === 'tie') {
        const ang = u * Math.PI * 4
        gTool.position.set(targetPos.x + Math.cos(ang) * 0.16, approachPos.y - 0.04, targetPos.z + Math.sin(ang) * 0.16)
      }
      this.moveGantryOverhead(gTool.position.x, gTool.position.z, isLashed ? Math.min(handCap - 0.04, gTool.position.y - 0.24) : gTool.position.y)
      this.syncItemShadow(tool.nid)
      if (isLashed) this.syncLashedCompanion(tool.nid)
    })

    // Trigger shards / sparks + real Cycles .before -> .after transformation on pass!
    let unlocked: string[] = []
    if (willSucceed) {
      if (verb === 'pound') this.spawnShards(targetPos, 0xddd4c5, 16)
      if (verb === 'heat') this.spawnDrops(targetPos.clone().add(new THREE.Vector3(0, 0.12, 0)), 18, 0xf59e0b, 0.08, -2.5)
      if (verb === 'cut') this.spawnShards(targetPos, 0xc7b299, 8)
      unlocked = await this.revealPlaceContents(place, verb)
    }

    // 3. Return tool cleanly to tabletop
    const curP = gTool.position.clone()
    const curQ = gTool.quaternion.clone()
    await this.runAnim(360, u => {
      const e = easeInOut(u)
      gTool.position.lerpVectors(curP, startPos, e)
      gTool.quaternion.slerpQuaternions(curQ, startQuat, e)
      this.moveGantryOverhead(gTool.position.x, gTool.position.z, gTool.position.y)
      this.syncItemShadow(tool.nid)
      if (isLashed) this.syncLashedCompanion(tool.nid)
    })

    return this.formatOutcome(tool, place, verb, willSucceed, unlocked, isLashed)
  }

  private formatOutcome(
    tool: UniverseItem,
    place: UniversePlace,
    verb: Verb,
    ok: boolean,
    unlocked: string[],
    isLashed: boolean,
  ): ActionFeedback {
    const goalDone = this.checkGoalDone()
    const metricLabel = this.metricBadgeFor(tool, place, verb, ok, isLashed)

    if (ok) {
      const revealEn = unlocked.length > 0 ? ` Released: ${unlocked.join(', ')}.` : ''
      const revealZh = unlocked.length > 0 ? ` 释放物品：${unlocked.join('、')}。` : ''
      const verbPastEn: Record<string, string> = {
        pound: 'shattered',
        pry: 'pried open',
        cut: 'sliced through',
        heat: 'melted',
        contain: 'poured water into',
        poke: 'pushed free',
        hook: 'hooked and pulled',
        tie: 'bound tightly',
      }
      const verbPastZh: Record<string, string> = {
        pound: '成功砸开了',
        pry: '成功撬开了',
        cut: '成功割开了',
        heat: '成功熔开了',
        contain: '成功注水激活了',
        poke: '成功戳通了',
        hook: '成功勾出了',
        tie: '成功捆紧了',
      }
      return {
        ok: true,
        action: verb,
        text_en: `${tool.en}${isLashed ? ' (lashed pole)' : ''} ${verbPastEn[verb] ?? 'opened'} ${place.en}!${revealEn}`,
        text_zh: `${tool.zh}${isLashed ? '（捆绑延长杆）' : ''} ${verbPastZh[verb] ?? '解开了'} ${place.zh}！${revealZh}`,
        goalDone,
        metricLabel,
      }
    }

    // Honest physical failure diagnosis using SI tool/place specs!
    const handCap = place.hand_max_z ?? this.manifest?.hand_max_z ?? 0.62
    let reasonEn = `${tool.en} failed to ${verb} ${place.en} — physical affordance mismatch.`
    let reasonZh = `${tool.zh} 无法对 ${place.zh} 完成该动作——关键物理属性不满足要求。`

    if (place.kind === 'reach_cavity' && handCap <= 0.48 && !isLashed) {
      reasonEn = `Gripper hit the ${Math.round(handCap * 100)} cm ceiling! ${tool.en} alone is too short — lash it to an extension shaft with cord first.`
      reasonZh = `机械臂受限于 ${Math.round(handCap * 100)} cm 限高线！单用 ${tool.zh} 长度不够，请先用绳索将其与延长杆捆绑。`
    } else if (verb === 'pound') {
      reasonEn = `${tool.en} (${tool.mass_kg.toFixed(2)} kg) bounced off ${place.en} — insufficient hard impact energy.`
      reasonZh = `${tool.zh}（${tool.mass_kg.toFixed(2)} kg）弹开了，冲击动能或硬度不足以击碎 ${place.zh}。`
    } else if (verb === 'pry') {
      reasonEn = `${tool.en} slipped or flexed on ${place.en} — lacks a thin rigid wedge with enough bending torque.`
      reasonZh = `${tool.zh} 无法楔入或发力弯曲，撬动力矩不足以开启 ${place.zh}。`
    } else if (verb === 'cut') {
      reasonEn = `${tool.en} could not sever ${place.en} — blade edge is missing, dull, or too soft.`
      reasonZh = `${tool.zh} 缺乏锋利硬质刃口，无法割断 ${place.zh} 的束缚。`
    } else if (verb === 'heat') {
      reasonEn = `${tool.en} (${Math.round(tool.specs.heat_C ?? 22)} °C) cannot melt ${place.en} — not an active high-temperature heat source.`
      reasonZh = `${tool.zh}（${Math.round(tool.specs.heat_C ?? 22)} °C）温度不够，无法融化 ${place.zh} 的蜡/冰封。`
    } else if (verb === 'contain') {
      reasonEn = `${tool.en} failed to transfer sufficient water to ${place.en} (perforated, non-watertight, or insufficient volume).`
      reasonZh = `${tool.zh} 无法向 ${place.zh} 注入足够水量（漏水、非容器或容积不足）。`
    } else if (verb === 'poke') {
      reasonEn = `${tool.en} buckled or could not clear ${place.en} — needs a slender, rigid, sufficiently long shaft.`
      reasonZh = `${tool.zh} 太软、太短或过粗，无法顺利戳通 ${place.zh}。`
    } else if (verb === 'hook') {
      reasonEn = `${tool.en} slipped past ${place.en} — lacks a rigid curved catch or enough reach.`
      reasonZh = `${tool.zh} 缺少刚性弯钩或触达长度不足，无法从 ${place.zh} 中勾出目标。`
    } else if (verb === 'tie') {
      reasonEn = `${tool.en} cannot securely bind ${place.en} — too short, stiff, or weak under tension.`
      reasonZh = `${tool.zh} 过短、过硬或抗拉强度不足，无法扎紧 ${place.zh}。`
    }

    return {
      ok: false,
      action: verb,
      text_en: reasonEn,
      text_zh: reasonZh,
      goalDone: false,
      metricLabel,
    }
  }

  private metricBadgeFor(
    tool: UniverseItem,
    place: UniversePlace,
    verb: Verb,
    ok: boolean,
    isLashed: boolean,
  ): string | undefined {
    if (isLashed) return ok ? 'Lashed ✓' : 'Lashed ✗'
    if (verb === 'pound' && tool.specs.pound_J !== null) return `${tool.specs.pound_J.toFixed(1)} J`
    if (verb === 'pry' && tool.specs.pry_Nm !== null) return `${tool.specs.pry_Nm.toFixed(1)} N·m`
    if (verb === 'heat') return `${Math.round(tool.specs.heat_C ?? 22)} °C`
    if (verb === 'contain' && tool.specs.vol_ml !== null) return `${Math.round(tool.specs.vol_ml)} mL`
    if (verb === 'poke' && tool.specs.poke_m !== null) return `${Math.round(tool.specs.poke_m * 100)} cm`
    if (verb === 'hook' && tool.specs.hook_m !== null) return `${Math.round(tool.specs.hook_m * 100)} cm`
    if (verb === 'tie' && tool.specs.tie_N !== null) return `${Math.round(tool.specs.tie_N)} N`
    if (place.hand_max_z && place.hand_max_z <= 0.48) return `≤ ${Math.round(place.hand_max_z * 100)} cm`
    return undefined
  }

  // ---- Projected 3D Badges ----
  private pushBadges(force = false): void {
    if (!this.manifest || !this.callbacks.onBadgesUpdate) return
    const now = performance.now()
    if (!force && now - this.lastBadgePushMs < 40) return
    this.lastBadgePushMs = now

    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    if (w < 2 || h < 2) return

    const out: ProjectedBadge[] = []
    const v = new THREE.Vector3()

    for (const pl of this.manifest.places) {
      const grp = this.entityGroups.get(pl.nid)
      if (!grp || !grp.visible) continue
      const meta = getAssetMeta(this.solvedPlaces.has(pl.nid) ? pl.draw_after : pl.draw_before)
      const topY = Math.min(0.68, (meta?.s?.[2] ?? 0.22) + 0.06)
      v.copy(grp.position).add(new THREE.Vector3(0, topY, 0))
      v.project(this.camera)
      const vis = v.z >= -1 && v.z <= 1
      const hostsCount = this.manifest.items.filter(x => x.loc === pl.nid || x.crafted_from === pl.nid).length
      out.push({
        nid: pl.nid,
        letter: pl.letter,
        label_en: pl.en,
        label_zh: pl.zh,
        x: (v.x * 0.5 + 0.5) * w,
        y: (-v.y * 0.5 + 0.5) * h,
        visible: vis,
        kind: 'place',
        hostsCount,
        unlocked: this.solvedPlaces.has(pl.nid),
      })
    }

    if (this.manifest.water && this.waterTubGroup) {
      v.copy(this.waterTubGroup.position).add(new THREE.Vector3(0, 0.16, 0))
      v.project(this.camera)
      out.push({
        nid: 'water',
        letter: this.manifest.water.letter,
        label_en: 'Water Basin',
        label_zh: '储水槽',
        x: (v.x * 0.5 + 0.5) * w,
        y: (-v.y * 0.5 + 0.5) * h,
        visible: v.z >= -1 && v.z <= 1,
        kind: 'water',
        hostsCount: 0,
        unlocked: true,
      })
    }

    for (const it of this.manifest.items) {
      const grp = this.entityGroups.get(it.nid)
      if (!grp || !grp.visible) continue
      const meta = getAssetMeta(it.draw_key)
      const topY = Math.min(0.55, (meta?.s?.[2] ?? 0.14) + 0.05)
      v.copy(grp.position).add(new THREE.Vector3(0, topY, 0))
      v.project(this.camera)
      out.push({
        nid: it.nid,
        letter: it.letter,
        label_en: it.en,
        label_zh: it.zh,
        x: (v.x * 0.5 + 0.5) * w,
        y: (-v.y * 0.5 + 0.5) * h,
        visible: v.z >= -1 && v.z <= 1,
        kind: 'item',
        hostsCount: 0,
        unlocked: true,
      })
    }

    this.callbacks.onBadgesUpdate(out)
  }

  // ---- Dedicated 360° Dark-Studio Inspector ----
  public attachInspectorCanvas(canvas: HTMLCanvasElement | null): void {
    if (this.inspCanvas === canvas) return
    this.inspCtrl?.dispose()
    this.inspEnvDisp?.()
    this.inspRenderer?.dispose()
    this.inspCanvas = canvas
    this.inspRenderer = null
    this.inspScene = null
    this.inspCam = null
    this.inspCtrl = null
    this.inspRoot = null
    this.inspEnvDisp = null
    this.inspOpen = false

    if (!canvas) return
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.0))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.14
    renderer.outputColorSpace = THREE.SRGBColorSpace

    const sc = new THREE.Scene()
    sc.background = new THREE.Color(0x131720)
    sc.add(new THREE.HemisphereLight(0xfffaf2, 0x262e3d, 0.72))
    const k1 = new THREE.DirectionalLight(0xfff8ee, 1.9)
    k1.position.set(1.8, 2.4, 1.8)
    sc.add(k1)
    const k2 = new THREE.DirectionalLight(0xa8d1ff, 0.72)
    k2.position.set(-1.6, 1.2, -1.5)
    sc.add(k2)
    const k3 = new THREE.DirectionalLight(0xffe0b8, 0.55)
    k3.position.set(0.2, -1.2, 1.4)
    sc.add(k3)

    const cam = new THREE.PerspectiveCamera(34, 1, 0.04, 20)
    cam.position.set(0.0, 0.58, 1.42)
    const ctrl = new OrbitControls(cam, canvas)
    ctrl.enableDamping = true
    ctrl.dampingFactor = 0.09
    ctrl.minDistance = 0.55
    ctrl.maxDistance = 3.2
    ctrl.addEventListener('change', () => { this.inspDirty = true })

    const root = new THREE.Group()
    sc.add(root)

    this.inspRenderer = renderer
    this.inspScene = sc
    this.inspCam = cam
    this.inspCtrl = ctrl
    this.inspRoot = root

    void loadRoomHdrBuffer('studio').then(buf => {
      if (this.inspRenderer !== renderer || this.disposed) return
      const built = buildHdrEnvTexture(renderer, buf)
      this.inspEnvDisp = built.dispose
      sc.environment = built.env
      this.inspDirty = true
    })
  }

  public async showInInspector(nid: string | null): Promise<void> {
    const gen = ++this.inspLoadGen
    if (!this.inspRoot || !this.inspScene || !this.inspCam || !this.inspCtrl) {
      this.inspOpen = false
      return
    }
    while (this.inspRoot.children.length) this.inspRoot.remove(this.inspRoot.children[0])
    if (!nid) {
      this.inspOpen = false
      return
    }
    const ent = this.getEntityByNid(nid)
    if (!ent || !ent.drawKey) {
      this.inspOpen = false
      return
    }

    this.inspOpen = true
    const grp = await loadCyclesAssetGroup(ent.drawKey, () => { this.inspDirty = true })
    if (this.disposed || gen !== this.inspLoadGen || !this.inspRoot) return

    // Normalize bounding sphere strictly to radius = 0.52 m so EVERY object fills the 360° viewport crisply!
    const box = new THREE.Box3().setFromObject(grp)
    const center = box.getCenter(new THREE.Vector3())
    const sphere = box.getBoundingSphere(new THREE.Sphere())
    grp.position.sub(center)
    const holder = new THREE.Group()
    const scale = sphere.radius > 1e-4 ? 0.52 / sphere.radius : 1.0
    holder.scale.setScalar(scale)
    holder.add(grp)

    this.inspRoot.add(holder)
    this.inspRoot.rotation.set(0, 0.35, 0)
    this.inspCam.position.set(0.0, 0.56, 1.42)
    this.inspCtrl.target.set(0, 0, 0)
    this.inspCtrl.update()
    this.inspSpinUntilMs = performance.now() + 9000
    this.inspDirty = true
  }

  // ---- Main Render Loop with Strict Zero-GPU Idle Guard ----
  private loop = (now: number): void => {
    if (this.disposed) return
    this.rafId = requestAnimationFrame(this.loop)
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000))
    this.lastFrameMs = now
    if (document.hidden) return

    // Update water droplets
    if (this.drops.length > 0) {
      for (let i = this.drops.length - 1; i >= 0; i--) {
        const d = this.drops[i]
        d.life += dt
        d.vel.y += d.grav * dt
        d.mesh.position.addScaledVector(d.vel, dt)
        if (d.mesh.position.y < d.floorY) {
          d.mesh.position.y = d.floorY
          d.vel.y *= -0.18
          d.vel.x *= 0.65
          d.vel.z *= 0.65
        }
        if (d.life >= d.maxLife) {
          this.vfxGroup.remove(d.mesh)
          this.drops.splice(i, 1)
        }
      }
      this.renderDirty = true
    }

    // Update ballistic fracture shards
    if (this.shards.length > 0) {
      for (let i = this.shards.length - 1; i >= 0; i--) {
        const s = this.shards[i]
        s.life += dt
        if (s.bounces < 4) {
          s.vel.y -= 9.8 * dt
          s.mesh.position.addScaledVector(s.vel, dt)
          s.mesh.rotation.x += s.angVel.x * dt
          s.mesh.rotation.y += s.angVel.y * dt
          s.mesh.rotation.z += s.angVel.z * dt
          if (s.mesh.position.y < s.floorY) {
            s.mesh.position.y = s.floorY
            s.vel.y = Math.abs(s.vel.y) * 0.36
            s.vel.x *= 0.62
            s.vel.z *= 0.62
            s.angVel.multiplyScalar(0.6)
            s.bounces++
          }
        }
        if (s.life > 3.6) {
          this.vfxGroup.remove(s.mesh)
          this.shards.splice(i, 1)
        }
      }
      this.renderDirty = true
    }

    const dampingActive = now - this.lastActivityMs < 750
    if (dampingActive) this.controls.update()

    if (this.renderDirty || dampingActive || this.busy) {
      // Auto-hide front overhead gantry beam whenever portrait/elevated camera looks across it
      if (this.frontGantryBeam) {
        this.frontGantryBeam.visible = this.camera.aspect >= 1.05 && this.camera.position.y < 1.38
      }
      if (this.shadowDirty) {
        this.renderer.shadowMap.needsUpdate = true
        this.shadowDirty = false
      }
      this.renderer.render(this.scene, this.camera)
      this.pushBadges(false)
      this.renderDirty = false
    }

    // Render 360° Inspector only while modal is open
    if (this.inspOpen && this.inspRenderer && this.inspScene && this.inspCam && this.inspCanvas && this.inspRoot) {
      const iw = Math.max(2, this.inspCanvas.clientWidth)
      const ih = Math.max(2, this.inspCanvas.clientHeight)
      if (this.inspCanvas.width !== Math.round(iw * this.inspRenderer.getPixelRatio()) || this.inspCanvas.height !== Math.round(ih * this.inspRenderer.getPixelRatio())) {
        this.inspRenderer.setSize(iw, ih, false)
        this.inspCam.aspect = iw / ih
        this.inspCam.updateProjectionMatrix()
        this.inspDirty = true
      }
      if (now < this.inspSpinUntilMs && now - this.inspLastRenderMs > 28) {
        this.inspRoot.rotation.y += 0.011
        this.inspDirty = true
      }
      this.inspCtrl?.update()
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
    this.controls.dispose()
    this.envDisp?.()
    this.attachInspectorCanvas(null)
    this.contactShadowTex.dispose()
    this.contactShadowGeo.dispose()
    this.waterNormalTex.dispose()
    this.dropGeo.dispose()
    this.shardGeo.dispose()
    this.renderer.dispose()
  }
}
