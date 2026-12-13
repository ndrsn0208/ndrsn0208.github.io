import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { TeaseWorkbench3D } from './engine3d'
import { PLAY_BASE } from './qmesh'
import type {
  ActionFeedback,
  AssemblyMeta,
  CatalogSceneEntry,
  Lang,
  PlayCatalogIndex,
  PlaySceneManifest,
  ProjectedBadge,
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const inspCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const engineRef = useRef<TeaseWorkbench3D | null>(null)

  const [lang, setLang] = useState<Lang>('en')
  const [catalog, setCatalog] = useState<PlayCatalogIndex | null>(null)
  const [activeSceneId, setActiveSceneId] = useState<string>(searchParams.get('scene') || 'atom/contain/00_S')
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
  const [progress, setProgress] = useState<Record<string, ProgressEntry>>(() => readProgress())

  const [galleryOpen, setGalleryOpen] = useState(false)
  const [galleryFilter, setGalleryFilter] = useState<'all' | 'sandbox' | 'atom' | 'composite'>('all')
  const [hintOpen, setHintOpen] = useState(false)
  const [hintRevealed, setHintRevealed] = useState(false)
  const [inspectAsmId, setInspectAsmId] = useState<string | null>(null)

  const asmById = useMemo(() => {
    const m = new Map<string, AssemblyMeta>()
    if (manifest) for (const a of manifest.assemblies) m.set(a.asm_id, a)
    return m
  }, [manifest])

  // Load 25-table index
  useEffect(() => {
    let alive = true
    fetch(`${PLAY_BASE}/index.json`)
      .then(r => r.json())
      .then((idx: PlayCatalogIndex) => {
        if (!alive) return
        setCatalog(idx)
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

  // Handle selecting an object on canvas or badge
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

  // Initialize Three.js engine once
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
    return () => {
      engine.dispose()
      engineRef.current = null
    }
  }, [])

  // Load selected scene whenever activeSceneId or catalog updates
  useEffect(() => {
    if (!catalog || !engineRef.current) return
    const entry = catalog.scenes.find(s => s.scene_id === activeSceneId) || catalog.scenes[0]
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
    setHintRevealed(false)
    setInspectAsmId(null)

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
  }, [catalog, activeSceneId])

  // Live timer while scene is active & unsolved
  useEffect(() => {
    if (loading || solved) return
    const id = window.setInterval(() => {
      if (!document.hidden) setElapsedSec(s => s + 1)
    }, 1000)
    return () => window.clearInterval(id)
  }, [loading, solved])

  // Attach/show 360° Inspector canvas when modal opens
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

  const selectScene = useCallback((sceneId: string) => {
    setActiveSceneId(sceneId)
    setSearchParams({ scene: sceneId }, { replace: true })
    setGalleryOpen(false)
  }, [setSearchParams])

  const handleRun = useCallback(async () => {
    const engine = engineRef.current
    if (!engine || busy || !slotA || !slotB) return
    setBusy(true)
    const nextTurns = turns + 1
    setTurns(nextTurns)
    const res = await engine.executeAction(verb, slotA, slotB, slotC)
    setFeedback(res)
    setBusy(false)
    setSlotA(null)
    setSlotB(null)
    setSlotC(null)
    if (res.goalDone && manifest) {
      setSolved(true)
      const next = { ...progress, [manifest.scene_id]: { turns: nextTurns, seconds: elapsedSec } }
      setProgress(next)
      writeProgress(next)
    }
  }, [busy, elapsedSec, manifest, progress, slotA, slotB, slotC, turns, verb])

  const handleNone = useCallback(async () => {
    const engine = engineRef.current
    if (!engine || busy) return
    setBusy(true)
    const nextTurns = turns + 1
    setTurns(nextTurns)
    const res = await engine.executeNone()
    setFeedback(res)
    setBusy(false)
    if (res.goalDone && manifest) {
      setSolved(true)
      const next = { ...progress, [manifest.scene_id]: { turns: nextTurns, seconds: elapsedSec } }
      setProgress(next)
      writeProgress(next)
    }
  }, [busy, elapsedSec, manifest, progress, turns])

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
    setFeedback(res)
    setBusy(false)
    if (res.goalDone) {
      setSolved(true)
      const next = { ...progress, [manifest.scene_id]: { turns: nextTurns, seconds: elapsedSec } }
      setProgress(next)
      writeProgress(next)
    }
  }, [busy, elapsedSec, handleNone, manifest, progress, turns])

  // Keyboard shortcuts (Enter = Run, Esc = Clear/Close)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (inspectAsmId) setInspectAsmId(null)
        else if (galleryOpen) setGalleryOpen(false)
        else if (hintOpen) setHintOpen(false)
        else { setSlotA(null); setSlotB(null); setSlotC(null) }
      } else if (e.key === 'Enter' && slotA && slotB && !busy && !galleryOpen && !inspectAsmId) {
        void handleRun()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, galleryOpen, handleRun, hintOpen, inspectAsmId, slotA, slotB])

  const filteredScenes = useMemo(() => {
    if (!catalog) return []
    if (galleryFilter === 'all') return catalog.scenes
    return catalog.scenes.filter(s => s.split === galleryFilter)
  }, [catalog, galleryFilter])

  const nextSceneEntry = useMemo<CatalogSceneEntry | null>(() => {
    if (!catalog) return null
    const i = catalog.scenes.findIndex(s => s.scene_id === activeSceneId)
    if (i < 0) return catalog.scenes[0] ?? null
    return catalog.scenes[(i + 1) % catalog.scenes.length] ?? null
  }, [catalog, activeSceneId])

  const solvedCount = useMemo(() => {
    if (!catalog) return 0
    return catalog.scenes.filter(s => Boolean(progress[s.scene_id])).length
  }, [catalog, progress])

  const inspAsm = inspectAsmId ? asmById.get(inspectAsmId) ?? null : null
  const slotAAsm = slotA ? asmById.get(slotA) : null
  const slotBAsm = slotB ? asmById.get(slotB) : null
  const slotCAsm = slotC ? asmById.get(slotC) : null

  const effectiveAutoVerb: Verb | null = useMemo(() => {
    if (verb !== 'auto' || !slotA || !slotB || !engineRef.current) return null
    return engineRef.current.resolveAutoVerb(slotA, slotB, slotC)
  }, [verb, slotA, slotB, slotC])

  return (
    <div className="tp-root" data-busy={busy ? 'true' : undefined}>
      <canvas ref={canvasRef} className="tp-canvas" />

      {/* Projected 3D Object Badges */}
      <div className="tp-badges" aria-hidden={galleryOpen || Boolean(inspectAsmId)}>
        {badges.map(b => {
          if (!b.visible) return null
          const role =
            b.asm_id === slotA ? 'slot-a' : b.asm_id === slotB ? 'slot-b' : b.asm_id === slotC ? 'slot-c' : ''
          const name = lang === 'en' ? b.label_en : b.label_zh
          return (
            <div
              key={b.asm_id}
              className={`tp-badge ${role}`}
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

      {/* Top Floating Studio Header */}
      <header className="tp-top">
        <div className="tp-top-left">
          <Link to="/blog/tease/" className="tp-pill tp-back">
            ← TEASE
          </Link>
          <button type="button" className="tp-pill tp-gallery-btn" onClick={() => setGalleryOpen(true)}>
            <span>{lang === 'en' ? 'Tables' : '题库'}</span>
            <span className="tp-count">
              {solvedCount}/{catalog?.playable_count ?? 25}
            </span>
          </button>
          <span className="tp-dev-tag" title="Interactive web preview of the TEASE v3 benchmark">
            <span className="tp-dev-dot" />
            {lang === 'en' ? 'Under Development · Preview' : '开发中 · 交互预览'}
          </span>
        </div>

        <div className="tp-top-right">
          <div className="tp-metric">
            <span>{lang === 'en' ? 'Steps' : '步数'}</span>
            <strong>{turns}</strong>
          </div>
          <div className="tp-metric">
            <span>{lang === 'en' ? 'Time' : '用时'}</span>
            <strong>{formatClock(elapsedSec)}</strong>
          </div>
          <div className="tp-cam-group" role="group" aria-label="Camera presets">
            <button type="button" onClick={() => engineRef.current?.setCameraPreset('default')}>3/4</button>
            <button type="button" onClick={() => engineRef.current?.setCameraPreset('top')}>
              {lang === 'en' ? 'Top' : '俯视'}
            </button>
            <button type="button" onClick={() => engineRef.current?.setCameraPreset('front')}>
              {lang === 'en' ? 'Front' : '正视'}
            </button>
          </div>
          <button type="button" className="tp-pill" onClick={handleReset}>
            {lang === 'en' ? 'Reset' : '重置'}
          </button>
          <button
            type="button"
            className="tp-pill"
            data-active={hintOpen || undefined}
            onClick={() => setHintOpen(v => !v)}
          >
            {lang === 'en' ? 'Guide' : '参考'}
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

      {/* Floating Mission Card */}
      {manifest && (
        <section className="tp-mission" aria-label="Current task">
          <div className="tp-mission-meta">
            <span className="tp-scene-id">{manifest.scene_id}</span>
            <span className="tp-scene-title">{lang === 'en' ? manifest.title_en : manifest.title_zh}</span>
            {manifest.hand_max_z < 0.55 && (
              <span className="tp-chip tp-chip-cyan">
                {lang === 'en'
                  ? `Ceiling ≤ ${Math.round(manifest.hand_max_z * 100)} cm`
                  : `限高 ≤ ${Math.round(manifest.hand_max_z * 100)} cm`}
              </span>
            )}
            {manifest.k_steps > 1 && <span className="tp-chip">k = {manifest.k_steps}</span>}
          </div>
          <p className="tp-mission-goal">{lang === 'en' ? manifest.goal_en : manifest.goal_zh}</p>
          <p className="tp-mission-tip">
            {lang === 'en'
              ? 'Click two objects A → B (select 3 for Tie) · Double-click or click ○ on any badge for 360° close-up · Drag to orbit.'
              : '单击选择工具 A → 目标 B（捆绑需选 3 个）· 双击或点击 ○ 360° 检视细节 · 拖拽旋转视角。'}
          </p>
        </section>
      )}

      {/* Live Physics Feedback Toast */}
      {feedback && (
        <div className={`tp-toast ${feedback.ok ? 'is-ok' : 'is-fail'}`} role="status">
          <span className="tp-toast-dot" />
          <span>{lang === 'en' ? feedback.text_en : feedback.text_zh}</span>
        </div>
      )}

      {/* Solved Banner */}
      {solved && (
        <div className="tp-solved-card" role="status">
          <div className="tp-solved-copy">
            <strong>{lang === 'en' ? 'Table solved!' : '挑战成功！'}</strong>
            <span>
              {lang === 'en'
                ? `Completed in ${turns} ${turns === 1 ? 'step' : 'steps'} (${formatClock(elapsedSec)}).`
                : `共 ${turns} 步完成（用时 ${formatClock(elapsedSec)}）。`}
            </span>
          </div>
          <div className="tp-solved-actions">
            <button type="button" className="tp-btn-ghost" onClick={handleReset}>
              {lang === 'en' ? 'Replay' : '重玩'}
            </button>
            {nextSceneEntry && (
              <button type="button" className="tp-btn-primary" onClick={() => selectScene(nextSceneEntry.scene_id)}>
                {lang === 'en' ? 'Next Table →' : '下一题 →'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Bottom Floating Action Dock */}
      <div className="tp-dock">
        <div className="tp-slot" data-filled={Boolean(slotAAsm) || undefined} data-role="a">
          <span className="tp-slot-k">A</span>
          <span className="tp-slot-v">
            {slotAAsm
              ? `${slotAAsm.letter} · ${lang === 'en' ? slotAAsm.label_en : slotAAsm.label_zh}`
              : lang === 'en'
                ? 'Tool'
                : '工具 A'}
          </span>
        </div>
        <span className="tp-arrow">→</span>
        <div className="tp-slot" data-filled={Boolean(slotBAsm) || undefined} data-role="b">
          <span className="tp-slot-k">B</span>
          <span className="tp-slot-v">
            {slotBAsm
              ? `${slotBAsm.letter} · ${lang === 'en' ? slotBAsm.label_en : slotBAsm.label_zh}`
              : lang === 'en'
                ? 'Target'
                : '目标 B'}
          </span>
        </div>
        {(slotCAsm || verb === 'tie' || slotAAsm?.capabilities.is_rope) && (
          <>
            <span className="tp-arrow">+</span>
            <div className="tp-slot" data-filled={Boolean(slotCAsm) || undefined} data-role="c">
              <span className="tp-slot-k">C</span>
              <span className="tp-slot-v">
                {slotCAsm
                  ? `${slotCAsm.letter} · ${lang === 'en' ? slotCAsm.label_en : slotCAsm.label_zh}`
                  : lang === 'en'
                    ? 'Rod'
                    : '延长杆 C'}
              </span>
            </div>
          </>
        )}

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
          className="tp-btn-primary"
          disabled={!slotA || !slotB || busy}
          onClick={() => void handleRun()}
        >
          {busy ? (lang === 'en' ? 'Simulating…' : '物理执行中…') : lang === 'en' ? 'Execute' : '执行'}
        </button>

        <button
          type="button"
          className="tp-btn-none"
          disabled={busy}
          title={lang === 'en' ? 'Declare that no valid physical solution exists on this table' : '判定本桌面不存在有效物理解法'}
          onClick={() => void handleNone()}
        >
          {lang === 'en' ? 'None()' : '无解 none()'}
        </button>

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

      {/* Spoiler-Guarded Reference Solution Drawer */}
      {hintOpen && manifest && (
        <aside className="tp-drawer" aria-label="Reference guide">
          <div className="tp-drawer-head">
            <strong>{lang === 'en' ? 'Reference & Objects' : '参考与物体列表'}</strong>
            <button type="button" onClick={() => setHintOpen(false)}>×</button>
          </div>
          <div className="tp-drawer-body">
            <div className="tp-drawer-sec">
              <div className="tp-drawer-k">{lang === 'en' ? 'Objects on Workbench' : '桌面物体'}</div>
              <ul className="tp-obj-list">
                {manifest.assemblies.map(a => (
                  <li key={a.asm_id}>
                    <button type="button" className="tp-obj-row" onClick={() => setInspectAsmId(a.asm_id)}>
                      <span className="tp-obj-let">{a.letter}</span>
                      <span className="tp-obj-name">{lang === 'en' ? a.label_en : a.label_zh}</span>
                      {a.hosted_in && (
                        <span className="tp-obj-tag">{lang === 'en' ? 'Inside' : '内置'}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="tp-drawer-sec">
              <div className="tp-drawer-k">{lang === 'en' ? 'Verified Solution Path' : '验证解法路径'}</div>
              {!hintRevealed ? (
                <button type="button" className="tp-reveal-btn" onClick={() => setHintRevealed(true)}>
                  {lang === 'en' ? 'Reveal Verified Steps (Spoiler)' : '展开参考解法（防剧透）'}
                </button>
              ) : (
                <ol className="tp-step-list">
                  {manifest.demo_actions.length === 0 ? (
                    <li className="tp-step-empty">
                      {manifest.is_negative
                        ? lang === 'en'
                          ? 'Unsolvable table — click None() to pass.'
                          : '无解题 — 点击“无解 none()”即可通关。'
                        : lang === 'en'
                          ? 'Open-ended physics sandbox — experiment freely!'
                          : '自由沙盒 — 随意组合交互测试物理！'}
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
                            onClick={() => void handlePlayDemoStep(idx)}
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
          </div>
        </aside>
      )}

      {/* 360° Dark-Studio Object Inspector Modal */}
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
                {lang === 'en' ? 'Drag to rotate 360° · Scroll to zoom' : '拖拽 360° 旋转 · 滚轮缩放'}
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

      {/* 25-Table Curated Benchmark Gallery Modal */}
      {galleryOpen && catalog && (
        <div className="tp-modal-bg" onClick={() => setGalleryOpen(false)}>
          <div className="tp-gallery-card" onClick={e => e.stopPropagation()}>
            <div className="tp-gallery-head">
              <div>
                <h2>{lang === 'en' ? 'TEASE Human-Play Preview' : 'TEASE 交互试玩题库'}</h2>
                <p>
                  {lang === 'en'
                    ? `25 curated tables sampled from the 455-table, 391-asset Cycles physics benchmark (${solvedCount} solved).`
                    : `从 455 题 / 391 项 Blender 资产完整题库中精选的 25 题可玩预览（已完成 ${solvedCount} 题）。`}
                </p>
              </div>
              <button type="button" className="tp-modal-close" onClick={() => setGalleryOpen(false)}>×</button>
            </div>
            <div className="tp-gallery-tabs">
              {([
                ['all', lang === 'en' ? 'All (25)' : '全部 (25)'],
                ['sandbox', lang === 'en' ? 'Sandboxes (3)' : '物理沙盒 (3)'],
                ['atom', lang === 'en' ? 'Paired Atoms (10)' : '配对原子 (10)'],
                ['composite', lang === 'en' ? 'Causal Chains k=2..8 (12)' : '多步因果链 (12)'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  data-active={galleryFilter === key || undefined}
                  onClick={() => setGalleryFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="tp-gallery-grid">
              {filteredScenes.map(sc => {
                const isCur = sc.scene_id === activeSceneId
                const done = progress[sc.scene_id]
                return (
                  <button
                    key={sc.scene_id}
                    type="button"
                    className="tp-scene-card"
                    data-current={isCur || undefined}
                    data-done={Boolean(done) || undefined}
                    onClick={() => selectScene(sc.scene_id)}
                  >
                    <div className="tp-sc-top">
                      <span className="tp-sc-id">{sc.scene_id}</span>
                      <span className="tp-sc-badges">
                        {sc.is_negative && <span className="tp-tag-neg">None()</span>}
                        {sc.k_steps > 1 && <span className="tp-tag-k">k={sc.k_steps}</span>}
                        {done && <span className="tp-tag-done">✓</span>}
                      </span>
                    </div>
                    <div className="tp-sc-title">{lang === 'en' ? sc.title_en : sc.title_zh}</div>
                    <div className="tp-sc-goal">{lang === 'en' ? sc.goal_en : sc.goal_zh}</div>
                  </button>
                )
              })}
            </div>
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
