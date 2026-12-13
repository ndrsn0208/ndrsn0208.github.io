import type { Essay } from '../essay/types'

/* TEASE — Under Active Development conceptual introduction & full 773-table, 854-object 3D Human-Play preview. */

export const teaseEssay: Essay = {
  id: 'tease',
  path: '/blog/tease/',
  name: 'TEASE',
  headline: 'Test-time physical reasoning and non-typical tool use in a live 3D workbench',
  description: 'An interactive preview of TEASE (under active development): 773 playable 3D tables, 854 distinct Blender Cycles PBR objects (from a 1,083-asset library), 279 sculpted before/after mechanisms, 5 Cycles HDRI rooms, and 8 continual streams.',
  date: '2026-12-13',
  authors: [{ name: 'Zekun Wang' }],
  authorNote: 'Under active development · Full 773-table, 854-object 3D Human-Play preview',
  affiliation: 'Georgia Institute of Technology',
  links: [
    { label: 'Launch 3D Human-Play Studio (773 tables)', href: '/blog/tease/play/' },
  ],
  summary: [
    'TEASE is an embodied benchmark currently **under active development** for testing whether an agent can reason about physical affordances at test time rather than recite canonical object labels.',
    'Every table places everyday objects drawn from a **1,083-asset Blender Cycles PBR library** (854 distinct objects active across the suite: 575 everyday items and 279 sculpted before/after mechanisms) onto a shared oak workbench. Canonical tools are deliberately sabotaged — a perforated colander, a foam bat, a cracked tyre lever, a burnt-out candle stub — while an unlikely everyday substitute quietly satisfies the exact physical requirement.',
    'Rather than publishing premature model scoreboards while the benchmark is evolving, this page introduces the core design and opens the **complete 773-table, 8-stream browser Human-Play Studio** with lossless UV-preserving Cycles meshes and 5 switchable HDRI lighting rooms on desktop and mobile.',
  ],
  lead: 'studio',
  sections: [
    {
      id: 'atoms',
      label: 'Eight atoms',
      heading: 'What does an agent have to recognize beyond object names?',
      blocks: [
        { p: 'Language-heavy benchmarks often allow agents to map category names directly to actions: see a hammer, choose pound; see scissors, choose cut. That shortcut fails the moment a scene violates textbook stereotypes — the classic **functional fixedness** trap first studied by Duncker [cite:duncker1945].' },
        { p: 'TEASE structures physical interaction around **eight affordance atoms** — pounding brittle shells, prying fastened lids, cutting bindings or packaging, melting wax and ice locks, carrying liquid, poking through narrow bores, hooking across low gaps or high perches, and lashing shafts or tying bundles. Across **575 distinct everyday Blender Cycles objects**, every working tool is a non-typical substitute paired against visually deceptive broken lures.' },
        { exhibit: 'atoms' },
        { p: 'Crucially, all 240 single-step atom tables are constructed in **matched solvable (_S) and unsolvable (_N) pairs**. On an unsolvable table, every candidate object violates at least one physical constraint — too light to fracture clay, too flexible to push through a bore, too perforated to hold water — and the right answer is to stop and declare **none()** instead of guessing.' },
      ],
    },
    {
      id: 'physics',
      label: 'Live physics',
      heading: 'Why real-time physical simulation instead of scripted lookup tables?',
      blocks: [
        { p: 'Symbolic lookup tables flatten rich mechanical failure modes into binary flags and easily leave unintended shortcuts. In TEASE, actions are calibrated against continuous physical properties and verified in live simulation: MuJoCo rigid-body contact and breakable welds [cite:todorov2012], 3D flowing fluid and buoyancy [cite:macklin2013], thermal seal melting, and an articulated 7-DOF Franka Emika Panda arm mounted on an overhead gantry.' },
        { exhibit: 'physics' },
        { p: 'Real geometry enforces physical bottlenecks automatically. On height-limited tables, the robot gripper cannot rise above a strict **42 cm ceiling**, making high perches physically unreachable unless the agent first binds two rigid shafts coaxially with cord. On **Craft-Use** tables, no ready-made tool exists yet — the agent must first shatter a glass bottle into a cutting shard or melt a bucket of snow into pourable meltwater.' },
      ],
    },
    {
      id: 'regimes',
      label: 'Composition',
      heading: 'How are multi-step tables composed without shortcuts?',
      blocks: [
        { p: 'Single-step affordances are only the foundation. To test systematic generalization at test time, TEASE composes the eight atoms into **210 multi-step causal chains** spanning k = 2 to k = 8 steps (including 60 Craft-Use tables and 49 42 cm Reach-Lash tables) across **279 distinct sculpted Blender Cycles mechanisms** — every single mechanism modeled in both intact `.before` and solved `.after` physical states.' },
        { p: 'Every prerequisite tool is **physically sealed inside an upstream container** or must be crafted on the workbench rather than spawned off-screen. An agent cannot skip ahead: to unlock a cutting blade sealed inside a dried mud boot or welded plastic drum, it must first solve every upstream physical prerequisite in order.' },
        { exhibit: 'regimes' },
      ],
    },
    {
      id: 'streams',
      label: 'Continual streams',
      heading: 'How does TEASE test continual adaptation across changing objects?',
      blocks: [
        { p: 'Real deployment does not reset an agent after every isolated puzzle. Alongside the 453 core tables, TEASE organizes **8 continual streams × 8 progressive stages (320 dedicated stream tables)** that gradually unlock new physical atoms, unsolvable abstention traps, craft-use transformations, 42 cm reach-lashing, and deepening causal chains.' },
        { exhibit: 'streams' },
        { p: 'Across stages, the underlying **physical principles stay invariant** while visual categories, sculpted containers, and everyday objects change continuously across our 854-object library — separating genuine test-time physical skill transfer from surface memorization.' },
      ],
    },
    {
      id: 'play',
      label: 'Human play',
      heading: 'Explore all 773 tables and 854 Blender Cycles objects in your browser',
      blocks: [
        { p: 'The best sanity check for an embodied physical benchmark is sitting at the workbench yourself. The standalone **Human-Play Studio** includes the complete 773-table universe — 3 open sandboxes, 240 paired solvable/unsolvable atoms, 210 k = 2..8 causal chains, and 320 continual stream tables across 8 streams — streaming lossless UV-preserving Meshopt GLBs, crisp 512px WebP Cycles PBR maps, 5 switchable real Blender Cycles HDRI rooms, bilingual EN/中文 switching, and a 360-degree close-up inspector on desktop and mobile.' },
        { p: '**Status: Under active development.** Multi-model evaluation baselines, continual test-time adaptation protocols, dataset packaging, and the full paper are actively underway. Everything on this page and in the studio reflects the live development build.' },
      ],
    },
  ],
  exhibits: {
    studio: {
      title: 'TEASE 3D Human-Play Workbench',
      description: 'Interactive preview of the complete 773-table, 854-object TEASE 3D studio workbench with 5 Blender Cycles HDRI lighting rooms and direct launch into Human-Play.',
      wide: true,
      tabs: ['All-8-Atoms Sandbox', 'k=8 Causal Chain #000', 'Craft-Use & Meltwater'],
      tabsLabel: 'Preview scenes on the workbench',
      notes: [
        'Every object and sculpted mechanism (.before and .after states) streams live in WebGL via border-locked quadric-decimated Meshopt GLBs and 512px WebP Cycles PBR maps (albedo, ORM, normal, emissive, and glass transmission) with 5 real Blender Cycles HDRI environments.',
        'Fully responsive on desktop and mobile: portrait phone viewports auto-frame the entire oak workbench with a non-overlapping thumb-friendly control dock and bottom-sheet table browser.',
      ],
    },
    atoms: {
      title: 'Eight physical affordances: non-typical working objects vs. deceptive lures',
      description: 'Side-by-side live 3D Blender Cycles models pairing each physical affordance with multiple non-typical everyday substitutes and sabotaged typical lures.',
      wide: true,
      tabs: ['Pound', 'Pry', 'Cut', 'Heat', 'Contain', 'Poke', 'Hook', 'Tie'],
      tabsLabel: 'Choose one of the eight physical atoms',
      notes: [
        'Use "Next pair" above to cycle through multiple real Blender Cycles working-vs-lure pairs per atom (42 distinct live 3D assets directly inside this exhibit, drawn from the 854-object library). Hover to rotate.',
        'Every atom family pairs solvable (_S) tables with matched unsolvable (_N) negatives where only deceptive lures are present and none() is required.',
      ],
    },
    physics: {
      title: 'Real-time physical interaction primitives',
      description: 'Four physical regimes simulated directly from geometry and material parameters: brittle fracture, 3D flowing fluid and buoyancy, craft-use melting and cutting, and 42 cm ceiling-limited lashing.',
      wide: true,
      steps: [
        { label: 'Fracture', say: 'Heavy dense substitutes deliver enough impact energy to shatter brittle glass bottles, urns, and shells into their real sculpted .after states, while foam bats and cushions bounce off intact.' },
        { label: '3D Fluid', say: 'Watertight vessels scoop from the acrylic water basin and pour continuous 3D droplets into target cavities; perforated colanders and bottomless buckets drain straight back mid-air.' },
        { label: 'Craft-Use', say: 'When no direct tool exists on the table, agents first create one physically — shattering a glass bottle into a sharp cutting shard or melting a bucket of snow into pourable water.' },
        { label: '42 cm Reach', say: 'When the overhead Franka Panda arm is capped at 42 cm, a single short hook stops visibly below the cyan ceiling ring until coaxially lashed to an extension dowel with cord.' },
      ],
      notes: [
        'Every (tool, mechanism, atom) compatibility boundary is calibrated directly from continuous SI physical specs — mass, impact energy, yield torque, blade sharpness, temperature, watertight volume, shaft length, and tensile strength.',
      ],
    },
    regimes: {
      title: 'TEASE full-universe scale and asset diversity',
      description: 'Overview of the complete benchmark currently under active development: 854 distinct Blender Cycles objects (from a 1,083-asset library), 279 sculpted before/after mechanisms, 773 playable tables, and 5 Cycles HDRI rooms.',
      wide: true,
      notes: [
        'Numbers reflect the live TEASE development build playable right now in the browser studio. Model evaluation scoreboards are intentionally omitted while protocols and baselines remain under active development.',
      ],
    },
    streams: {
      title: 'Eight-stage continual adaptation stream progression',
      description: 'How each of the 8 continual learning streams (320 tables total) progresses from single-atom primitives and abstention to craft-use, 42 cm reach-lashing, and full 8-atom composition.',
      wide: true,
      steps: [
        { label: 'S1–S2 Atoms', say: 'Progressive introduction of non-typical single-step affordances paired with unsolvable none() calibration tables.' },
        { label: 'S3–S4 Craft', say: 'Expanding active atom set plus Craft-Use prerequisites and nested sealed containers.' },
        { label: 'S5–S6 Reach', say: 'Strict 42 cm gripper ceiling tables requiring coaxial rope lashing alongside deepening k=3..5 chains.' },
        { label: 'S7 Multi-step', say: 'Deep unique-atom causal DAG chains combining 6–7 distinct sculpted mechanisms.' },
        { label: 'S8 Full 8-Atom', say: 'Complete 8-atom transfer across unseen everyday object combinations and fresh abstention traps.' },
      ],
      notes: [
        'Open the Streams (8×8 · 320) tab inside the Human-Play Studio to play through any of the 8 streams stage by stage with saved local progress.',
      ],
    },
  },
  papers: [],
  references: [
    {
      id: 'duncker1945',
      title: 'On Problem-Solving',
      url: 'https://doi.org/10.1037/h0093599',
      detail: 'Karl Duncker. Psychological Monographs, 58(5), 1945. Classic study of functional fixedness in human tool use.',
    },
    {
      id: 'todorov2012',
      title: 'MuJoCo: A physics engine for model-based control',
      url: 'https://doi.org/10.1109/IROS.2012.6386109',
      detail: 'Emanuel Todorov, Tom Erez, and Yuval Tassa. IEEE/RSJ IROS, 2012.',
    },
    {
      id: 'macklin2013',
      title: 'Position Based Fluids',
      url: 'https://doi.org/10.1145/2461912.2461984',
      detail: 'Miles Macklin and Matthias Müller. ACM Transactions on Graphics (SIGGRAPH), 2013.',
    },
  ],
  image: '/blog-assets/tease/share/essay.png',
  imageAlt: 'TEASE: Test-Time Embodied Agent Systematicity Evaluation — under active development with a full 773-table, 854-object 3D Human-Play Studio.',
}
