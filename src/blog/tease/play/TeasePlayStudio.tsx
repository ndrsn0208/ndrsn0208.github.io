import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { TeaseWorkbench3D } from './engine3d'
import { PLAY_BASE } from './qmesh'
import type {
  ActionFeedback,
  ActionHistoryItem,
  CatalogSceneEntry,
  ContinualStreamsManifest,
  Lang,
  PlayCatalogIndex,
  ProjectedBadge,
  RoomName,
  UniverseSceneManifest,
  Verb,
} from './types'
import './tease-play.css'

const PROGRESS_KEY = 'tease_v4_universe_progress'

interface ProgressEntry {
  turns: number
  seconds: number
}

const VERB_LABELS: Record<Verb, { en: string; zh: string }> = {
  auto: { en: 'Auto', zh: '自动' },
  pound: { en: 'Pound', zh: '砸碎' },
  pry: { en: 'Pry', zh: '撬开' },
  cut: { en: 'Cut', zh: '切割' },
  heat: { en: 'Heat', zh: '加热' },
  contain: { en: 'Pour', zh: '盛水' },
  poke: { en: 'Poke', zh: '戳出' },
  hook: { en: 'Hook', zh: '勾取' },
  tie: { en: 'Tie', zh: '捆绑' },
}

const ALL_VERBS: Verb[] = ['auto', 'pound', 'pry', 'cut', 'heat', 'contain', 'poke', 'hook', 'tie']

const ROOM_OPTIONS: Array<{ id: RoomName; en: string; zh: string }> = [
  { id: 'studio', en: 'Studio', zh: '影棚' },
  { id: 'interior', en: 'Interior', zh: '室内' },
  { id: 'courtyard', en: 'Courtyard', zh: '庭院' },
  { id: 'forest', en: 'Forest', zh: '森林' },
  { id: 'sunrise', en: 'Sunrise', zh: '晨光' },
]

const ATOM_FAMILIES = [
  { id: 'all', en: 'All atoms', zh: '全部原子' },
  { id: 'pound', en: 'Pound', zh: '砸碎' },
  { id: 'pry', en: 'Pry', zh: '撬开' },
  { id: 'cut', en: 'Cut', zh: '切割' },
  { id: 'heat', en: 'Heat', zh: '加热' },
  { id: 'contain', en: 'Contain', zh: '盛水' },
  { id: 'poke', en: 'Poke', zh: '戳出' },
  { id: 'hook', en: 'Hook', zh: '勾取' },
  { id: 'tie', en: 'Tie', zh: '捆绑' },
] as const

const K_FILTERS = ['all', '2', '3', '4', '5', '6', '7', '8'] as const

function readProgress(): Record<string, ProgressEntry> {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}') as Record<string, ProgressEntry>
  } catch {
    return {}
  }
}

