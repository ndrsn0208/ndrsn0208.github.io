import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Exhibit from '../essay/Exhibit'
import { teaseEssay } from './article'
import { PLAY_BASE, fetchJsonGz } from './play/qmesh'
import type { AtomShowcasePair } from './play/types'
import './exhibits.css'

const AtomPair3D = lazy(() => import('./play/AtomPair3D'))

const STUDIO_PREVIEWS = [
  {
    src: '/blog-assets/tease/visuals/contain.webp',
    alt: 'Live studio workbench showing atom/contain/00_S with water basin, buoyancy cylinder, upturned steel helmet, and perforated colander lures',
    caption: 'atom/contain/00_S · Upturned steel helmet vs. perforated colander and holed flowerpot',
    sceneId: 'atom/contain/00_S',
  },
  {
    src: '/blog-assets/tease/visuals/k8_000.webp',
    alt: 'k=8 Reach-Lash workbench showing radiator alcove, wax-sealed crock, netted barrel, buoyancy cylinder, and 42 cm height-limited shelf',
    caption: 'composite/k8/000 · Eight chained physical atoms under a strict 42 cm ceiling',
    sceneId: 'composite/k8/000',
  },
  {
    src: '/blog-assets/tease/visuals/k8_012.webp',
    alt: 'k=8 Causal Chain workbench with terracotta urn, frozen kettle, bamboo steamer, iron floor grate, and tall iron plant stand',
    caption: 'composite/k8/012 · Eight distinct sculpted mechanisms with nested prerequisite tools',
    sceneId: 'composite/k8/012',
  },
] as const

const QUICK_LAUNCH = [
  { label: 'Contain · Steel Helmet', to: '/blog/tease/play/?scene=atom%2Fcontain%2F00_S' },
  { label: 'Pound · Unsolvable None()', to: '/blog/tease/play/?scene=atom%2Fpound%2F01_N' },
  { label: 'Tie & 42 cm Reach', to: '/blog/tease/play/?scene=atom%2Ftie_hook_high%2F00_S' },
  { label: 'k=4 Causal Chain', to: '/blog/tease/play/?scene=composite%2Fk4%2F000' },
  { label: 'k=8 Reach-Lash #01', to: '/blog/tease/play/?scene=composite%2Fk8%2F000' },
  { label: 'Continual Stream #1', to: '/blog/tease/play/?scene=atom%2Fpoke_direct%2F04_N&stream=stream_01' },
  { label: 'All-Physics Sandbox', to: '/blog/tease/play/?scene=slice%2Fall_physics' },
] as const

