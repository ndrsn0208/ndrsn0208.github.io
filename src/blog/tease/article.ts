import type { Essay } from '../essay/types'

/* TEASE — Under Active Development conceptual introduction & complete 455-table 3D Human-Play preview. */

export const teaseEssay: Essay = {
  id: 'tease',
  path: '/blog/tease/',
  name: 'TEASE',
  headline: 'Test-time physical reasoning and non-typical tool use in a live 3D workbench',
  description: 'An interactive preview of TEASE (under active development): 455 real-time 3D physical tables and 8 continual streams testing non-typical tool use, multi-step causal composition, and honest abstention.',
  date: '2026-12-13',
  authors: [{ name: 'Zekun Wang' }],
  authorNote: 'Under active development · Full 455-table 3D Human-Play preview',
  affiliation: 'Georgia Institute of Technology',
  links: [
    { label: 'Launch 3D Human-Play Studio (455 tables)', href: '/blog/tease/play/' },
  ],
  summary: [
    'TEASE is an embodied benchmark currently **under active development** for testing whether an agent can reason about physical affordances at test time rather than recite canonical object labels.',
    'Every table places everyday objects on a shared oak workbench inside a live physics engine. Canonical tools are deliberately sabotaged — a perforated colander, a foam bat, a snapped wire hanger, an unlit candle — while an unlikely everyday substitute quietly satisfies the exact mechanical requirement.',
    'Rather than publishing premature model scoreboards while the benchmark is evolving, this page introduces the full design and opens the **complete 455-table, 8-stream browser Human-Play Studio** so you can inspect the objects and solve every split directly on desktop or mobile.',
  ],
  lead: 'studio',
  sections: [
    {
      id: 'atoms',
      label: 'Eight atoms',
      heading: 'What does an agent have to recognize beyond object names?',
      blocks: [
        { p: 'Language-heavy benchmarks often allow agents to map category names directly to actions: see a hammer, choose pound; see scissors, choose cut. That shortcut fails the moment a scene violates textbook stereotypes — the classic **functional fixedness** trap first studied by Duncker [cite:duncker1945].' },
        { p: 'TEASE structures physical interaction around **eight affordance atoms** — pounding brittle shells, prying fastened lids, cutting bindings or branches, melting wax and ice seals, carrying liquid, poking through narrow bores, hooking across low gaps or high perches, and lashing two short shafts into an extended reach pole. Across **895 Blender Cycles PBR assets** (740+ everyday tools and deceptive lures plus 149 articulated multi-part mechanisms), every working tool is a non-typical everyday substitute paired against sabotaged canonical lures.' },
        { exhibit: 'atoms' },
        { p: 'Crucially, all 240 single-step atom tables are constructed in **matched solvable (_S) and unsolvable (_N) pairs**. On an unsolvable table, every candidate object violates at least one physical constraint — too light to fracture clay, too flexible to push through a pipe, too perforated to hold water — and the right answer is to stop and declare **none()** instead of guessing.' },
      ],
    },
    {
      id: 'physics',
      label: 'Live physics',
      heading: 'Why real-time physical simulation instead of scripted lookup tables?',
      blocks: [
        { p: 'Symbolic lookup tables flatten rich mechanical failure modes into binary flags and easily leave unintended shortcuts. In TEASE, actions execute through continuous physical simulation: MuJoCo 4.1 rigid-body contact and breakable weld bonds [cite:todorov2012], real-time 3D Position-Based Fluids with Archimedes buoyancy [cite:macklin2013], spatial heat conduction, and an articulated 7-DOF Franka Emika Panda arm mounted on an overhead gantry.' },
        { exhibit: 'physics' },
        { p: 'Real geometry enforces physical bottlenecks automatically. On height-limited tables, the robot gripper cannot rise above a strict **42 cm ceiling**, making a 74 cm perch physically unreachable unless the agent first binds two rigid shafts coaxially with cord. Likewise, a bamboo rod with intact side branches collides with a narrow pipe mouth until trimmed cleanly with a sharp blade.' },
      ],
    },
    {
      id: 'regimes',
      label: 'Composition',
      heading: 'How are multi-step tables composed without shortcuts?',
      blocks: [
        { p: 'Single-step affordances are only the foundation. To test systematic generalization at test time, TEASE composes the eight atoms into **210 unique-atom causal chains** spanning k = 2 to k = 8 steps across **149 articulated multi-part Blender Cycles mechanisms** — shatterable glass domes and ceramic vaults, hinged tins and crates, wax- and ice-sealed vessels, strapped bundles, low-clearance alcoves, hollow pipes, buoyancy tubes, and 75 cm tall stands — with zero static mesh swaps.' },
        { p: 'Every prerequisite tool is **physically sealed inside an upstream container** on the workbench rather than hidden off-screen. An agent cannot skip ahead: to unlock a cutting blade tucked under a radiator alcove, it must first hook the sliding tray out; to melt a wax-sealed crock holding a heavy cobblestone, it must first float a lit heat source up a buoyancy cylinder with a watertight vessel.' },
        { exhibit: 'regimes' },
      ],
    },
    {
      id: 'streams',
      label: 'Continual streams',
      heading: 'How does TEASE test continual adaptation across changing objects?',
      blocks: [
        { p: 'Real deployment does not reset an agent after every isolated puzzle. Alongside standalone tables, TEASE organizes **8 continual streams × 8 progressive stages** where an agent encounters non-typical atoms, abstention traps, craft-use branch trimming, 42 cm reach-lashing, and deepening causal chains in sequence.' },
        { exhibit: 'streams' },
        { p: 'Across stages, the underlying **physical principles stay invariant** while visual categories, containers, and object instances change continuously — separating genuine test-time physical skill transfer from brittle surface memorization.' },
      ],
    },
    {
      id: 'play',
      label: 'Human play',
      heading: 'Explore all 455 tables and 8 streams in your browser',
      blocks: [
        { p: 'The best sanity check for an embodied physical benchmark is sitting at the workbench yourself. The standalone **Human-Play Studio** includes the complete active suite — 5 open sandboxes, 240 paired solvable/unsolvable atoms, 210 zero-shortcut k = 2..8 causal chains, and all 8 continual streams — running client-side in WebGL on desktop and mobile with lossless border-locked `gltfpack` Cycles meshes, 512px WebP PBR maps, 5 switchable Cycles HDRI rooms, bilingual EN/中文 switching, and a 360-degree object inspector.' },
        { p: '**Status: Under active development.** Multi-model evaluation baselines, continual test-time adaptation protocols, dataset packaging, and the full paper are actively underway. Everything on this page and in the studio reflects the live development build.' },
      ],
    },
  ],
  exhibits: {
    studio: {
      title: 'TEASE 3D Human-Play Workbench',
      description: 'Interactive preview of the complete 455-table, 8-stream TEASE 3D studio workbench with direct launch into the browser Human-Play Studio.',
      wide: true,
      tabs: ['Contain · Helmet vs Colander', 'k=8 Reach-Lash #01', 'k=8 Reach-Lash #13'],
      tabsLabel: 'Preview scenes on the workbench',
      notes: [
        'The browser Human-Play Studio ships all 455 real-physics multi-part tables and 8 continual streams client-side in WebGL with lossless border-locked gltfpack Cycles PBR meshes, 512px WebP maps, 5 switchable Blender Cycles HDRI rooms, articulated 7-DOF Franka Panda gantry motion, all eight verbs plus none(), and a 360-degree close-up inspector.',
        'Fully responsive on desktop and mobile: portrait phone viewports auto-frame the entire oak workbench with a non-overlapping thumb-friendly control dock and bottom-sheet table browser.',
      ],
    },
    atoms: {
      title: 'Eight physical affordances: non-typical working objects vs. deceptive lures',
      description: 'Side-by-side live 3D Blender Cycles models pairing each physical affordance with a working non-typical everyday object and a sabotaged typical lure.',
      wide: true,
      tabs: ['Pound', 'Pry', 'Cut', 'Heat', 'Contain', 'Poke', 'Hook', 'Tie'],
      tabsLabel: 'Choose one of the eight physical atoms',
      notes: [
        'All 24 side-by-side pairs (3 per atom) are loaded directly from the live 895-asset Blender Cycles PBR catalog via lossless border-locked gltfpack GLBs and 512px WebP texture maps. Hover to rotate.',
        'Every atom family pairs solvable (_S) tables with matched unsolvable (_N) negatives where only deceptive lures are present and none() is required.',
      ],
    },
    physics: {
      title: 'Real-time physical interaction primitives',
      description: 'Four physical regimes simulated directly from geometry and material parameters: brittle fracture, 3D flowing fluid and buoyancy, thermal seal melting, and 42 cm ceiling-limited lashing.',
      wide: true,
      steps: [
        { label: 'Fracture', say: 'Heavy dense substitutes deliver enough impact impulse to shatter brittle glass or terracotta covers into tumbling Voronoi shards, while foam and hollow lures bounce off intact.' },
        { label: '3D Fluid', say: 'Watertight vessels scoop and pour continuous 3D fluid streams that float corks by Archimedes buoyancy; perforated colanders drain straight back into the basin mid-air.' },
        { label: 'Thermal & Hinge', say: 'Glowing heat sources conduct warmth into wax or ice seals until they melt away and release spring-hinged lids; cold lookalikes never raise seal temperature.' },
        { label: '42 cm Reach', say: 'When the overhead Franka Panda arm is capped at 42 cm, a single 32 cm hook stops visibly short of a 74 cm perch until coaxially lashed to an extension shaft.' },
      ],
      notes: [
        'All 455 tables pass automated 5-stage physical verification: geometry clearance, obstacle-aware 7-DOF IK reachability, container airtightness, and zero-shortcut probing.',
      ],
    },
    regimes: {
      title: 'TEASE benchmark structure and zero-shortcut verification',
      description: 'Overview of the complete benchmark currently under active development: 895 Cycles PBR assets, 149 articulated multi-part mechanisms, 240 paired atoms, 210 k=2..8 causal chains, 5 HDRI rooms, and 8 continual streams.',
      wide: true,
      notes: [
        'Numbers reflect the live TEASE v3 development build. Model evaluation scoreboards are intentionally omitted while protocols and baselines remain under active development.',
      ],
    },
    streams: {
      title: 'Eight-stage continual adaptation stream progression',
      description: 'How each of the 8 continual learning streams progresses from non-typical single-step atoms and abstention to craft-use, 42 cm reach-lashing, and full 8-atom composition.',
      wide: true,
      steps: [
        { label: 'S1 Atoms', say: 'Non-typical single-step affordances paired with unsolvable none() calibration tables.' },
        { label: 'S2 Craft', say: 'Craft-use prerequisites such as trimming protruding branches before a rod can clear a pipe bore.' },
        { label: 'S3 Reach', say: 'Strict 42 cm gripper ceiling tables requiring coaxial rope lashing to extend reach.' },
        { label: 'S4–S7 k=2..8', say: 'Progressively deeper unique-atom causal chains with nested sealed containers up to all 8 atoms.' },
        { label: 'S8 Transfer', say: 'Mixed continual transfer across unseen object combinations and fresh abstention traps.' },
      ],
      notes: [
        'Open the Streams (8×8) tab inside the Human-Play Studio to play through any of the 8 streams stage by stage with saved local progress.',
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
  imageAlt: 'TEASE: Test-Time Embodied Agent Systematicity Evaluation — under active development with a full 455-table 3D Human-Play Studio.',
}