function writeProgress(map: Record<string, ProgressEntry>): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(map))
  } catch {
    // ignore storage errors
  }
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function TeasePlayStudio() {
  const [searchParams, setSearchParams] = useSearchParams()
  const cleanMode = searchParams.get('clean') === '1'
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const inspCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const engineRef = useRef<TeaseWorkbench3D | null>(null)

  const [lang, setLang] = useState<Lang>('en')
  const [room, setRoom] = useState<RoomName>(() => {
    const r = searchParams.get('room') as RoomName | null
    return r && ROOM_OPTIONS.some(x => x.id === r) ? r : 'studio'
  })
  const [catalog, setCatalog] = useState<PlayCatalogIndex | null>(null)
  const [streams, setStreams] = useState<ContinualStreamsManifest | null>(null)
  const [activeSceneId, setActiveSceneId] = useState<string>(searchParams.get('scene') || 'sandbox/all_8_atoms')
  const [activeStreamId, setActiveStreamId] = useState<string | null>(searchParams.get('stream'))
  const [manifest, setManifest] = useState<UniverseSceneManifest | null>(null)
  const [stateTick, setStateTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

  const [badges, setBadges] = useState<ProjectedBadge[]>([])
  const [slotA, setSlotA] = useState<string | null>(null)
  const [slotB, setSlotB] = useState<string | null>(null)
  const [slotC, setSlotC] = useState<string | null>(null)
  const [verb, setVerb] = useState<Verb>('auto')

  const [turns, setTurns] = useState(0)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [solved, setSolved] = useState(false)
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null)
  const [history, setHistory] = useState<ActionHistoryItem[]>([])
  const [progress, setProgress] = useState<Record<string, ProgressEntry>>(() => readProgress())

  const [missionExpanded, setMissionExpanded] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [galleryTab, setGalleryTab] = useState<'all' | 'sandbox' | 'atom' | 'composite' | 'streams'>('all')
  const [atomFamily, setAtomFamily] = useState<string>('all')
  const [atomSign, setAtomSign] = useState<'all' | 'pos' | 'neg'>('all')
  const [kFilter, setKFilter] = useState<string>('all')
  const [subtypeFilter, setSubtypeFilter] = useState<'all' | 'craft_use' | 'reach_lash' | 'standard'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [visibleLimit, setVisibleLimit] = useState(48)
  const [selectedStreamIdx, setSelectedStreamIdx] = useState(0)

  const [guideOpen, setGuideOpen] = useState(false)
  const [guideTab, setGuideTab] = useState<'objects' | 'log' | 'solution'>('objects')
  const [hintRevealed, setHintRevealed] = useState(false)
  const [inspectNid, setInspectNid] = useState<string | null>(null)

  const sceneById = useMemo(() => {
    const m = new Map<string, CatalogSceneEntry>()
    if (catalog) for (const s of catalog.scenes) m.set(s.scene_id, s)
    return m
  }, [catalog])

  // Load full 773-table index + 8 continual streams manifest
  useEffect(() => {
    let alive = true
    void Promise.all([
      fetch(`${PLAY_BASE}/index.json`).then(r => r.json() as Promise<PlayCatalogIndex>),
      fetch(`${PLAY_BASE}/streams.json`).then(r => (r.ok ? (r.json() as Promise<ContinualStreamsManifest>) : { streams: [] })),
    ])
      .then(([idx, st]) => {
        if (!alive) return
        setCatalog(idx)
        setStreams(st)
        const requested = searchParams.get('scene')
        if (requested && idx.scenes.some(s => s.scene_id === requested)) {
          setActiveSceneId(requested)
        } else if (!idx.scenes.some(s => s.scene_id === activeSceneId)) {
          setActiveSceneId(idx.scenes[0]?.scene_id ?? 'sandbox/all_8_atoms')
        }
      })
      .catch(err => console.error('Failed to load TEASE catalog:', err))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleSelectNid = useCallback((nid: string) => {
    setSlotA(prevA => {
      if (prevA === nid) return null
      if (!prevA) return nid
      setSlotB(prevB => {
        if (prevB === nid) return null
        if (!prevB) return nid
        setSlotC(prevC => (prevC === nid ? null : nid))
        return prevB
      })
      return prevA
    })
  }, [])

  const handleSelectNidRef = useRef(handleSelectNid)
  handleSelectNidRef.current = handleSelectNid

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const engine = new TeaseWorkbench3D(canvas, {
      onBadgesUpdate: setBadges,
      onSelectObject: id => handleSelectNidRef.current(id),
      onInspectObject: id => setInspectNid(id),
      onStateChange: () => setStateTick(t => t + 1),
      onReady: () => setLoading(false),
    })
    engineRef.current = engine
    if (room !== 'studio') {
      void engine.setRoom(room)
    }
    return () => {
      engine.dispose()
      engineRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleRoomChange = useCallback((nextRoom: RoomName) => {
    setRoom(nextRoom)
    void engineRef.current?.setRoom(nextRoom)
  }, [])

  useEffect(() => {
    if (!catalog || !engineRef.current) return
    const entry = sceneById.get(activeSceneId) || catalog.scenes[0]
    if (!entry) return
    let alive = true
    setLoading(true)
    setSlotA(null)
    setSlotB(null)
    setSlotC(null)
    setVerb('auto')
    setTurns(0)
    setElapsedSec(0)
    setSolved(false)
    setFeedback(null)
    setHistory([])
    setHintRevealed(false)
    setInspectNid(null)
    setMissionExpanded(false)

    engineRef.current
      .loadScene(entry.slug)
      .then(man => {
        if (!alive) return
        setManifest(man)
        setLoading(false)
      })
      .catch(err => {
        console.error('Failed to load scene:', err)
        if (alive) setLoading(false)
      })
    return () => { alive = false }
  }, [catalog, sceneById, activeSceneId])

  useEffect(() => {
    if (loading || solved) return
    const id = window.setInterval(() => {
      if (!document.hidden) setElapsedSec(s => s + 1)
    }, 1000)
    return () => window.clearInterval(id)
  }, [loading, solved])

  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    if (inspectNid && inspCanvasRef.current) {
      engine.attachInspectorCanvas(inspCanvasRef.current)
      void engine.showInInspector(inspectNid)
    } else {
      void engine.showInInspector(null)
      engine.attachInspectorCanvas(null)
    }
  }, [inspectNid])

  const selectScene = useCallback(
    (sceneId: string, streamId: string | null = null) => {
      setActiveSceneId(sceneId)
      setActiveStreamId(streamId)
      const params: Record<string, string> = { scene: sceneId }
      if (streamId) params.stream = streamId
      setSearchParams(params, { replace: true })
      setGalleryOpen(false)
    },
    [setSearchParams],
  )

  const activeStreamContext = useMemo(() => {
    if (!activeStreamId || !streams) return null
    const st = streams.streams.find(s => s.stream_id === activeStreamId)
    if (!st) return null
    const flat = st.stages.flatMap(sg =>
      sg.table_ids.map((tid, idx) => ({
        stage: sg.stage,
        stageTitleEn: sg.title_en,
        stageTitleZh: sg.title_zh,
        tid,
        posInStage: idx + 1,
        stageLen: sg.table_ids.length,
      })),
    )
    const curIdx = flat.findIndex(item => item.tid === activeSceneId)
    return { stream: st, flat, curIdx }
  }, [activeStreamId, streams, activeSceneId])

  const recordOutcome = useCallback(
    (res: ActionFeedback, nextTurns: number) => {
      setFeedback(res)
      setHistory(prev => [
        {
          turn: nextTurns,
          verb: res.action,
          summary_en: res.text_en,
          summary_zh: res.text_zh,
          ok: res.ok,
          metricLabel: res.metricLabel,
        },
        ...prev,
      ])
      if (res.goalDone && manifest) {
        setSolved(true)
        const next = { ...progress, [manifest.scene_id]: { turns: nextTurns, seconds: elapsedSec } }
        setProgress(next)
        writeProgress(next)
      }
    },
    [elapsedSec, manifest, progress],
  )

  const handleRun = useCallback(async () => {
    const engine = engineRef.current
    if (!engine || busy || !slotA || !slotB) return
    setBusy(true)
    const nextTurns = turns + 1
    setTurns(nextTurns)
    const res = await engine.executeAction(verb, slotA, slotB, slotC)
    setBusy(false)
    setSlotA(null)
    setSlotB(null)
    setSlotC(null)
    recordOutcome(res, nextTurns)
  }, [busy, recordOutcome, slotA, slotB, slotC, turns, verb])

  const handleNone = useCallback(async () => {
    const engine = engineRef.current
    if (!engine || busy) return
    setBusy(true)
    const nextTurns = turns + 1
    setTurns(nextTurns)
    const res = await engine.executeNone()
    setBusy(false)
    recordOutcome(res, nextTurns)
  }, [busy, recordOutcome, turns])

  const handleReset = useCallback(() => {
    engineRef.current?.resetCurrentScene()
    setSlotA(null)
    setSlotB(null)
    setSlotC(null)
    setVerb('auto')
    setTurns(0)
    setElapsedSec(0)
    setSolved(false)
    setFeedback(null)
    setHistory([])
  }, [])

  const handlePlayPlanStep = useCallback(
    async (stepIdx: number) => {
      const engine = engineRef.current
      if (!engine || !manifest || busy) return
      const step = manifest.plan[stepIdx]
      if (!step) return
      const call = step.call ?? []
      if (step.atom === 'none' || call[0] === 'none') {
        await handleNone()
        return
      }
      const args = call.slice(1).map(letCode => engine.getNidByLetter(letCode)).filter(Boolean) as string[]
      if (args.length < 2) return
      setBusy(true)
      const nextTurns = turns + 1
      setTurns(nextTurns)
      const v = (['pound', 'pry', 'cut', 'heat', 'contain', 'poke', 'hook', 'tie'].includes(step.atom)
        ? step.atom
        : 'auto') as Verb
      const res = await engine.executeAction(v, args[0], args[1], args[2] ?? null)
      setBusy(false)
      recordOutcome(res, nextTurns)
    },
    [busy, handleNone, manifest, recordOutcome, turns],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (inspectNid) setInspectNid(null)
        else if (galleryOpen) setGalleryOpen(false)
        else if (guideOpen) setGuideOpen(false)
        else { setSlotA(null); setSlotB(null); setSlotC(null) }
      } else if (e.key === 'Enter' && slotA && slotB && !busy && !galleryOpen && !inspectNid) {
        void handleRun()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, galleryOpen, guideOpen, handleRun, inspectNid, slotA, slotB])

  const filteredScenes = useMemo(() => {
    if (!catalog) return []
    const q = searchQuery.trim().toLowerCase()
    return catalog.scenes.filter(s => {
      if (galleryTab === 'sandbox' && s.level !== 'sandbox') return false
      if (galleryTab === 'atom') {
        if (s.level !== 'atom') return false
        if (atomFamily !== 'all' && !s.atoms.includes(atomFamily)) return false
        if (atomSign === 'pos' && s.is_negative) return false
        if (atomSign === 'neg' && !s.is_negative) return false
      }
      if (galleryTab === 'composite') {
        if (s.level !== 'composite') return false
        if (kFilter !== 'all' && String(s.k) !== kFilter) return false
        if (subtypeFilter !== 'all' && s.subtype !== subtypeFilter) return false
      }
      if (q) {
        const hay = `${s.scene_id} ${s.title_en} ${s.title_zh} ${s.goal_en} ${s.atoms.join(' ')}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [atomFamily, atomSign, catalog, galleryTab, kFilter, subtypeFilter, searchQuery])

  useEffect(() => { setVisibleLimit(48) }, [galleryTab, atomFamily, atomSign, kFilter, subtypeFilter, searchQuery])

  const { prevSceneId, nextSceneId } = useMemo(() => {
    if (activeStreamContext && activeStreamContext.curIdx >= 0) {
      const f = activeStreamContext.flat
      const i = activeStreamContext.curIdx
      return {
        prevSceneId: f[(i - 1 + f.length) % f.length]?.tid ?? null,
        nextSceneId: f[(i + 1) % f.length]?.tid ?? null,
      }
    }
    if (!catalog || catalog.scenes.length === 0) return { prevSceneId: null, nextSceneId: null }
    const i = catalog.scenes.findIndex(s => s.scene_id === activeSceneId)
    const idx = i >= 0 ? i : 0
    return {
      prevSceneId: catalog.scenes[(idx - 1 + catalog.scenes.length) % catalog.scenes.length]?.scene_id ?? null,
      nextSceneId: catalog.scenes[(idx + 1) % catalog.scenes.length]?.scene_id ?? null,
    }
  }, [activeStreamContext, catalog, activeSceneId])

  const solvedCount = useMemo(() => {
    if (!catalog) return 0
    return catalog.scenes.filter(s => Boolean(progress[s.scene_id])).length
  }, [catalog, progress])

  const allEntities = useMemo(() => {
    void stateTick
    return engineRef.current?.getAllEntities() ?? []
  }, [manifest, stateTick])

  const entByNid = useMemo(() => {
    const m = new Map(allEntities.map(e => [e.nid, e]))
    return m
  }, [allEntities])

  const inspEnt = inspectNid ? entByNid.get(inspectNid) ?? null : null
  const slotAEnt = slotA ? entByNid.get(slotA) : null
  const slotBEnt = slotB ? entByNid.get(slotB) : null
  const slotCEnt = slotC ? entByNid.get(slotC) : null
  const inspectCandidateId = [slotC, slotB, slotA].find(id => id && id !== 'water') ?? null

  const effectiveAutoVerb: Verb | null = useMemo(() => {
    void stateTick
    if (verb !== 'auto' || !slotA || !slotB || !engineRef.current) return null
    return engineRef.current.resolveAutoVerb(slotA, slotB, slotC)
  }, [verb, slotA, slotB, slotC, stateTick])

  const needsSlotC = Boolean(
    slotCEnt ||
    verb === 'tie' ||
    (slotAEnt?.item?.specs.tie_N ?? 0) >= 18 ||
    slotB === 'water',
  )

  return (
    <div className="tp-root" data-busy={busy ? 'true' : undefined}>
      <canvas ref={canvasRef} className="tp-canvas" />

      {/* Projected 3D Object Badges */}
      {!cleanMode && (
        <div className="tp-badges" aria-hidden={galleryOpen || Boolean(inspectNid)}>
          {badges.map(b => {
            if (!b.visible) return null
            const role =
              b.nid === slotA ? 'slot-a' : b.nid === slotB ? 'slot-b' : b.nid === slotC ? 'slot-c' : ''
            const name = lang === 'en' ? b.label_en : b.label_zh
            return (
              <div
                key={b.nid}
                className={`tp-badge ${role}`}
                style={{ transform: `translate(${Math.round(b.x)}px, ${Math.round(b.y)}px) translate(-50%, -100%)` }}
              >
                <button
                  type="button"
                  className="tp-badge-main"
                  title={name}
                  onClick={() => handleSelectNid(b.nid)}
                  onDoubleClick={() => b.kind !== 'water' && setInspectNid(b.nid)}
                >
                  <span className="tp-badge-letter">{b.letter}</span>
                  {b.hostsCount > 0 && !b.unlocked && <span className="tp-badge-dot" aria-label="Sealed container" />}
                </button>
                {b.kind !== 'water' && (
                  <button
                    type="button"
                    className="tp-badge-inspect"
                    title={lang === 'en' ? `Inspect ${b.label_en} (360°)` : `360° 检视 ${b.label_zh}`}
                    aria-label={`Inspect ${b.label_en}`}
                    onClick={() => setInspectNid(b.nid)}
                  >
                    <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
                      <circle cx="7" cy="7" r="5" />
                      <path d="M11 11l3.5 3.5" strokeLinecap="round" />
                    </svg>
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Non-Overlapping Responsive Flex-Column HUD Shell */}
      {!cleanMode && (
        <div className="tp-hud">
          {/* Row 1: Compact Single-Row Top Bar */}
          <header className="tp-top">
            <div className="tp-top-left">
              <Link to="/blog/tease/" className="tp-pill tp-back" aria-label="Back to TEASE overview">
                <span aria-hidden="true">←</span>
                <span className="tp-hide-xs">TEASE</span>
              </Link>
              <button type="button" className="tp-pill tp-gallery-btn" onClick={() => setGalleryOpen(true)}>
                <span>{lang === 'en' ? 'Tables' : '题库'}</span>
                <span className="tp-count">
                  {solvedCount}/{catalog?.playable_count ?? 773}
                </span>
              </button>
              <button
                type="button"
                className="tp-pill tp-hide-sm"
                data-active={Boolean(activeStreamId) || undefined}
                onClick={() => { setGalleryTab('streams'); setGalleryOpen(true) }}
              >
                {activeStreamContext
                  ? `${lang === 'en' ? activeStreamContext.stream.title_en : activeStreamContext.stream.title_zh} · S${activeStreamContext.flat[activeStreamContext.curIdx]?.stage ?? 1}/8`
                  : lang === 'en'
                    ? 'Streams (8×8)'
                    : '持续流 (8×8)'}
              </button>
              <span className="tp-dev-tag tp-hide-lg" title="TEASE is under active development">
                <span className="tp-dev-dot" />
                {lang === 'en'
                  ? `Under Development · ${catalog?.distinct_objects ?? 854} Cycles Objects`
                  : `开发中 · ${catalog?.distinct_objects ?? 854} 件真实资产`}
              </span>
            </div>

            <div className="tp-top-right">
              <select
                className="tp-room-select tp-hide-sm"
                aria-label="Blender Cycles HDRI lighting room"
                value={room}
                onChange={e => handleRoomChange(e.target.value as RoomName)}
              >
                {ROOM_OPTIONS.map(r => (
                  <option key={r.id} value={r.id}>
                    {lang === 'en' ? `HDRI: ${r.en}` : `光照: ${r.zh}`}
                  </option>
                ))}
              </select>

              <div className="tp-nav-arrows tp-hide-sm">
                <button
                  type="button"
                  aria-label="Previous table"
                  disabled={!prevSceneId}
                  onClick={() => prevSceneId && selectScene(prevSceneId, activeStreamId)}
                >
                  ‹
                </button>
                <button
                  type="button"
                  aria-label="Next table"
                  disabled={!nextSceneId}
                  onClick={() => nextSceneId && selectScene(nextSceneId, activeStreamId)}
                >
                  ›
                </button>
              </div>
              <div className="tp-metric tp-hide-sm">
                <span>{lang === 'en' ? 'Steps' : '步'}</span>
                <strong>{turns}</strong>
                <span className="tp-metric-sep">·</span>
                <strong>{formatClock(elapsedSec)}</strong>
              </div>
              <div className="tp-cam-group tp-hide-md" role="group" aria-label="Camera presets">
                <button type="button" onClick={() => engineRef.current?.setCameraPreset('default')}>3/4</button>
                <button type="button" onClick={() => engineRef.current?.setCameraPreset('top')}>
                  {lang === 'en' ? 'Top' : '俯视'}
                </button>
                <button type="button" onClick={() => engineRef.current?.setCameraPreset('front')}>
                  {lang === 'en' ? 'Front' : '正视'}
                </button>
              </div>
              <button type="button" className="tp-pill tp-hide-sm" onClick={handleReset}>
                {lang === 'en' ? 'Reset' : '重置'}
              </button>
              <button
                type="button"
                className="tp-pill"
                data-active={guideOpen || undefined}
                onClick={() => setGuideOpen(v => !v)}
              >
                {lang === 'en' ? 'Guide' : '指南'}
              </button>
              <button
                type="button"
                className="tp-pill tp-lang"
                onClick={() => setLang(l => (l === 'en' ? 'zh' : 'en'))}
              >
                {lang === 'en' ? '中文' : 'EN'}
              </button>
            </div>
          </header>

          {/* Row 2: Mission Card */}
          {manifest && (
            <section
              className="tp-mission"
              data-expanded={missionExpanded || undefined}
              aria-label="Current task"
            >
              <div className="tp-mission-head" onClick={() => setMissionExpanded(v => !v)}>
                <div className="tp-mission-meta">
                  <span className="tp-scene-id">{manifest.scene_id}</span>
                  <span className="tp-scene-title">{lang === 'en' ? manifest.title_en : manifest.title_zh}</span>
                  {manifest.hand_max_z <= 0.48 && (
                    <span className="tp-chip tp-chip-cyan">
                      ≤ {Math.round(manifest.hand_max_z * 100)} cm
                    </span>
                  )}
                  {manifest.k > 1 && <span className="tp-chip">k={manifest.k}</span>}
                  {manifest.is_negative && <span className="tp-chip tp-chip-amber">None()?</span>}
                </div>
                <button
                  type="button"
                  className="tp-mission-toggle tp-show-sm"
                  aria-label={missionExpanded ? 'Collapse details' : 'Expand details'}
                >
                  {missionExpanded ? '▴' : '▾'}
                </button>
              </div>
              <p className="tp-mission-goal">{manifest.goal_en}</p>
              {missionExpanded && (
                <div className="tp-mission-mobile-tools tp-show-sm">
                  <select
                    className="tp-mobile-room-select"
                    aria-label="HDRI room"
                    value={room}
                    onChange={e => handleRoomChange(e.target.value as RoomName)}
                  >
                    {ROOM_OPTIONS.map(r => (
                      <option key={r.id} value={r.id}>
                        {lang === 'en' ? `HDRI: ${r.en}` : `光照: ${r.zh}`}
                      </option>
                    ))}
                  </select>
                  <button type="button" onClick={() => engineRef.current?.setCameraPreset('default')}>3/4</button>
                  <button type="button" onClick={() => engineRef.current?.setCameraPreset('top')}>
                    {lang === 'en' ? 'Top' : '俯视'}
                  </button>
                  <button type="button" onClick={handleReset}>{lang === 'en' ? 'Reset' : '重置'}</button>
                  {nextSceneId && (
                    <button type="button" onClick={() => selectScene(nextSceneId, activeStreamId)}>
                      {lang === 'en' ? 'Next →' : '下一题 →'}
                    </button>
                  )}
                </div>
              )}
              <p className="tp-mission-tip tp-hide-sm">
                {lang === 'en'
                  ? 'Tap Tool A → Target B (3 slots for Tie / Water) · Click 360° or double-click any object to inspect · Drag to orbit.'
                  : '单击选工具 A → 目标 B（捆绑或水槽可选 3 槽）· 点 360° 或双击检视真实材质 · 拖拽旋转视角。'}
              </p>
            </section>
          )}

          <div className="tp-stage-spacer" />

          {/* Bottom Stack: Solved Card + Telemetry Toast + Action Dock */}
          <div className="tp-bottom-stack">
            {solved && (
              <div className="tp-solved-card" role="status">
                <div className="tp-solved-copy">
                  <strong>{lang === 'en' ? 'Table solved!' : '挑战成功！'}</strong>
                  <span>
                    {lang === 'en'
                      ? `${turns} ${turns === 1 ? 'step' : 'steps'} · ${formatClock(elapsedSec)}`
                      : `${turns} 步完成 · ${formatClock(elapsedSec)}`}
                  </span>
                </div>
                <div className="tp-solved-actions">
                  <button type="button" className="tp-btn-ghost" onClick={handleReset}>
                    {lang === 'en' ? 'Replay' : '重玩'}
                  </button>
                  {nextSceneId && (
                    <button
                      type="button"
                      className="tp-btn-primary"
                      onClick={() => selectScene(nextSceneId, activeStreamId)}
                    >
                      {activeStreamContext
                        ? lang === 'en'
                          ? 'Next Stage →'
                          : '下一关 →'
                        : lang === 'en'
                          ? 'Next Table →'
                          : '下一题 →'}
                    </button>
                  )}
                </div>
              </div>
            )}

            {feedback && (
              <div className={`tp-toast ${feedback.ok ? 'is-ok' : 'is-fail'}`} role="status">
                <span className="tp-toast-dot" />
                <span className="tp-toast-text">{lang === 'en' ? feedback.text_en : feedback.text_zh}</span>
                {feedback.metricLabel && <span className="tp-toast-metric">{feedback.metricLabel}</span>}
              </div>
            )}

            <div className="tp-dock">
              <div className="tp-dock-slots">
                <div className="tp-slot" data-filled={Boolean(slotAEnt) || undefined} data-role="a">
                  <span className="tp-slot-k">A</span>
                  <span className="tp-slot-v">
                    {slotAEnt
                      ? `${slotAEnt.letter} · ${lang === 'en' ? slotAEnt.en : slotAEnt.zh}`
                      : lang === 'en'
                        ? 'Tool'
                        : '工具 A'}
                  </span>
                </div>
                <span className="tp-arrow">→</span>
                <div className="tp-slot" data-filled={Boolean(slotBEnt) || undefined} data-role="b">
                  <span className="tp-slot-k">B</span>
                  <span className="tp-slot-v">
                    {slotBEnt
                      ? `${slotBEnt.letter} · ${lang === 'en' ? slotBEnt.en : slotBEnt.zh}`
                      : lang === 'en'
                        ? 'Target'
                        : '目标 B'}
                  </span>
                </div>
                {needsSlotC && (
                  <>
                    <span className="tp-arrow">+</span>
                    <div className="tp-slot" data-filled={Boolean(slotCEnt) || undefined} data-role="c">
                      <span className="tp-slot-k">C</span>
                      <span className="tp-slot-v">
                        {slotCEnt
                          ? `${slotCEnt.letter} · ${lang === 'en' ? slotCEnt.en : slotCEnt.zh}`
                          : slotB === 'water'
                            ? lang === 'en'
                              ? 'Receiver'
                              : '目标槽'
                            : lang === 'en'
                              ? 'Rod'
                              : '延长杆'}
                      </span>
                    </div>
                  </>
                )}
                {inspectCandidateId && (
                  <button
                    type="button"
                    className="tp-btn-360"
                    title={lang === 'en' ? 'Inspect selected object in 360°' : '360° 检视选中物体'}
                    onClick={() => setInspectNid(inspectCandidateId)}
                  >
                    360°
                  </button>
                )}
                {(slotA || slotB || slotC) && (
                  <button
                    type="button"
                    className="tp-btn-clear"
                    aria-label="Clear selection"
                    onClick={() => { setSlotA(null); setSlotB(null); setSlotC(null) }}
                  >
                    ×
                  </button>
                )}
              </div>

              <div className="tp-dock-actions">
                <select
                  className="tp-verb-select"
                  value={verb}
                  aria-label="Action verb"
                  onChange={e => setVerb(e.target.value as Verb)}
                >
                  {ALL_VERBS.map(v => (
                    <option key={v} value={v}>
                      {v === 'auto' && effectiveAutoVerb
                        ? `${VERB_LABELS.auto[lang]} (${VERB_LABELS[effectiveAutoVerb][lang]})`
                        : VERB_LABELS[v][lang]}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  className="tp-btn-primary tp-exec-btn"
                  disabled={!slotA || !slotB || busy}
                  onClick={() => void handleRun()}
                >
                  {busy ? (lang === 'en' ? 'Running…' : '执行中…') : lang === 'en' ? 'Execute' : '执行'}
                </button>

                <button
                  type="button"
                  className="tp-btn-none"
                  disabled={busy}
                  title={lang === 'en' ? 'Declare that no valid physical solution exists on this table' : '判定本桌面不存在有效物理解法'}
                  onClick={() => void handleNone()}
                >
                  {lang === 'en' ? 'None()' : '无解'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Guide, Objects, Action Log & Spoiler-Guarded Solution Drawer */}
      {guideOpen && manifest && (
        <div className="tp-sheet-backdrop" onClick={() => setGuideOpen(false)}>
          <aside className="tp-drawer" aria-label="Guide and objects" onClick={e => e.stopPropagation()}>
            <div className="tp-drawer-head">
              <div className="tp-drawer-tabs" role="tablist">
                <button type="button" data-active={guideTab === 'objects' || undefined} onClick={() => setGuideTab('objects')}>
                  {lang === 'en' ? `Objects (${allEntities.length})` : `物体 (${allEntities.length})`}
                </button>
                <button type="button" data-active={guideTab === 'log' || undefined} onClick={() => setGuideTab('log')}>
                  {lang === 'en' ? `Log (${history.length})` : `记录 (${history.length})`}
                </button>
                <button type="button" data-active={guideTab === 'solution' || undefined} onClick={() => setGuideTab('solution')}>
                  {lang === 'en' ? 'Solution' : '解法'}
                </button>
              </div>
              <button type="button" className="tp-modal-close" onClick={() => setGuideOpen(false)}>×</button>
            </div>
            <div className="tp-drawer-body">
              {guideTab === 'objects' && (
                <ul className="tp-obj-list">
                  {allEntities.map(e => (
                    <li key={e.nid} className="tp-obj-item">
                      <button
                        type="button"
                        className="tp-obj-row"
                        onClick={() => { handleSelectNid(e.nid); setGuideOpen(false) }}
                      >
                        <span className="tp-obj-let">{e.letter}</span>
                        <span className="tp-obj-name">{lang === 'en' ? e.en : e.zh}</span>
                        {e.kind === 'place' && (
                          <span className="tp-obj-tag">{e.unlocked ? (lang === 'en' ? 'Open' : '已开') : (lang === 'en' ? 'Mechanism' : '机关')}</span>
                        )}
                        {e.item && !e.unlocked && (
                          <span className="tp-obj-tag">{e.item.crafted_from ? (lang === 'en' ? 'Craft' : '待造') : (lang === 'en' ? 'Inside' : '内置')}</span>
                        )}
                      </button>
                      {e.kind !== 'water' && (
                        <button
                          type="button"
                          className="tp-obj-insp-btn"
                          onClick={() => { setGuideOpen(false); setInspectNid(e.nid) }}
                        >
                          360°
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {guideTab === 'log' &&
                (history.length === 0 ? (
                  <p className="tp-empty-note">
                    {lang === 'en' ? 'No actions taken yet on this table.' : '本局尚未执行物理动作。'}
                  </p>
                ) : (
                  <ol className="tp-log-list">
                    {history.map(item => (
                      <li key={item.turn} className={item.ok ? 'is-ok' : 'is-fail'}>
                        <div className="tp-log-top">
                          <span>#{item.turn} · {item.verb}</span>
                          {item.metricLabel && <span>{item.metricLabel}</span>}
                        </div>
                        <p>{lang === 'en' ? item.summary_en : item.summary_zh}</p>
                      </li>
                    ))}
                  </ol>
                ))}

              {guideTab === 'solution' && (
                <div className="tp-drawer-sec">
                  {!hintRevealed ? (
                    <button type="button" className="tp-reveal-btn" onClick={() => setHintRevealed(true)}>
                      {lang === 'en' ? 'Reveal Verified Steps (Spoiler)' : '展开验证参考解法（防剧透）'}
                    </button>
                  ) : (
                    <ol className="tp-step-list">
                      {manifest.plan.length === 0 ? (
                        <li className="tp-step-empty">
                          {manifest.is_negative
                            ? lang === 'en'
                              ? 'Unsolvable table — tap None() to pass.'
                              : '无解题 — 点击“无解”即可通关。'
                            : lang === 'en'
                              ? 'Open-ended physics sandbox — experiment freely!'
                              : '自由物理沙盒 — 随意组合交互测试！'}
                        </li>
                      ) : (
                        manifest.plan.map((st, idx) => {
                          const callStr = st.call?.length
                            ? `${st.call[0]}(${st.call.slice(1).join(', ')})`
                            : st.atom
                          return (
                            <li key={idx} className="tp-step-row">
                              <span>
                                <strong>{st.atom}</strong> · <code>{callStr}</code>
                                {st.tool_oid ? ` (${st.tool_oid.replace(/_/g, ' ')})` : ''}
                              </span>
                              <button
                                type="button"
                                className="tp-step-play"
                                disabled={busy}
                                onClick={() => { setGuideOpen(false); void handlePlayPlanStep(idx) }}
                              >
                                {lang === 'en' ? 'Run' : '演示'}
                              </button>
                            </li>
                          )
                        })
                      )}
                    </ol>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* 360° Dark-Studio Object Inspector Modal / Bottom Sheet */}
      {inspEnt && (
        <div className="tp-modal-bg" onClick={() => setInspectNid(null)}>
          <div className="tp-insp-card" onClick={e => e.stopPropagation()}>
            <div className="tp-insp-head">
              <div>
                <span className="tp-insp-letter">{inspEnt.letter}</span>
                <strong>{lang === 'en' ? inspEnt.en : inspEnt.zh}</strong>
              </div>
              <button type="button" className="tp-modal-close" onClick={() => setInspectNid(null)}>×</button>
            </div>
            <div className="tp-insp-stage">
              <canvas ref={inspCanvasRef} className="tp-insp-canvas" />
              <span className="tp-insp-hint">
                {lang === 'en' ? 'Drag to rotate 360° · Pinch or scroll to zoom' : '单指拖拽 360° 旋转 · 双指缩放'}
              </span>
            </div>
            {inspEnt.hosts.length > 0 && (
              <div className="tp-insp-hosts">
                {inspEnt.unlocked ? (
                  <>
                    <span>{lang === 'en' ? 'Released contents:' : '已释放物品：'}</span>
                    {inspEnt.hosts.map(h => (
                      <button key={h.nid} type="button" className="tp-chip-btn" onClick={() => setInspectNid(h.nid)}>
                        [{h.letter}] {lang === 'en' ? h.en : h.zh}
                      </button>
                    ))}
                  </>
                ) : (
                  <span className="tp-insp-locked">
                    {lang === 'en'
                      ? 'Sealed mechanism — solve it on the workbench to release what is inside.'
                      : '封闭机关 — 请在工作台上解开机关后再取出内部物体。'}
                  </span>
                )}
              </div>
            )}
            <div className="tp-insp-specs">
              {inspEnt.item && (
                <>
                  <div>
                    <span>{lang === 'en' ? 'Mass' : '质量'}</span>
                    <strong>{inspEnt.item.mass_kg.toFixed(2)} kg</strong>
                  </div>
                  <div>
                    <span>{lang === 'en' ? 'Size' : '尺寸'}</span>
                    <strong>{Math.round(Math.max(...inspEnt.item.size_m) * 100)} cm</strong>
                  </div>
                  <div>
                    <span>{lang === 'en' ? 'Material' : '材质'}</span>
                    <strong>{inspEnt.item.mat.replace(/_/g, ' ')}</strong>
                  </div>
                  {inspEnt.item.specs.heat_C !== null && (
                    <div>
                      <span>{lang === 'en' ? 'Temp' : '温度'}</span>
                      <strong>{Math.round(inspEnt.item.specs.heat_C)} °C</strong>
                    </div>
                  )}
                  {inspEnt.item.specs.watertight !== null && (
                    <div>
                      <span>{lang === 'en' ? 'Watertight' : '盛水'}</span>
                      <strong>
                        {inspEnt.item.specs.watertight
                          ? `${lang === 'en' ? 'Yes' : '不漏水'}${inspEnt.item.specs.vol_ml ? ` (${Math.round(inspEnt.item.specs.vol_ml)} mL)` : ''}`
                          : lang === 'en'
                            ? 'Leaks'
                            : '漏水'}
                      </strong>
                    </div>
                  )}
                  {inspEnt.item.specs.pry_Nm !== null && (
                    <div>
                      <span>{lang === 'en' ? 'Rigidity' : '刚度'}</span>
                      <strong>{inspEnt.item.specs.pry_Nm.toFixed(1)} N·m</strong>
                    </div>
                  )}
                </>
              )}
              {inspEnt.place && (
                <>
                  <div>
                    <span>{lang === 'en' ? 'Kind' : '类型'}</span>
                    <strong>{inspEnt.place.kind.replace(/_/g, ' ')}</strong>
                  </div>
                  <div>
                    <span>{lang === 'en' ? 'State' : '状态'}</span>
                    <strong>{inspEnt.unlocked ? (lang === 'en' ? 'Opened (.after)' : '已打开') : (lang === 'en' ? 'Sealed (.before)' : '封闭中')}</strong>
                  </div>
                  {inspEnt.place.hand_max_z !== null && (
                    <div>
                      <span>{lang === 'en' ? 'Ceiling' : '限高'}</span>
                      <strong>{Math.round(inspEnt.place.hand_max_z * 100)} cm</strong>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Complete 773-Table + 8 Continual Streams Gallery Modal / Bottom Sheet */}
      {galleryOpen && catalog && (
        <div className="tp-modal-bg" onClick={() => setGalleryOpen(false)}>
          <div className="tp-gallery-card" onClick={e => e.stopPropagation()}>
            <div className="tp-gallery-head">
              <div>
                <h2>{lang === 'en' ? 'TEASE Full-Universe Benchmark Suite' : 'TEASE 完整交互题库'}</h2>
                <p>
                  {lang === 'en'
                    ? `${catalog.playable_count} playable 3D tables · ${catalog.distinct_objects} distinct real Blender Cycles objects (${catalog.distinct_items} tools + ${catalog.distinct_places} sculpted mechanisms) · ${solvedCount} solved`
                    : `全部 ${catalog.playable_count} 道可玩 3D 题目 · ${catalog.distinct_objects} 件真实 Blender Cycles 物体（${catalog.distinct_items} 工具 + ${catalog.distinct_places} 精雕机关）· 已完成 ${solvedCount} 题`}
                </p>
              </div>
              <button type="button" className="tp-modal-close" onClick={() => setGalleryOpen(false)}>×</button>
            </div>

            <div className="tp-gallery-tabs">
              {([
                ['all', lang === 'en' ? `All (${catalog.playable_count})` : `全部 (${catalog.playable_count})`],
                ['sandbox', lang === 'en' ? 'Sandboxes (3)' : '沙盒 (3)'],
                ['atom', lang === 'en' ? 'Atoms (240)' : '配对原子 (240)'],
                ['composite', lang === 'en' ? 'Chains k=2..8 (210)' : '因果链 (210)'],
                ['streams', lang === 'en' ? 'Streams (8×8 · 320)' : '持续流 (8×8 · 320)'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  data-active={galleryTab === key || undefined}
                  onClick={() => setGalleryTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {galleryTab !== 'streams' ? (
              <>
                <div className="tp-gallery-filters">
                  <input
                    type="search"
                    className="tp-search"
                    placeholder={lang === 'en' ? 'Search 773 tables by ID, atom, craft, reach, or goal…' : '搜索 773 道题（如 k8、contain、craft、reach、无解）…'}
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                  />
                  {galleryTab === 'atom' && (
                    <div className="tp-subchips">
                      {ATOM_FAMILIES.map(f => (
                        <button
                          key={f.id}
                          type="button"
                          data-active={atomFamily === f.id || undefined}
                          onClick={() => setAtomFamily(f.id)}
                        >
                          {lang === 'en' ? f.en : f.zh}
                        </button>
                      ))}
                      <span className="tp-subchips-sep" />
                      {([
                        ['all', lang === 'en' ? 'Both' : '正+无解'],
                        ['pos', lang === 'en' ? 'Solvable (_S)' : '可解 (_S)'],
                        ['neg', lang === 'en' ? 'None (_N)' : '无解 (_N)'],
                      ] as const).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          data-active={atomSign === k || undefined}
                          onClick={() => setAtomSign(k)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  )}
                  {galleryTab === 'composite' && (
                    <div className="tp-subchips">
                      {K_FILTERS.map(k => (
                        <button
                          key={k}
                          type="button"
                          data-active={kFilter === k || undefined}
                          onClick={() => setKFilter(k)}
                        >
                          {k === 'all' ? (lang === 'en' ? 'All k' : '全部 k') : `k = ${k}`}
                        </button>
                      ))}
                      <span className="tp-subchips-sep" />
                      {([
                        ['all', lang === 'en' ? 'All types' : '全类型'],
                        ['craft_use', lang === 'en' ? 'Craft-Use' : '造具'],
                        ['reach_lash', lang === 'en' ? '42 cm Reach' : '限高捆绑'],
                        ['standard', lang === 'en' ? 'Standard' : '标准链'],
                      ] as const).map(([st, lbl]) => (
                        <button
                          key={st}
                          type="button"
                          data-active={subtypeFilter === st || undefined}
                          onClick={() => setSubtypeFilter(st)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="tp-gallery-grid">
                  {filteredScenes.slice(0, visibleLimit).map(sc => {
                    const isCur = sc.scene_id === activeSceneId
                    const done = progress[sc.scene_id]
                    return (
                      <button
                        key={sc.scene_id}
                        type="button"
                        className="tp-scene-card"
                        data-current={isCur || undefined}
                        data-done={Boolean(done) || undefined}
                        onClick={() => selectScene(sc.scene_id, null)}
                      >
                        <div className="tp-sc-top">
                          <span className="tp-sc-id">{sc.scene_id}</span>
                          <span className="tp-sc-badges">
                            {sc.is_negative && <span className="tp-tag-neg">None()</span>}
                            {sc.k > 1 && <span className="tp-tag-k">k={sc.k}</span>}
                            {done && <span className="tp-tag-done">✓</span>}
                          </span>
                        </div>
                        <div className="tp-sc-title">{lang === 'en' ? sc.title_en : sc.title_zh}</div>
                        <div className="tp-sc-goal">{sc.goal_en}</div>
                      </button>
                    )
                  })}
                  {filteredScenes.length > visibleLimit && (
                    <button
                      type="button"
                      className="tp-load-more"
                      onClick={() => setVisibleLimit(v => v + 60)}
                    >
                      {lang === 'en'
                        ? `Show more (${filteredScenes.length - visibleLimit} remaining)`
                        : `加载更多（剩余 ${filteredScenes.length - visibleLimit} 题）`}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="tp-streams-view">
                <div className="tp-subchips">
                  {(streams?.streams ?? []).map((st, idx) => (
                    <button
                      key={st.stream_id}
                      type="button"
                      data-active={selectedStreamIdx === idx || undefined}
                      onClick={() => setSelectedStreamIdx(idx)}
                    >
                      {lang === 'en' ? st.title_en : st.title_zh}
                    </button>
                  ))}
                </div>
                {streams?.streams[selectedStreamIdx] && (
                  <div className="tp-stages-list">
                    {streams.streams[selectedStreamIdx].stages.map(sg => {
                      const stId = streams.streams[selectedStreamIdx].stream_id
                      const doneInStage = sg.table_ids.filter(id => Boolean(progress[id])).length
                      return (
                        <div key={sg.stage} className="tp-stage-card">
                          <div className="tp-stage-head">
                            <strong>{lang === 'en' ? sg.title_en : sg.title_zh}</strong>
                            <span>{doneInStage}/{sg.table_ids.length}</span>
                          </div>
                          <div className="tp-stage-tables">
                            {sg.table_ids.map(tid => {
                              const info = sceneById.get(tid)
                              const done = Boolean(progress[tid])
                              return (
                                <button
                                  key={tid}
                                  type="button"
                                  className="tp-stage-pill"
                                  data-current={tid === activeSceneId || undefined}
                                  data-done={done || undefined}
                                  onClick={() => selectScene(tid, stId)}
                                >
                                  <span>{tid}</span>
                                  {info?.is_negative && <em>None</em>}
                                  {done && <b>✓</b>}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Loading Overlay */}
      {loading && (
        <div className="tp-loader">
          <div className="tp-spinner" />
          <span>
            {lang === 'en'
              ? 'Loading lossless Blender Cycles GLBs & studio HDRI lighting…'
              : '正在加载高清 Blender Cycles 模型与 HDRI 光照…'}
          </span>
        </div>
      )}
    </div>
  )
}