const ATOM_SPECS = [
  {
    key: 'pound',
    verb: 'pound(tool, container)',
    requirement: 'High mass (≥ 0.42 kg) and rigid impact efficiency to shatter brittle clay or glass covers.',
    whyWork: 'Solid river granite cobble (0.94 kg, Mohs 6.5) transfers clean fracture impulse.',
    whyFail: 'Headless hammer handle (0.10 kg) looks tool-like in name yet bounces off harmlessly.',
    playScene: 'atom/pound/00_S',
  },
  {
    key: 'pry',
    verb: 'pry(tool, lid)',
    requirement: 'Rigid wedge with high bending yield torque (≥ 18 N·m) to pop nails and unseat tight rims.',
    whyWork: 'Heavy steel door hinge (38 N·m) levers the fastened biscuit-tin rim open cleanly.',
    whyFail: 'Toy plastic crowbar (1.8 N·m) matches the canonical silhouette yet flexes under load.',
    playScene: 'atom/pry/00_S',
  },
  {
    key: 'cut',
    verb: 'cut(tool, binding)',
    requirement: 'Hardened sharp cutting edge (Mohs ≥ 3.5) to sever cords, straps, or protruding branches.',
    whyWork: 'Steel cheese plane (Mohs 5.8) carries a keen internal slicing edge.',
    whyFail: 'Broken scissors (Mohs 1.8, dulled) cannot slice through taut twine bindings.',
    playScene: 'atom/cut_strap/00_S',
  },
  {
    key: 'heat',
    verb: 'heat(source, seal)',
    requirement: 'Active thermal emitter (≥ 120 °C) to melt sealing wax or solid ice locks.',
    whyWork: 'Glowing smoldering incense coil (~380 °C) liquefies the wax seals on contact.',
    whyFail: 'Unlit tealight candle stays at room temperature (22 °C) and leaves the seal frozen.',
    playScene: 'atom/heat/00_S',
  },
  {
    key: 'contain',
    verb: 'contain(vessel, receiver)',
    requirement: 'Unperforated concave cavity able to scoop, carry, and pour 3D water without leaking.',
    whyWork: 'Upturned solid steel helmet holds a full scoop and floats the cork to the cylinder rim.',
    whyFail: 'Perforated metal colander drains every drop straight back into the basin upon lift.',
    playScene: 'atom/contain/00_S',
  },
  {
    key: 'poke',
    verb: 'poke(rod, pipe)',
    requirement: 'Long (≥ 45 cm), rigid (≥ 5 N·m), obstacle-free shaft narrow enough to clear the pipe bore.',
    whyWork: 'Extended telescopic metal radio antenna (60 cm, 14 N·m) drives the steel sphere straight out.',
    whyFail: 'Foam pool noodle (0.4 N·m) has the length yet buckles immediately at the entrance.',
    playScene: 'atom/poke_direct/00_S',
  },
  {
    key: 'hook',
    verb: 'hook(tool, gap)',
    requirement: 'Curved rigid catch that lies flat under low clearances or engages elevated pull-rings.',
    whyWork: 'Wooden back-scratcher claw slides beneath the low bed frame and drags the tray out 31 cm.',
    whyFail: 'Snapped wire coat hanger lost its curved hook tip and slips past the handle empty.',
    playScene: 'atom/hook_low/00_S',
  },
  {
    key: 'tie',
    verb: 'tie(cord, hook, shaft)',
    requirement: 'High-tensile flexible binding wrapping two rigid shafts coaxially to beat a 42 cm ceiling.',
    whyWork: 'Braided fishing line binds a 32 cm gaff hook and folding ruler into a 58 cm pole.',
    whyFail: 'Perished brittle rubber band snaps under tension and fails to join the shafts.',
    playScene: 'atom/tie_hook_high/00_S',
  },
] as const

const PHYSICS_STATIONS = [
  {
    src: '/blog-assets/tease/visuals/hammer.webp',
    alt: 'Brittle cover shattered into Voronoi shards on the studio oak workbench',
    metric: 'Rigid impact & breakable welds',
    detail: 'MuJoCo 4.1 250 Hz contact · 10-piece Voronoi fracture',
  },
  {
    src: '/blog-assets/tease/visuals/fluid.webp',
    alt: 'Real-time 3D flowing water pouring into buoyancy cylinder and floating cork to rim',
    metric: '3D PBF water & Archimedes buoyancy',
    detail: 'Continuous fluid transfer · porous drain-hole leak physics',
  },
  {
    src: '/blog-assets/tease/visuals/k8_012.webp',
    alt: 'Sculpted hinged kettles, bamboo steamers, and wax-sealed crocks on the workbench',
    metric: 'Spatial heat & articulated hinges',
    detail: 'Continuous thermal softening · spring-damped hinge lids',
  },
  {
    src: '/blog-assets/tease/visuals/k8_000.webp',
    alt: '7-DOF Franka Emika Panda arm constrained below cyan 42 cm ceiling ring beside tall shelf',
    metric: '42 cm gantry IK & helical lashing',
    detail: 'Obstacle-aware 7-DOF Panda · coaxial rope-bound extensions',
  },
] as const

const BENCHMARK_PILLARS = [
  { figure: '455', label: 'MuJoCo-verified 3D tables', note: '5 sandboxes, 240 paired atoms, and 210 multi-step chains — 100% real multi-part physics online.' },
  { figure: '895', label: 'Blender Cycles PBR assets', note: '740+ everyday non-typical tools & sabotaged lures plus 149 articulated multi-part Cycles mechanisms.' },
  { figure: '149', label: 'Articulated Cycles mechanisms', note: 'Real multi-part hinged tins, Voronoi-shattering domes, wax-sealed chests, pipes, buoyancy tubes & high perches.' },
  { figure: '240', label: 'Paired atom tables', note: 'Matched solvable (_S) and unsolvable (_N) tables across all 8 physical affordances — 0 shortcut leaks.' },
  { figure: '210', label: 'Causal chains (k = 2..8)', note: 'Unique-atom DAG compositions where every intermediate tool sits physically inside an upstream container from t = 0.' },
  { figure: '5 + 8×8', label: 'HDRI rooms & streams', note: '5 real Blender Cycles HDRI rooms (Studio, Interior, Courtyard, Forest, Sunrise) + 8 continual streams.' },
] as const

