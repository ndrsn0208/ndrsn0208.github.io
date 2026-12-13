import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Exhibit from '../essay/Exhibit'
import { teaseEssay } from './article'
import { loadShowcasePairs } from './play/qmesh'
import type { ShowcasePair } from './play/types'
import './exhibits.css'

const AtomPair3D = lazy(() => import('./play/AtomPair3D'))

const STUDIO_PREVIEWS = [
  {
    src: '/blog-assets/tease/visuals/all_8_atoms.webp',
    alt: 'All-8-Atoms live 3D workbench displaying 8 distinct sculpted Blender Cycles mechanisms, 14 everyday tools, and a crystal water basin on an oak table',
    caption: 'sandbox/all_8_atoms · 8 sculpted mechanisms + 14 real Blender Cycles objects in one open workbench',
    sceneId: 'sandbox/all_8_atoms',
  },
  {
    src: '/blog-assets/tease/visuals/k8_000.webp',
    alt: 'k=8 Causal Chain workbench featuring 8 distinct real sculpted Blender Cycles mechanisms including firewood bundle, taped box, dried mud boot, stapled carton, frozen duffel, and break-glass box',
    caption: 'composite/k8/000 · Eight chained physical atoms across 8 distinct sculpted .before/.after mechanisms',
    sceneId: 'composite/k8/000',
  },
  {
    src: '/blog-assets/tease/visuals/craft_use.webp',
    alt: 'Craft-Use and Meltwater sandbox with glass bottle to shatter into cutting shard, bucket of snow to melt with spirit lamp, and sewn burlap sack',
    caption: 'sandbox/craft_and_use · Shatter bottle → glass shard, melt snow → water, pry box → hook',
    sceneId: 'sandbox/craft_and_use',
  },
] as const

const QUICK_LAUNCH = [
  { label: 'All-8-Atoms Sandbox', to: '/blog/tease/play/?scene=sandbox%2Fall_8_atoms' },
  { label: 'Craft-Use & Meltwater', to: '/blog/tease/play/?scene=sandbox%2Fcraft_and_use' },
  { label: '42 cm Reach & Lash', to: '/blog/tease/play/?scene=sandbox%2Freach_and_lash' },
  { label: 'Contain · Solvable', to: '/blog/tease/play/?scene=atom%2Fcontain%2Fp00_S' },
  { label: 'Contain · Unsolvable None()', to: '/blog/tease/play/?scene=atom%2Fcontain%2Fp00_N' },
  { label: 'k=8 Causal Chain #000', to: '/blog/tease/play/?scene=composite%2Fk8%2F000' },
  { label: 'k=8 Reach-Lash #001', to: '/blog/tease/play/?scene=composite%2Fk8%2F001' },
  { label: 'Continual Stream #1', to: '/blog/tease/play/?scene=stream%2Fs0%2Fst1%2Ft0&stream=stream_0' },
] as const

const ATOM_META = [
  { key: 'pound', verb: 'pound(tool, mechanism)', playScene: 'atom/pound/p00_S' },
  { key: 'pry', verb: 'pry(tool, lid)', playScene: 'atom/pry/p00_S' },
  { key: 'cut', verb: 'cut(tool, binding)', playScene: 'atom/cut/p00_S' },
  { key: 'heat', verb: 'heat(source, seal)', playScene: 'atom/heat/p00_S' },
  { key: 'contain', verb: 'contain(vessel, water, target)', playScene: 'atom/contain/p00_S' },
  { key: 'poke', verb: 'poke(rod, bore)', playScene: 'atom/poke/p00_S' },
  { key: 'hook', verb: 'hook(tool, gap)', playScene: 'atom/hook/p00_S' },
  { key: 'tie', verb: 'tie(cord, target | rod_a, rod_b)', playScene: 'atom/tie/p00_S' },
] as const

const PHYSICS_STATIONS = [
  {
    src: '/blog-assets/tease/visuals/all_8_atoms.webp',
    alt: 'Real Blender Cycles sculpted containers and heavy everyday substitutes on the studio oak workbench',
    metric: 'Rigid impact & sculpted .before → .after fracture',
    detail: 'SI impact-energy calibration · real Blender Cycles broken states',
  },
  {
    src: '/blog-assets/tease/visuals/contain_fluid.webp',
    alt: 'Crystal acrylic water basin with watertight loaf tin vs perforated slotted spoon and straw hat lures',
    metric: '3D water scoop, pour & porous leak detection',
    detail: 'Continuous fluid transfer · perforated lures drain mid-air',
  },
  {
    src: '/blog-assets/tease/visuals/craft_use.webp',
    alt: 'Craft-Use workbench with glass bottle, spirit lamp, and bucket of snow',
    metric: 'Craft-Use tool creation & thermal melting',
    detail: 'Shatter bottle → glass shard · melt snow bucket → pourable water',
  },
  {
    src: '/blog-assets/tease/visuals/reach_lash.webp',
    alt: '42 cm cyan gripper ceiling ring around hanging plant perch with back scratcher, wooden dowel, and jump rope',
    metric: '42 cm gripper ceiling & coaxial helical lashing',
    detail: '7-DOF Franka Panda · tie(cord, tip, shaft) extends reach past 42 cm',
  },
] as const

