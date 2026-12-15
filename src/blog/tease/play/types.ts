export type Lang = 'en' | 'zh'

export type RoomName = 'studio' | 'interior' | 'courtyard' | 'forest' | 'sunrise'

export type Verb =
  | 'auto'
  | 'pound'
  | 'pry'
  | 'cut'
  | 'heat'
  | 'contain'
  | 'poke'
  | 'hook'
  | 'tie'

export interface DrawMeta {
  draw_key: string
  mat_kind: 'standard' | 'glass' | 'ice' | 'liquid' | 'flame' | 'film' | string
  has_rgb?: boolean
  has_orm?: boolean
  has_nrm?: boolean
  has_emi?: boolean
  has_tr?: boolean
  alpha?: number
  roughness?: number
  transmission?: number
  ior?: number
  emissive_scale?: number
}

export interface ChunkMeta {
  name: string
  mat: string
  mesh: string
  draw_meta?: DrawMeta
}

export interface BodyMeta {
  body: string
  asm_id: string
  part_id: string
  motion: 'static' | 'free' | 'hinge' | string
  detachable_role?: string | null
  wettable?: boolean
  tags?: string[]
  mass_kg: number
  chunks: ChunkMeta[]
}

export interface AssemblyCapabilities {
  mass_kg?: number
  impact_efficiency?: number
  yield_torque_nm?: number
  pry_efficiency?: number
  hardness_mohs?: number
  is_sharp?: boolean
  is_heat?: boolean
  heat_source_c?: number
  waterproof?: boolean
  drain_holes?: boolean
  is_water_source?: boolean
  is_hook?: boolean
  is_rope?: boolean
  lashable?: boolean
  can_pry?: boolean
  length_m?: number
  rope_mat?: string
  shelf_z?: number
  gap_h?: number
  bore_d?: number
  is_container?: boolean
  is_target_mech?: boolean
  [key: string]: unknown
}

export interface AssemblyMeta {
  asm_id: string
  pkg?: string
  letter: string
  label: string
  label_en: string
  label_zh: string
  category: string
  description: string
  capabilities: AssemblyCapabilities
  tip_local: [number, number, number]
  hosted_in: string | null
  hosts: string[]
}

export interface HingeMeta {
  local_pos: [number, number, number]
  joint_pos: [number, number, number]
  joint_axis: [number, number, number]
  joint_range: [number, number]
}

export interface BondMeta {
  asm_id: string
  kind: string
  part_b: string
  strength: number
}

export interface VesselRenderInfo {
  kind: 'box_basin' | 'cylinder' | string
  hx?: number
  hy?: number
  r_in?: number
  z_floor: number
  fill_z: number
  count: number
  wetness?: number
}

export interface InitFrame {
  poses: Record<string, number[]>
  hand: number[]
  panda: {
    rail_x: number
    rail_y: number
    links: Record<string, number[]>
  } | null
  fluid_b64: string
  fluid_n: number
  fluid_state: {
    vessels?: Record<string, VesselRenderInfo>
  }
  unlocked: Record<string, boolean>
  hosted_now: Record<string, string>
}

export interface GoalCondition {
  kind: string
  target: string
  [key: string]: unknown
}

export interface DemoAction {
  action: string
  tool?: string
  target?: string
  extra?: string
  label?: string
}

export interface PlaySceneManifest {
  scene_id: string
  title: string
  title_en: string
  title_zh: string
  subtitle: string
  goal_desc: string
  goal_en: string
  goal_zh: string
  split: 'sandbox' | 'atom' | 'composite' | string
  subtype: string
  topology?: string
  room?: RoomName
  family: string
  k_steps: number
  hand_max_z: number
  is_negative: boolean
  camera: {
    pos: [number, number, number]
    target: [number, number, number]
  }
  packages?: string[]
  assemblies: AssemblyMeta[]
  bodies: BodyMeta[]
  vessels: Record<string, { kind: string; params: Record<string, unknown> }>
  hinges: Record<string, HingeMeta>
  bonds: BondMeta[]
  hosted_in: Record<string, string>
  goal_conditions: GoalCondition[]
  demo_actions: DemoAction[]
  lure_actions: DemoAction[]
  init_frame: InitFrame
}

export interface CatalogSceneEntry {
  scene_id: string
  slug: string
  split: string
  subtype: string
  topology?: string
  room?: RoomName
  family: string
  k_steps: number
  is_negative: boolean
  atoms: string[]
  title_en: string
  title_zh: string
  goal_en: string
  goal_zh: string
  hand_max_z: number
  bytes_gz: number
}

export interface PlayCatalogIndex {
  version: string
  full_benchmark_stats: Record<string, number>
  playable_count: number
  stream_count?: number
  scenes: CatalogSceneEntry[]
}

export interface ContinualStage {
  stage: number
  title_en: string
  title_zh: string
  table_ids: string[]
}

export interface ContinualStream {
  stream_id: string
  title_en: string
  title_zh: string
  stages: ContinualStage[]
}

export interface ContinualStreamsManifest {
  streams: ContinualStream[]
}

export interface ActionHistoryItem {
  turn: number
  verb: string
  summary_en: string
  summary_zh: string
  ok: boolean
  impulseNs?: number
  torqueNm?: number
  tempC?: number
}

export interface AtomShowcaseAsset {
  asm_id: string
  pkg?: string
  label_en: string
  label_zh: string
  description: string
  capabilities: AssemblyCapabilities
  chunks: ChunkMeta[]
}

export interface AtomShowcasePair {
  atom: string
  req?: string
  why_w?: string
  why_l?: string
  working: AtomShowcaseAsset
  lure: AtomShowcaseAsset
}

export interface ProjectedBadge {
  asm_id: string
  letter: string
  label_en: string
  label_zh: string
  x: number
  y: number
  visible: boolean
  hosted: boolean
  hostsCount: number
  unlocked: boolean
  isWaterSource: boolean
}

export interface ActionFeedback {
  ok: boolean
  action: string
  text_en: string
  text_zh: string
  goalDone: boolean
  tempC?: number
  impulseNs?: number
  torqueNm?: number
}