const STREAM_STAGES = [
  { code: 'S1', title: 'Atoms & None()', desc: 'Non-typical single-step primitives + matched unsolvable traps', scene: 'atom/poke_direct/04_N' },
  { code: 'S2', title: 'Craft-Use', desc: 'Trimming branches or freeing tools before downstream pipe/lever actions', scene: 'composite/k4/008' },
  { code: 'S3', title: '42 cm Reach-Lash', desc: 'Ceiling-limited high perches demanding coaxial rope lashing', scene: 'composite/k3/010' },
  { code: 'S4–S7', title: 'k = 2 → k = 8', desc: 'Deepening multi-container DAG chains combining up to all 8 atoms', scene: 'composite/k8/000' },
  { code: 'S8', title: 'Mixed Transfer', desc: 'Unseen object pairings & abstention calibration without forgetting', scene: 'composite/k8/012' },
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
              <span>All 455 tables &amp; 8 streams playable live</span>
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
                Open Full 3D Human-Play Studio (455 tables · 8 streams)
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

function AtomsExhibit() {
  const [pairs, setPairs] = useState<AtomShowcasePair[]>([])
  const [pairIdxByAtom, setPairIdxByAtom] = useState<Record<string, number>>({})

  useEffect(() => {
    let alive = true
    void fetchJsonGz<AtomShowcasePair[]>(`${PLAY_BASE}/atoms_showcase.json.gz`)
      .then(items => { if (alive) setPairs(items) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  return (
    <Exhibit id="atoms" spec={teaseEssay.exhibits.atoms} essay={teaseEssay}>
      {({ tab }) => {
        const spec = ATOM_SPECS[tab] ?? ATOM_SPECS[0]
        const atomPairs = pairs.filter(p => p.atom === spec.key && Boolean(p.working) && Boolean(p.lure))
        const pIdx = pairIdxByAtom[spec.key] ?? 0
        const activePair = atomPairs[pIdx % Math.max(1, atomPairs.length)] ?? null
        return (
          <div className="tease-atoms-box">
            <Suspense fallback={<div className="tease-atom-3d-fallback">Loading 3D Cycles pair…</div>}>
              <AtomPair3D pair={activePair} />
            </Suspense>
            {atomPairs.length > 1 && (
              <div className="tease-pair-switcher" role="group" aria-label="Switch example object pairs">
                {atomPairs.map((p, idx) => (
                  <button
                    key={`${p.working.asm_id}_${p.lure.asm_id}`}
                    type="button"
                    className="tease-pair-pill"
                    data-active={idx === (pIdx % atomPairs.length) || undefined}
                    onClick={() => setPairIdxByAtom(prev => ({ ...prev, [spec.key]: idx }))}
                  >
                    {p.working.label_en} vs. {p.lure.label_en}
                  </button>
                ))}
              </div>
            )}
            <div className="tease-atom-meta">
              <div className="tease-atom-row">
                <span className="tease-meta-k">Action primitive</span>
                <code className="tease-code">{spec.verb}</code>
              </div>
              <div className="tease-atom-row">
                <span className="tease-meta-k">Physical requirement</span>
                <span>{activePair?.req || spec.requirement}</span>
              </div>
              <div className="tease-atom-grid">
                <div className="tease-atom-note is-ok">
                  <span className="tease-meta-k">Why the substitute works</span>
                  <p>{activePair?.why_w || spec.whyWork}</p>
                </div>
                <div className="tease-atom-note is-lure">
                  <span className="tease-meta-k">Why the lure fails</span>
                  <p>{activePair?.why_l || spec.whyFail}</p>
                </div>
              </div>
              <div className="tease-atom-foot">
                <Link className="site-text-link" to={`/blog/tease/play/?scene=${encodeURIComponent(spec.playScene)}`}>
                  Try {spec.key} live in Human-Play Studio
                </Link>
              </div>
            </div>
          </div>
        )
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
              to={`/blog/tease/play/?scene=${encodeURIComponent(st.scene)}&stream=stream_01`}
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