const BENCHMARK_PILLARS = [
  { figure: '773', label: 'Playable 3D tables', note: '3 sandboxes, 240 paired atoms, 210 k=2..8 chains, and 320 stream tables — all playable live.' },
  { figure: '854', label: 'Distinct Blender Cycles objects', note: 'Drawn from a 1,083-asset Cycles library: 575 everyday tools/lures + 279 sculpted mechanisms.' },
  { figure: '279', label: 'Sculpted .before / .after mechanisms', note: 'Every container and mechanism has authentic Cycles intact and solved 3D meshes — zero flat boxes.' },
  { figure: '240', label: 'Paired atom tables', note: 'Matched solvable (_S) and unsolvable (_N) tables across all 8 physical affordances.' },
  { figure: '210', label: 'Causal chains (k = 2..8)', note: 'Includes 60 Craft-Use tables and 49 42 cm Reach-Lash tables with zero-shortcut prerequisites.' },
  { figure: '8 × 8', label: 'Continual streams (320 tables)', note: '8 streams × 8 progressive stages plus 5 switchable real Blender Cycles HDRI lighting rooms.' },
] as const

const STREAM_STAGES = [
  { code: 'S1–S2', title: 'Atoms & None()', desc: 'Non-typical single-step primitives + matched unsolvable traps', scene: 'stream/s0/st1/t0' },
  { code: 'S3–S4', title: 'Craft-Use', desc: 'Creating cutting shards or meltwater before downstream actions', scene: 'stream/s0/st3/t0' },
  { code: 'S5–S6', title: '42 cm Reach-Lash', desc: 'Ceiling-limited high perches demanding coaxial rope lashing', scene: 'stream/s0/st5/t0' },
  { code: 'S7', title: 'Deep k=6..7 DAGs', desc: 'Multi-container causal chains across unseen sculpted mechanisms', scene: 'stream/s0/st7/t0' },
  { code: 'S8', title: 'Full 8-Atom Transfer', desc: 'All 8 physical primitives combined with fresh abstention traps', scene: 'stream/s0/st8/t0' },
] as const

