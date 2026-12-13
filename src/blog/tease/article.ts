import type { Essay } from '../essay/types'

/* TEASE — Under Active Development conceptual introduction & interactive 3D Human-Play preview. */

export const teaseEssay: Essay = {
  id: 'tease',
  path: '/blog/tease/',
  name: 'TEASE',
  headline: 'Test-time physical reasoning and non-typical tool use in a live 3D workbench',
  description: 'An interactive preview of TEASE (under active development): a real-time 3D physical benchmark testing non-typical tool use, functional fixedness, multi-step causal composition, and honest abstention.',
  date: '2026-12-13',
  authors: [{ name: 'Zekun Wang' }],
  authorNote: 'Under active development · Interactive Human-Play preview',
  affiliation: 'Georgia Institute of Technology',
  links: [
    { label: 'Launch 3D Human-Play Studio', href: '/blog/tease/play/' },
  ],
  summary: [
    'TEASE is an embodied benchmark currently **under active development** for testing whether an agent can reason about physical affordances at test time rather than recite canonical object labels.',
    'Every table places everyday objects on a shared oak workbench inside a live physics engine. Canonical tools are deliberately sabotaged — a perforated colander, a foam bat, a snapped wire hanger, an unlit candle — while an unlikely everyday substitute quietly satisfies the exact mechanical requirement.',
    'Rather than publishing premature scoreboards while the benchmark is evolving, this page introduces the core design and opens a **live client-side 3D Human-Play Studio** so you can inspect the objects and solve curated single-step and multi-step tables directly in your browser.',
  ],
  lead: 'studio',
  sections: [
    {
      id: 'atoms',
      label: 'Eight atoms',
      heading: 'What does an agent have to recognize beyond object names?',
      blocks: [
        { p: 'Language-heavy benchmarks often allow agents to map category names directly to actions: see a hammer, choose pound; see scissors, choose cut. That shortcut breaks down the moment an unfamiliar scene violates textbook stereotypes.' },
        { p: 'TEASE structures interaction around **eight physical affordances** — pounding brittle shells, prying fastened lids, cutting bindings or branches, melting wax and ice seals, carrying liquid, poking through narrow bores, hooking across low gaps or high perches, and lashing two short shafts into an extended reach pole. Across 391 Blender Cycles PBR assets, every working tool is a non-typical everyday substitute paired against deceptive broken lures.' },
        { exhibit: 'atoms' },
        { p: 'Crucially, every single-step atom is built in **matched solvable and unsolvable pairs**. On an unsolvable table, every candidate object fails at least one physical constraint — too light to fracture clay, too flexible to push through a pipe, too perforated to hold water — and the right answer is to stop and declare **none()** instead of guessing.' },
      ],
    },
    {
      id: 'physics',
      label: 'Live physics',
      heading: 'Why real-time physical simulation instead of scripted lookup tables?',
      blocks: [
        { p: 'A symbolic lookup table can easily hide loopholes and flatten rich mechanical failure modes into binary flags. In TEASE, every action executes through continuous dynamics: MuJoCo 4.1 rigid-body contact and breakable weld bonds, real-time 3D Position-Based Fluids with Archimedes buoyancy, spatial heat conduction, and a 7-DOF Franka Emika Panda arm mounted on an overhead gantry.' },
        { exhibit: 'physics' },
        { p: 'Real geometry also enforces genuine physical bottlenecks. On height-limited tables, the robot gripper cannot rise above a strict **42 cm ceiling**, making a 74 cm perch physically unreachable unless the agent first binds two rigid shafts coaxially with cord. Likewise, a bamboo rod with intact side branches collides with a narrow pipe mouth until trimmed cleanly with a sharp edge.' },
      ],
    },
    {
      id: 'regimes',
      label: 'Composition',
      heading: 'How are multi-step tables composed without shortcuts?',
      blocks: [
        { p: 'Single-step affordances are only the foundation. To test systematic generalization at test time, TEASE composes the eight atoms into **unique-atom causal chains** from k = 2 up to k = 8 steps, spanning 47 sculpted non-box mechanisms — clay urns, biscuit tins, waxed stoneware crocks, netted oak barrels, low radiator alcoves, narrow acrylic pipes, buoyancy tubes, and tall display stands.' },
        { p: 'Each prerequisite tool is **physically sealed inside an upstream container** on the workbench rather than hidden off-screen. An agent cannot skip ahead: to unlock a cutting blade hidden under a radiator alcove, it must first hook the sliding tray out; to melt a wax-sealed crock holding a heavy stone, it must first float a lit heat source up a buoyancy cylinder using a watertight vessel.' },
        { exhibit: 'regimes' },
        { p: 'Beyond isolated tables, the suite includes **continual multi-stage streams** (8 streams × 8 stages) where the same physical primitives reappear across changing object instances, testing whether test-time adaptation transfers physical principles across novel appearances without forgetting.' },
      ],
    },
    {
      id: 'play',
      label: 'Human play',
      heading: 'Try the workbench directly in your browser',
      blocks: [
        { p: 'The best way to evaluate whether a physical benchmark makes sense is to sit at the workbench yourself. The standalone **Human-Play Studio** bundles 25 curated tables — three open sandboxes, ten paired solvable/unsolvable atoms, and twelve zero-shortcut k = 2 to k = 8 causal chains — rendered directly in WebGL with real Blender Cycles meshes, studio HDRI lighting, and a 360-degree object inspector.' },
        { p: '**Status: Under active development.** Full benchmark evaluation suites, multi-model baselines, continual-adaptation protocols, and the public release are currently in progress. Expect the task library, simulator details, and write-up to evolve as development continues.' },
      ],
    },
  ],
  exhibits: {
    studio: {
      title: 'TEASE 3D Human-Play Workbench',
      description: 'Interactive preview of the TEASE 3D studio workbench with curated single-step atoms, k=2..8 causal chains, and a direct launch into the browser Human-Play Studio.',
      wide: true,
      tabs: ['Contain · Helmet vs Colander', 'k=8 Reach-Lash #01', 'k=8 Reach-Lash #13'],
      tabsLabel: 'Preview scenes on the workbench',
      notes: [
        'The browser Human-Play Studio runs 100% client-side in WebGL with quantized Blender Cycles PBR meshes, studio HDRI reflections, interactive physics for all eight verbs plus none(), and a 360-degree close-up object inspector.',
        'Switch between English and Chinese inside the studio at any time, or jump straight into any curated table from the quick-launch chips above.',
      ],
    },
    atoms: {
      title: 'Eight physical affordances: non-typical working objects vs. deceptive lures',
      description: 'Side-by-side live 3D Blender Cycles models pairing each physical affordance with a working non-typical everyday object and a sabotaged typical lure.',
      wide: true,
      tabs: ['Pound', 'Pry', 'Cut', 'Heat', 'Contain', 'Poke', 'Hook', 'Tie'],
      tabsLabel: 'Choose one of the eight physical atoms',
      notes: [
        'Both 3D models shown above are loaded directly from the live 391-asset Blender Cycles PBR catalog (real quantized triangle meshes and baked UV texture maps). Hover to spin.',
        'Every atom family pairs solvable tables with matched unsolvable negatives where only deceptive lures are present and none() is required.',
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
        'All 455 full-suite tables pass automated 5-stage physical verification: geometry clearance, obstacle-aware 7-DOF IK reachability, container airtightness, and zero-shortcut probing.',
      ],
    },
    regimes: {
      title: 'TEASE benchmark structure and zero-shortcut verification',
      description: 'Overview of the benchmark splits currently under active development: 391 Cycles PBR assets, 47 sculpted mechanisms, 240 paired atoms, 210 k=2..8 causal chains, and 8 continual streams.',
      wide: true,
      notes: [
        'Numbers reflect the current active development build of TEASE v3. No model evaluation tables are published yet while tasks and continual evaluation protocols remain under active refinement.',
      ],
    },
  },
  papers: [],
  references: [],
  image: '/blog-assets/tease/share/essay.png',
  imageAlt: 'TEASE: Test-Time Embodied Agent Systematicity Evaluation — under active development with an interactive 3D Human-Play Studio.',
}
