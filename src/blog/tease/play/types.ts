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

export interface KindMatProps {
  transmission: number
  roughness: number
  ior: number
  alpha: number
  emissive_scale: number
}

export interface AssetBakeMeta {
  /** Real world bounding extents [sx, sy, sz] in meters */
  s: [number, number, number]
  /** Per-mat-kind physical shading hints */
  k: Record<string, KindMatProps>
  /** Which 512px WebP texture channels exist */
  f: {
    rgb: boolean
    orm: boolean
    nrm: boolean
    emi: boolean
    tr: boolean
  }
  /** Emissive intensity multiplier from Blender Cycles bake */
  es: number
  /** GLB byte size */
  b: number
}

export interface ItemSpecs {
  pound_J: number | null
  pry_Nm: number | null
  cut_power: number | null
  heat_C: number | null
  watertight: boolean | null
  vol_ml: number | null
  holds_water_now: boolean
  poke_m: number | null
  poke_N: number | null
  hook_m: number | null
  tie_m: number | null
  tie_N: number | null
}

export interface UniverseItem {
  nid: string
  oid: string
  letter: string
  draw_key: string
  en: string
  zh: string
  role: string
  loc: string | null
  crafted_from: string | null
  crafted_by_atom: string | null
  in_place_transform: boolean
  pos_xy: [number, number]
  yaw_deg: number
  fixed: boolean
  mass_kg: number
  mat: string
  size_m: [number, number, number]
  specs: ItemSpecs
}

export interface UniversePlace {
  nid: string
  pid: string
  letter: string
  draw_before: string
  draw_after: string
  en: string
  zh: string
  kind: string
  is_do_goal: boolean
  pos_xy: [number, number]
  yaw_deg: number
  slot_seen: boolean
  hand_constraint: string
  hand_max_z: number | null
  fluid_mode: string | null
  break_J: number | null
  pry_Nm: number | null
  cut_res: number | null
  melt_C: number | null
  ignite_C: number | null
  hook_reach_m: number | null
  poke_reach_m: number | null
  tie_len_m: number | null
}

export interface PlanStep {
  step?: number
  atom: string
  call: string[]
  tool_oid?: string
  target_pid?: string
}

export interface LashCompatEntry {
  tip: string
  ext: string
  place: string
  atom: string
}

export interface UniverseSceneManifest {
  scene_id: string
  slug: string
  level: 'sandbox' | 'atom' | 'composite' | 'stream' | string
  subtype: string
  k: number
  atoms: string[]
  is_negative: boolean
  title_en: string
  title_zh: string
  goal_en: string
  goal_type: 'fetch' | 'do' | string
  goal_item: string | null
  goal_place: string | null
  goal_target: string | null
  hand_max_z: number
  water: { pos_xy: [number, number]; letter: string } | null
  items: UniverseItem[]
  places: UniversePlace[]
  compat: Record<string, Record<string, string[]>>
  lash_compat: LashCompatEntry[]
  plan: PlanStep[]
}

export interface CatalogSceneEntry {
  scene_id: string
  slug: string
  level: string
  subtype: string
  k: number
  atoms: string[]
  is_negative: boolean
  title_en: string
  title_zh: string
  goal_en: string
  hand_max_z: number
}

export interface PlayCatalogIndex {
  version: string
  playable_count: number
  distinct_objects: number
  distinct_items: number
  distinct_places: number
  distinct_bakes: number
  stream_count: number
  rooms: RoomName[]
  scenes: CatalogSceneEntry[]
}

export interface ContinualStage {
  stage: number
  new_atom: string
  atoms: string[]
  title_en: string
  title_zh: string
  table_ids: string[]
}

export interface ContinualStream {
  stream_id: string
  lead_atom: string
  title_en: string
  title_zh: string
  stages: ContinualStage[]
}

export interface ContinualStreamsManifest {
  streams: ContinualStream[]
}

export interface ShowcasePair {
  atom: string
  working: string
  lure: string
  w_en: string
  l_en: string
  req: string
  why_w: string
  why_l: string
}

export interface InspectableEntity {
  nid: string
  letter: string
  kind: 'item' | 'place' | 'water'
  en: string
  zh: string
  drawKey: string
  item?: UniverseItem
  place?: UniversePlace
  hosts: UniverseItem[]
  unlocked: boolean
}

export interface ProjectedBadge {
  nid: string
  letter: string
  label_en: string
  label_zh: string
  x: number
  y: number
  visible: boolean
  kind: 'item' | 'place' | 'water'
  hostsCount: number
  unlocked: boolean
}

export interface ActionFeedback {
  ok: boolean
  action: string
  text_en: string
  text_zh: string
  goalDone: boolean
  metricLabel?: string
}

export interface ActionHistoryItem {
  turn: number
  verb: string
  summary_en: string
  summary_zh: string
  ok: boolean
  metricLabel?: string
}