function StudioExhibit({ lead }: { lead: boolean }) {
  return (
    <Exhibit id="studio" spec={teaseEssay.exhibits.studio} essay={teaseEssay} lead={lead}>
      {({ tab }) => {
        const cur = STUDIO_PREVIEWS[tab] ?? STUDIO_PREVIEWS[0]
        return (
          <div className="tease-studio">
            <div className="tease-status-banner">
              <span className="tease-status-dot" aria-hidden="true" />
              <span>Under active development</span>
              <span className="tease-status-sep" aria-hidden="true">·</span>
              <span>773 tables · 854 real Cycles objects · 5 HDRI rooms</span>
            </div>

            <div className="tease-hero-frame">
              <img src={cur.src} alt={cur.alt} width={1440} height={900} />
              <div className="tease-hero-bar">
                <span className="tease-hero-caption">{cur.caption}</span>
                <Link className="tease-cta-primary" to={`/blog/tease/play/?scene=${encodeURIComponent(cur.sceneId)}`}>
                  Play this table in 3D
                </Link>
              </div>
            </div>

            <div className="tease-launch-strip">
              <Link className="tease-cta-large" to="/blog/tease/play/">
                Open Full 3D Human-Play Studio (773 tables · 854 objects)
              </Link>
              <div className="tease-quick-chips" role="group" aria-label="Quick-jump playable tables">
                {QUICK_LAUNCH.map(item => (
                  <Link key={item.to} className="tease-quick-chip" to={item.to}>
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        )
      }}
    </Exhibit>
  )
}

function AtomsExhibitInner({ atomKey, verb, playScene }: { atomKey: string; verb: string; playScene: string }) {
  const [pairs, setPairs] = useState<ShowcasePair[]>([])
  const [pairIdx, setPairIdx] = useState(0)

  useEffect(() => {
    let alive = true
    void loadShowcasePairs().then(all => {
      if (!alive) return
      setPairs(all)
    })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    setPairIdx(0)
  }, [atomKey])

  const atomPairs = pairs.filter(p => p.atom === atomKey)
  const curPair = atomPairs[pairIdx % Math.max(1, atomPairs.length)] ?? null

  return (
    <div className="tease-atoms-box">
      <div className="tease-atom-pair-bar">
        <span className="tease-pair-counter">
          {atomPairs.length > 0
            ? `Real Cycles pair ${(pairIdx % atomPairs.length) + 1} / ${atomPairs.length} · ${curPair?.w_en ?? ''} vs. ${curPair?.l_en ?? ''}`
            : 'Loading Blender Cycles library…'}
        </span>
        {atomPairs.length > 1 && (
          <button
            type="button"
            className="tease-pair-next"
            onClick={() => setPairIdx(i => (i + 1) % atomPairs.length)}
          >
            Next object pair →
          </button>
        )}
      </div>

      <Suspense fallback={<div className="tease-atom-3d-fallback">Loading lossless 3D Cycles pair…</div>}>
        <AtomPair3D pair={curPair} />
      </Suspense>

      <div className="tease-atom-meta">
        <div className="tease-atom-row">
          <span className="tease-meta-k">Action primitive</span>
          <code className="tease-code">{verb}</code>
        </div>
        {curPair && (
          <>
            <div className="tease-atom-row">
              <span className="tease-meta-k">Physical requirement</span>
              <span>{curPair.req}</span>
            </div>
            <div className="tease-atom-grid">
              <div className="tease-atom-note is-ok">
                <span className="tease-meta-k">Why {curPair.w_en} works</span>
                <p>{curPair.why_w}</p>
              </div>
              <div className="tease-atom-note is-lure">
                <span className="tease-meta-k">Why {curPair.l_en} fails</span>
                <p>{curPair.why_l}</p>
              </div>
            </div>
          </>
        )}
        <div className="tease-atom-foot">
          <Link className="site-text-link" to={`/blog/tease/play/?scene=${encodeURIComponent(playScene)}`}>
            Try {atomKey} live in Human-Play Studio (30 paired tables)
          </Link>
        </div>
      </div>
    </div>
  )
}

function AtomsExhibit() {
  return (
    <Exhibit id="atoms" spec={teaseEssay.exhibits.atoms} essay={teaseEssay}>
      {({ tab }) => {
        const spec = ATOM_META[tab] ?? ATOM_META[0]
        return <AtomsExhibitInner atomKey={spec.key} verb={spec.verb} playScene={spec.playScene} />
      }}
    </Exhibit>
  )
}

function PhysicsExhibit() {
  return (
    <Exhibit id="physics" spec={teaseEssay.exhibits.physics} essay={teaseEssay} dwell={4200}>
      {({ step }) => {
        const cur = PHYSICS_STATIONS[step] ?? PHYSICS_STATIONS[0]
        return (
          <div className="tease-physics-box">
            <div className="tease-physics-frame">
              <img src={cur.src} alt={cur.alt} width={1440} height={900} loading="lazy" />
            </div>
            <div className="tease-physics-strip">
              <strong>{cur.metric}</strong>
              <span>{cur.detail}</span>
            </div>
          </div>
        )
      }}
    </Exhibit>
  )
}

function RegimesExhibit() {
  return (
    <Exhibit id="regimes" spec={teaseEssay.exhibits.regimes} essay={teaseEssay}>
      {() => (
        <div className="tease-regimes-grid">
          {BENCHMARK_PILLARS.map(p => (
            <div key={p.label} className="tease-pillar">
              <div className="tease-pillar-num">{p.figure}</div>
              <div className="tease-pillar-label">{p.label}</div>
              <p className="tease-pillar-note">{p.note}</p>
            </div>
          ))}
        </div>
      )}
    </Exhibit>
  )
}

function StreamsExhibit() {
  return (
    <Exhibit id="streams" spec={teaseEssay.exhibits.streams} essay={teaseEssay} dwell={3600}>
      {({ step }) => (
        <div className="tease-streams-track">
          {STREAM_STAGES.map((st, idx) => (
            <Link
              key={st.code}
              to={`/blog/tease/play/?scene=${encodeURIComponent(st.scene)}&stream=stream_0`}
              className="tease-stream-card"
              data-active={idx === step || undefined}
              data-passed={idx < step || undefined}
            >
              <span className="tease-stream-code">{st.code}</span>
              <strong>{st.title}</strong>
              <p>{st.desc}</p>
            </Link>
          ))}
        </div>
      )}
    </Exhibit>
  )
}

export function drawTease(id: string, lead: boolean): ReactNode {
  switch (id) {
    case 'studio': return <StudioExhibit lead={lead} />
    case 'atoms': return <AtomsExhibit />
    case 'physics': return <PhysicsExhibit />
    case 'regimes': return <RegimesExhibit />
    case 'streams': return <StreamsExhibit />
    default: return null
  }
}
