import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { TeaseWorkbench3D } from './engine3d'
import { PLAY_BASE } from './qmesh'
import type {
  ActionFeedback,
  ActionHistoryItem,
  AssemblyMeta,
  CatalogSceneEntry,
  ContinualStreamsManifest,
  Lang,
  PlayCatalogIndex,
  PlaySceneManifest,
  ProjectedBadge,
  RoomName,
  Verb,
} from './types'
import './tease-play.css'

const PROGRESS_KEY = 'tease_v3_web_progress_v1'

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
  { id: 'cut_strap', en: 'Cut', zh: '切割' },
  { id: 'heat', en: 'Heat', zh: '加热' },
  { id: 'contain', en: 'Contain', zh: '盛水' },
  { id: 'poke_direct', en: 'Poke', zh: '戳出' },
  { id: 'hook_low', en: 'Hook', zh: '勾取' },
  { id: 'tie_hook_high', en: 'Tie & Reach', zh: '捆绑延长' },
] as const

const K_FILTERS = ['all', '2', '3', '4', '5', '6', '7', '8'] as const

const TOPO_LABELS: Record<string, { en: string; zh: string }> = {
  fork_join_lash: { en: 'Fork-Join', zh: '多分支汇聚' },
  mid_pipe_unlock: { en: 'Pipe-Unlock', zh: '管内出工具' },
  mid_high_drop: { en: 'High-Drop', zh: '高架落工具' },
  compound_double_lock: { en: 'Double-Lock', zh: '双锁机关' },
  multi_goal_parallel: { en: 'Dual-Goal', zh: '双目标并行' },
  linear_chain: { en: 'Chain', zh: '嵌套链' },
}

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
  const [camPreset, setCamPreset] = useState<'default' | 'top' | 'front'>('default')
  const [room, setRoom] = useState<RoomName>(() => {
    const r = searchParams.get('room') as RoomName | null
    return r && ROOM_OPTIONS.some(o => o.id === r) ? r : 'studio'
  })
  const [catalog, setCatalog] = useState<PlayCatalogIndex | null>(null)
  const [streams, setStreams] = useState<ContinualStreamsManifest | null>(null)
  const [activeSceneId, setActiveSceneId] = useState<string>(searchParams.get('scene') || 'atom/contain/00_S')
  const [activeStreamId, setActiveStreamId] = useState<string | null>(searchParams.get('stream'))
  const [manifest, setManifest] = useState<PlaySceneManifest | null>(null)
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
  const [searchQuery, setSearchQuery] = useState('')
  const [visibleLimit, setVisibleLimit] = useState(48)
  const [selectedStreamIdx, setSelectedStreamIdx] = useState(0)

  const [guideOpen, setGuideOpen] = useState(false)
  const [guideTab, setGuideTab] = useState<'objects' | 'log' | 'solution'>('objects')
  const [hintRevealed, setHintRevealed] = useState(false)
  const [inspectAsmId, setInspectAsmId] = useState<string | null>(null)

  const asmById = useMemo(() => {
    const m = new Map<string, AssemblyMeta>()
    if (manifest) for (const a of manifest.assemblies) m.set(a.asm_id, a)
    return m
  }, [manifest])

  const sceneById = useMemo(() => {
    const m = new Map<string, CatalogSceneEntry>()
    if (catalog) for (const s of catalog.scenes) m.set(s.scene_id, s)
    return m
  }, [catalog])

  // Load full 455-table index + 8 continual streams manifest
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
          setActiveSceneId(idx.scenes[0]?.scene_id ?? 'atom/contain/00_S')
        }
      })
      .catch(err => console.error('Failed to load TEASE catalog:', err))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleSelectAsm = useCallback((asmId: string) => {
    setSlotA(prevA => {
      if (prevA === asmId) return null
      if (!prevA) return asmId
      setSlotB(prevB => {
        if (prevB === asmId) return null
        if (!prevB) return asmId
        setSlotC(prevC => (prevC === asmId ? null : asmId))
        return prevB
      })
      return prevA
    })
  }, [])

  const handleSelectAsmRef = useRef(handleSelectAsm)
  handleSelectAsmRef.current = handleSelectAsm

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const engine = new TeaseWorkbench3D(canvas, {
      onBadgesUpdate: setBadges,
      onSelectObject: id => handleSelectAsmRef.current(id),
      onInspectObject: id => setInspectAsmId(id),
      onReady: () => setLoading(false),
    })
    engineRef.current = engine
    if (cleanMode) {
      ;(window as unknown as Record<string, unknown>).__TEASE_THUMB__ = {
        load: (slug: string) => engine.loadScene(slug),
        setRoom: (r: RoomName) => engine.setRoom(r),
        snap: (q = 0.82) => engine.captureThumbnailWebP(q),
      }
    }
    if (room !== 'studio') void engine.setRoom(room)
    return () => {
      if (cleanMode) {
        delete (window as unknown as Record<string, unknown>).__TEASE_THUMB__
      }
      engine.dispose()
      engineRef.current = null
    }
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
    setInspectAsmId(null)
    setMissionExpanded(false)

    engineRef.current
      .loadScene(entry.slug)
      .then(man => {
        if (!alive) return
        setManifest(man)
        if (!cleanMode && man.room) {
          setRoom(man.room)
          void engineRef.current?.setRoom(man.room)
        }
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
    if (inspectAsmId && inspCanvasRef.current) {
      engine.attachInspectorCanvas(inspCanvasRef.current)
      void engine.showInInspector(inspectAsmId)
    } else {
      void engine.showInInspector(null)
      engine.attachInspectorCanvas(null)
    }
  }, [inspectAsmId])

  const selectScene = useCallback((sceneId: string, streamId: string | null = null) => {
    setActiveSceneId(sceneId)
    setActiveStreamId(streamId)
    const params: Record<string, string> = { scene: sceneId }
    if (streamId) params.stream = streamId
    setSearchParams(params, { replace: true })
    setGalleryOpen(false)
  }, [setSearchParams])

  // Active continual stream context (if user launched from Continual Streams tab)
  const activeStreamContext = useMemo(() => {
    if (!activeStreamId || !streams) return null
    const st = streams.streams.find(s => s.stream_id === activeStreamId)
    if (!st) return null
    const flat = st.stages.flatMap(sg => sg.table_ids.map((tid, idx) => ({ stage: sg.stage, stageTitleEn: sg.title_en, stageTitleZh: sg.title_zh, tid, posInStage: idx + 1, stageLen: sg.table_ids.length })))
    const curIdx = flat.findIndex(item => item.tid === activeSceneId)
    return { stream: st, flat, curIdx }
  }, [activeStreamId, streams, activeSceneId])

  const recordOutcome = useCallback((res: ActionFeedback, nextTurns: number) => {
    setFeedback(res)
    setHistory(prev => [
      {
        turn: nextTurns,
        verb: res.action,
        summary_en: res.text_en,
        summary_zh: res.text_zh,
        ok: res.ok,
        impulseNs: res.impulseNs,
        torqueNm: res.torqueNm,
        tempC: res.tempC,
      },
      ...prev,
    ])
    if (res.goalDone && manifest) {
      setSolved(true)
      const next = { ...progress, [manifest.scene_id]: { turns: nextTurns, seconds: elapsedSec } }
      setProgress(next)
      writeProgress(next)
    }
  }, [elapsedSec, manifest, progress])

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

  const handlePlayDemoStep = useCallback(async (stepIdx: number) => {
    const engine = engineRef.current
    if (!engine || !manifest || busy) return
    const step = manifest.demo_actions[stepIdx]
    if (!step) return
    if (step.action === 'none') {
      await handleNone()
      return
    }
    if (!step.tool || !step.target) return
    setBusy(true)
    const nextTurns = turns + 1
    setTurns(nextTurns)
    const v = (['pound', 'pry', 'cut', 'heat', 'contain', 'poke', 'hook', 'tie'].includes(step.action)
      ? step.action
      : 'auto') as Verb
    const res = await engine.executeAction(v, step.tool, step.target, step.extra ?? null)
    setBusy(false)
    recordOutcome(res, nextTurns)
  }, [busy, handleNone, manifest, recordOutcome, turns])

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (inspectAsmId) setInspectAsmId(null)
        else if (galleryOpen) setGalleryOpen(false)
        else if (guideOpen) setGuideOpen(false)
        else { setSlotA(null); setSlotB(null); setSlotC(null) }
      } else if (e.key === 'Enter' && slotA && slotB && !busy && !galleryOpen && !inspectAsmId) {
        void handleRun()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, galleryOpen, guideOpen, handleRun, inspectAsmId, slotA, slotB])

  const filteredScenes = useMemo(() => {
    if (!catalog) return []
    const q = searchQuery.trim().toLowerCase()
    return catalog.scenes.filter(s => {
      if (galleryTab === 'sandbox' && s.split !== 'sandbox') return false
      if (galleryTab === 'atom') {
        if (s.split !== 'atom') return false
        if (atomFamily !== 'all' && s.family !== atomFamily) return false
        if (atomSign === 'pos' && s.is_negative) return false
        if (atomSign === 'neg' && !s.is_negative) return false
      }
      if (galleryTab === 'composite') {
        if (!s.split.startsWith('composite')) return false
        if (kFilter !== 'all' && String(s.k_steps) !== kFilter) return false
      }
      if (q) {
        const hay = `${s.scene_id} ${s.title_en} ${s.title_zh} ${s.goal_en} ${s.goal_zh}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [atomFamily, atomSign, catalog, galleryTab, kFilter, searchQuery])

  // Reset pagination when filter changes
  useEffect(() => { setVisibleLimit(48) }, [galleryTab, atomFamily, atomSign, kFilter, searchQuery])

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

  const inspAsm = inspectAsmId ? asmById.get(inspectAsmId) ?? null : null
  const slotAAsm = slotA ? asmById.get(slotA) : null
  const slotBAsm = slotB ? asmById.get(slotB) : null
  const slotCAsm = slotC ? asmById.get(slotC) : null
  const inspectCandidateId = slotC || slotB || slotA

  const effectiveAutoVerb: Verb | null = useMemo(() => {
    if (verb !== 'auto' || !slotA || !slotB || !engineRef.current) return null
    return engineRef.current.resolveAutoVerb(slotA, slotB, slotC)
  }, [verb, slotA, slotB, slotC])

  return (
    <div className="tp-root" data-busy={busy ? 'true' : undefined}>
      <canvas ref={canvasRef} className="tp-canvas" />

      {/* Projected 3D Object Badges */}
      {!cleanMode && (
        <div className="tp-badges" aria-hidden={galleryOpen || Boolean(inspectAsmId)}>
          {badges.map(b => {
            if (!b.visible) return null
            const role =
              b.asm_id === slotA ? 'slot-a' : b.asm_id === slotB ? 'slot-b' : b.asm_id === slotC ? 'slot-c' : ''
            const name = lang === 'en' ? b.label_en : b.label_zh
            return (
              <div
                key={b.asm_id}
                className={`tp-badge ${role} ${b.isWaterSource ? 'is-water' : ''}`}
                style={{ transform: `translate(${Math.round(b.x)}px, ${Math.round(b.y)}px) translate(-50%, -100%)` }}
              >
                <button
                  type="button"
                  className="tp-badge-main"
                  title={name}
                  onClick={() => handleSelectAsm(b.asm_id)}
                  onDoubleClick={() => setInspectAsmId(b.asm_id)}
                >
                  <span className="tp-badge-letter">{b.letter}</span>
                  {b.hostsCount > 0 && !b.unlocked && <span className="tp-badge-dot" aria-label="Sealed container" />}
                </button>
                <button
                  type="button"
                  className="tp-badge-inspect"
                  title={lang === 'en' ? `Inspect ${b.label_en} (360°)` : `360° 检视 ${b.label_zh}`}
                  aria-label={`Inspect ${b.label_en}`}
                  onClick={() => setInspectAsmId(b.asm_id)}
                >
                  <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <circle cx="7" cy="7" r="5" />
                    <path d="M11 11l3.5 3.5" strokeLinecap="round" />
                  </svg>
                </button>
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
              <button
                type="button"
                className="tp-pill tp-gallery-btn"
                onClick={() => { setGalleryOpen(true) }}
              >
                <span>{lang === 'en' ? 'Tables' : '题库'}</span>
                <span className="tp-count">
                  {solvedCount}/{catalog?.playable_count ?? 455}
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
              <span className="tp-dev-tag tp-hide-md" title="TEASE v3 is under active development">
                <span className="tp-dev-dot" />
                {lang === 'en' ? 'Under Development' : '开发中'}
              </span>
            </div>

            <div className="tp-top-right">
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
              <div className="tp-cam-group tp-hide-md" role="group" aria-label="Lighting room">
                {ROOM_OPTIONS.map(r => (
                  <button
                    key={r.id}
                    type="button"
                    data-active={room === r.id || undefined}
                    onClick={() => {
                      setRoom(r.id)
                      void engineRef.current?.setRoom(r.id)
                    }}
                  >
                    {lang === 'en' ? r.en : r.zh}
                  </button>
                ))}
              </div>
              <div className="tp-cam-group tp-hide-md" role="group" aria-label="Camera presets">
                <button
                  type="button"
                  data-active={camPreset === 'default' || undefined}
                  onClick={() => { setCamPreset('default'); engineRef.current?.setCameraPreset('default') }}
                >
                  3/4
                </button>
                <button
                  type="button"
                  data-active={camPreset === 'top' || undefined}
                  onClick={() => { setCamPreset('top'); engineRef.current?.setCameraPreset('top') }}
                >
                  {lang === 'en' ? 'Top' : '俯视'}
                </button>
                <button
                  type="button"
                  data-active={camPreset === 'front' || undefined}
                  onClick={() => { setCamPreset('front'); engineRef.current?.setCameraPreset('front') }}
                >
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

          {/* Row 2: Mission Card (in flex flow — zero overlap on mobile!) */}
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
                  {manifest.hand_max_z < 0.55 && (
                    <span className="tp-chip tp-chip-cyan">
                      ≤ {Math.round(manifest.hand_max_z * 100)} cm
                    </span>
                  )}
                  {manifest.k_steps > 1 && <span className="tp-chip">k={manifest.k_steps}</span>}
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
              <p className="tp-mission-goal">{lang === 'en' ? manifest.goal_en : manifest.goal_zh}</p>
              {missionExpanded && (
                <div className="tp-mission-mobile-tools tp-show-sm">
                  <button
                    type="button"
                    data-active={camPreset === 'default' || undefined}
                    onClick={() => { setCamPreset('default'); engineRef.current?.setCameraPreset('default'); }}
                  >
                    3/4
                  </button>
                  <button
                    type="button"
                    data-active={camPreset === 'top' || undefined}
                    onClick={() => { setCamPreset('top'); engineRef.current?.setCameraPreset('top'); }}
                  >
                    {lang === 'en' ? 'Top' : '俯视'}
                  </button>
                  <button
                    type="button"
                    data-active={camPreset === 'front' || undefined}
                    onClick={() => { setCamPreset('front'); engineRef.current?.setCameraPreset('front'); }}
                  >
                    {lang === 'en' ? 'Front' : '正视'}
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
                  ? 'Tap objects A → B (3 for Tie) · Click 360° or double-click any object to inspect · Drag to orbit.'
                  : '单击选工具 A → 目标 B（捆绑选 3 个）· 点 360° 或双击检视细节 · 拖拽旋转视角。'}
              </p>
            </section>
          )}

          {/* Middle Flexible Stage Area (100% pass-through pointer-events!) */}
          <div className="tp-stage-spacer" />

          {/* Bottom Stack: Solved Card + Telemetry Toast + Thumb-Friendly Action Dock */}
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
                {typeof feedback.impulseNs === 'number' && (
                  <span className="tp-toast-metric">{feedback.impulseNs.toFixed(2)} N·s</span>
                )}
                {typeof feedback.torqueNm === 'number' && (
                  <span className="tp-toast-metric">{feedback.torqueNm.toFixed(1)} N·m</span>
                )}
                {typeof feedback.tempC === 'number' && (
                  <span className="tp-toast-metric">{Math.round(feedback.tempC)} °C</span>
                )}
              </div>
            )}

            <div className="tp-dock">
              <div className="tp-dock-slots">
                <button
                  type="button"
                  className="tp-slot"
                  data-filled={Boolean(slotAAsm) || undefined}
                  data-role="a"
                  title={slotAAsm ? (lang === 'en' ? 'Click to clear Slot A' : '点击清除槽位 A') : undefined}
                  onClick={() => { if (slotA) setSlotA(null) }}
                >
                  <span className="tp-slot-k">A</span>
                  <span className="tp-slot-v">
                    {slotAAsm
                      ? `${slotAAsm.letter} · ${lang === 'en' ? slotAAsm.label_en : slotAAsm.label_zh}`
                      : lang === 'en'
                        ? 'Tool'
                        : '工具 A'}
                  </span>
                </button>
                <span className="tp-arrow">→</span>
                <button
                  type="button"
                  className="tp-slot"
                  data-filled={Boolean(slotBAsm) || undefined}
                  data-role="b"
                  title={slotBAsm ? (lang === 'en' ? 'Click to clear Slot B' : '点击清除槽位 B') : undefined}
                  onClick={() => { if (slotB) setSlotB(null) }}
                >
                  <span className="tp-slot-k">B</span>
                  <span className="tp-slot-v">
                    {slotBAsm
                      ? `${slotBAsm.letter} · ${lang === 'en' ? slotBAsm.label_en : slotBAsm.label_zh}`
                      : lang === 'en'
                        ? 'Target'
                        : '目标 B'}
                  </span>
                </button>
                {(slotCAsm || verb === 'tie' || slotAAsm?.capabilities.is_rope) && (
                  <>
                    <span className="tp-arrow">+</span>
                    <button
                      type="button"
                      className="tp-slot"
                      data-filled={Boolean(slotCAsm) || undefined}
                      data-role="c"
                      title={slotCAsm ? (lang === 'en' ? 'Click to clear Slot C' : '点击清除槽位 C') : undefined}
                      onClick={() => { if (slotC) setSlotC(null) }}
                    >
                      <span className="tp-slot-k">C</span>
                      <span className="tp-slot-v">
                        {slotCAsm
                          ? `${slotCAsm.letter} · ${lang === 'en' ? slotCAsm.label_en : slotCAsm.label_zh}`
                          : lang === 'en'
                            ? 'Rod'
                            : '延长杆'}
                      </span>
                    </button>
                  </>
                )}
                {inspectCandidateId && (
                  <button
                    type="button"
                    className="tp-btn-360"
                    title={lang === 'en' ? 'Inspect selected object in 360°' : '360° 检视选中物体'}
                    onClick={() => setInspectAsmId(inspectCandidateId)}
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

      {/* Guide, Objects, Action Log & Spoiler-Guarded Solution Sheet */}
      {guideOpen && manifest && (
        <div className="tp-sheet-backdrop" onClick={() => setGuideOpen(false)}>
          <aside className="tp-drawer" aria-label="Guide and objects" onClick={e => e.stopPropagation()}>
            <div className="tp-drawer-head">
              <div className="tp-drawer-tabs" role="tablist">
                <button type="button" data-active={guideTab === 'objects' || undefined} onClick={() => setGuideTab('objects')}>
                  {lang === 'en' ? `Objects (${manifest.assemblies.length})` : `物体 (${manifest.assemblies.length})`}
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
              <div className="tp-room-strip" role="group" aria-label="Lighting room">
                <span className="tp-room-strip-lbl">{lang === 'en' ? 'HDRI Room' : '光照环境'}</span>
                <div className="tp-room-strip-btns">
                  {ROOM_OPTIONS.map(r => (
                    <button
                      key={r.id}
                      type="button"
                      className="tp-chip-btn"
                      data-active={room === r.id || undefined}
                      onClick={() => {
                        setRoom(r.id)
                        void engineRef.current?.setRoom(r.id)
                      }}
                    >
                      {lang === 'en' ? r.en : r.zh}
                    </button>
                  ))}
                </div>
              </div>
              {guideTab === 'objects' && (
                <ul className="tp-obj-list">
                  {manifest.assemblies.map(a => (
                    <li key={a.asm_id} className="tp-obj-item">
                      <button
                        type="button"
                        className="tp-obj-row"
                        onClick={() => { handleSelectAsm(a.asm_id); setGuideOpen(false) }}
                      >
                        <span className="tp-obj-let">{a.letter}</span>
                        <span className="tp-obj-name">{lang === 'en' ? a.label_en : a.label_zh}</span>
                        {a.hosted_in && <span className="tp-obj-tag">{lang === 'en' ? 'Inside' : '内置'}</span>}
                      </button>
                      <button
                        type="button"
                        className="tp-obj-insp-btn"
                        onClick={() => { setGuideOpen(false); setInspectAsmId(a.asm_id) }}
                      >
                        360°
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {guideTab === 'log' && (
                history.length === 0 ? (
                  <p className="tp-empty-note">
                    {lang === 'en' ? 'No actions taken yet on this table.' : '本局尚未执行物理动作。'}
                  </p>
                ) : (
                  <ol className="tp-log-list">
                    {history.map(item => (
                      <li key={item.turn} className={item.ok ? 'is-ok' : 'is-fail'}>
                        <div className="tp-log-top">
                          <span>#{item.turn} · {item.verb}</span>
                          {typeof item.impulseNs === 'number' && <span>{item.impulseNs.toFixed(2)} N·s</span>}
                          {typeof item.torqueNm === 'number' && <span>{item.torqueNm.toFixed(1)} N·m</span>}
                          {typeof item.tempC === 'number' && <span>{Math.round(item.tempC)} °C</span>}
                        </div>
                        <p>{lang === 'en' ? item.summary_en : item.summary_zh}</p>
                      </li>
                    ))}
                  </ol>
                )
              )}

              {guideTab === 'solution' && (
                <div className="tp-drawer-sec">
                  {!hintRevealed ? (
                    <button type="button" className="tp-reveal-btn" onClick={() => setHintRevealed(true)}>
                      {lang === 'en' ? 'Reveal Verified Steps (Spoiler)' : '展开验证参考解法（防剧透）'}
                    </button>
                  ) : (
                    <ol className="tp-step-list">
                      {manifest.demo_actions.length === 0 ? (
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
                        manifest.demo_actions.map((st, idx) => {
                          const tA = st.tool ? asmById.get(st.tool) : null
                          const tB = st.target ? asmById.get(st.target) : null
                          const tC = st.extra ? asmById.get(st.extra) : null
                          const line =
                            st.action === 'none'
                              ? 'none()'
                              : `${st.action}(${tA ? `${tA.letter}:${lang === 'en' ? tA.label_en : tA.label_zh}` : st.tool} → ${tB ? `${tB.letter}:${lang === 'en' ? tB.label_en : tB.label_zh}` : st.target}${tC ? ` + ${tC.letter}` : ''})`
                          return (
                            <li key={idx} className="tp-step-row">
                              <span>{line}</span>
                              <button
                                type="button"
                                className="tp-step-play"
                                disabled={busy}
                                onClick={() => { setGuideOpen(false); void handlePlayDemoStep(idx) }}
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
      {inspAsm && (
        <div className="tp-modal-bg" onClick={() => setInspectAsmId(null)}>
          <div className="tp-insp-card" onClick={e => e.stopPropagation()}>
            <div className="tp-insp-head">
              <div>
                <span className="tp-insp-letter">{inspAsm.letter}</span>
                <strong>{lang === 'en' ? inspAsm.label_en : inspAsm.label_zh}</strong>
              </div>
              <button type="button" className="tp-modal-close" onClick={() => setInspectAsmId(null)}>×</button>
            </div>
            <div className="tp-insp-stage">
              <canvas ref={inspCanvasRef} className="tp-insp-canvas" />
              <span className="tp-insp-hint">
                {lang === 'en' ? 'Drag to rotate 360° · Pinch or scroll to zoom' : '单指拖拽 360° 旋转 · 双指缩放'}
              </span>
            </div>
            {inspAsm.hosts.length > 0 && (
              <div className="tp-insp-hosts">
                {engineRef.current?.isContainerUnlocked(inspAsm.asm_id) ? (
                  <>
                    <span>{lang === 'en' ? 'Unlocked contents:' : '容器内物体：'}</span>
                    {inspAsm.hosts.map(hid => {
                      const ha = asmById.get(hid)
                      if (!ha) return null
                      return (
                        <button key={hid} type="button" className="tp-chip-btn" onClick={() => setInspectAsmId(hid)}>
                          [{ha.letter}] {lang === 'en' ? ha.label_en : ha.label_zh}
                        </button>
                      )
                    })}
                  </>
                ) : (
                  <span className="tp-insp-locked">
                    {lang === 'en'
                      ? 'Sealed container — open it on the workbench to access what is inside.'
                      : '封闭容器 — 请在工作台上打开容器后再取出内部工具。'}
                  </span>
                )}
              </div>
            )}
            <div className="tp-insp-specs">
              {typeof inspAsm.capabilities.mass_kg === 'number' && (
                <div><span>{lang === 'en' ? 'Mass' : '质量'}</span><strong>{inspAsm.capabilities.mass_kg.toFixed(2)} kg</strong></div>
              )}
              {typeof inspAsm.capabilities.length_m === 'number' && (
                <div><span>{lang === 'en' ? 'Length' : '长度'}</span><strong>{Math.round(inspAsm.capabilities.length_m * 100)} cm</strong></div>
              )}
              {typeof inspAsm.capabilities.hardness_mohs === 'number' && (
                <div><span>{lang === 'en' ? 'Hardness' : '莫氏硬度'}</span><strong>{inspAsm.capabilities.hardness_mohs.toFixed(1)}</strong></div>
              )}
              {typeof inspAsm.capabilities.yield_torque_nm === 'number' && (
                <div><span>{lang === 'en' ? 'Rigidity' : '刚度'}</span><strong>{inspAsm.capabilities.yield_torque_nm.toFixed(1)} N·m</strong></div>
              )}
              {typeof inspAsm.capabilities.heat_source_c === 'number' && (
                <div><span>{lang === 'en' ? 'Temp' : '温度'}</span><strong>{Math.round(inspAsm.capabilities.heat_source_c)} °C</strong></div>
              )}
              {inspAsm.capabilities.waterproof !== undefined && (
                <div>
                  <span>{lang === 'en' ? 'Watertight' : '盛水'}</span>
                  <strong>{inspAsm.capabilities.waterproof ? (lang === 'en' ? 'Yes' : '不漏水') : (lang === 'en' ? 'Leaks' : '漏水')}</strong>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Complete 455-Table + 8 Continual Streams Gallery Modal / Bottom Sheet */}
      {galleryOpen && catalog && (
        <div className="tp-modal-bg" onClick={() => setGalleryOpen(false)}>
          <div className="tp-gallery-card" onClick={e => e.stopPropagation()}>
            <div className="tp-gallery-head">
              <div>
                <h2>{lang === 'en' ? 'TEASE Complete Benchmark Suite' : 'TEASE 完整交互题库'}</h2>
                <p>
                  {lang === 'en'
                    ? `${catalog.playable_count} playable 3D tables · 8 continual streams × 8 stages · ${solvedCount} solved`
                    : `全部 ${catalog.playable_count} 道可玩 3D 题目 · 8 条持续学习流 × 8 阶段 · 已完成 ${solvedCount} 题`}
                </p>
              </div>
              <button type="button" className="tp-modal-close" onClick={() => setGalleryOpen(false)}>×</button>
            </div>

            <div className="tp-gallery-tabs">
              {([
                ['all', lang === 'en' ? `All (${catalog.playable_count})` : `全部 (${catalog.playable_count})`],
                ['sandbox', lang === 'en' ? 'Sandboxes (5)' : '沙盒 (5)'],
                ['atom', lang === 'en' ? 'Atoms (240)' : '配对原子 (240)'],
                ['composite', lang === 'en' ? 'Chains k=2..8 (210)' : '因果链 (210)'],
                ['streams', lang === 'en' ? 'Streams (8×8)' : '持续流 (8×8)'],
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
                    placeholder={lang === 'en' ? 'Search by ID, tool, or goal (e.g. k8, contain, 01_N)…' : '搜索题号、物体或目标（如 k8、contain、无解）…'}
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
                        <div className="tp-sc-thumb">
                          <img
                            src={`${PLAY_BASE}/thumbs/${sc.slug}.webp?v=20261215v3`}
                            alt={lang === 'en' ? sc.title_en : sc.title_zh}
                            loading="lazy"
                            decoding="async"
                          />
                          <div className="tp-sc-overlay">
                            {sc.is_negative && <span className="tp-tag-neg">None()</span>}
                            {sc.topology && TOPO_LABELS[sc.topology] && (
                              <span className="tp-tag-k">{lang === 'en' ? TOPO_LABELS[sc.topology].en : TOPO_LABELS[sc.topology].zh}</span>
                            )}
                            {sc.k_steps > 1 && <span className="tp-tag-k">k={sc.k_steps}</span>}
                            {done && <span className="tp-tag-done">✓</span>}
                          </div>
                        </div>
                        <div className="tp-sc-body">
                          <div className="tp-sc-top">
                            <span className="tp-sc-id">{sc.scene_id}</span>
                          </div>
                          <div className="tp-sc-title">{lang === 'en' ? sc.title_en : sc.title_zh}</div>
                          <div className="tp-sc-goal">{lang === 'en' ? sc.goal_en : sc.goal_zh}</div>
                        </div>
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
              ? 'Loading Blender Cycles meshes & studio lighting…'
              : '正在加载 Blender PBR 资产与实时物理场景…'}
          </span>
        </div>
      )}
    </div>
  )
}
