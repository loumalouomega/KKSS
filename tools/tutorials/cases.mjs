// Shared by case generation, solver verification, documentation and UI captures.
const assignment = (conditionId, smpPath, values = {}) => ({ conditionId, smpPath, values });
const material = (smpPath, lawId, values) => ({ smpPath, lawId, values });

// Mok benchmark (Mok 2001, Valdés 2007; Kratos's fsi_mok validation case) in
// millimetres. The convergent ramp in the source case has no analytic
// definition — its boundary mesh is the geometry — so it is drawn through 28
// stations read off that boundary, each within 0.01 mm of it.
const mokRamp = [
  [505.000, 0.000], [533.140, 11.360], [563.990, 23.800], [593.140, 35.560],
  [622.630, 47.460], [651.430, 59.080], [684.090, 72.260], [714.760, 84.640],
  [749.090, 98.490], [779.600, 110.800], [813.220, 124.370], [849.920, 139.180],
  [877.790, 150.420], [905.660, 161.670], [933.530, 172.910], [961.400, 184.160],
  [989.270, 195.400], [1017.150, 206.650], [1045.020, 217.900], [1072.890, 229.140],
  [1100.760, 240.390], [1128.630, 251.630], [1156.500, 262.880], [1193.700, 276.440],
  [1232.000, 286.930], [1270.900, 294.530], [1310.300, 298.810], [1350.000, 300.000],
];
// Channel boundary counterclockwise: bottom-left along the base to the wall
// slot, up and over the slot, down and along the ramp, then the flat bottom
// at y = 300, the outlet riser, the slip top and the inlet side. Edge ids
// follow this order: 0 base, 1/2/3 the slot, 4..30 the ramp, 31 flat bottom,
// 32 outlet, 33 top, 34 inlet; the wall's bottom line added next is 35.
const mokFluid = [[0, 0], [500, 0], [500, 250], [505, 250], ...mokRamp, [1750, 300], [1750, 500], [0, 500]];
const mokPoints = mokFluid.map(([x, y]) => [x, y, 0]);

// Quarter plate with a corner hole (item 44): outline from (R, 0) along the
// bottom symmetry edge to (W/2, 0), up the loaded edge, across the free top,
// down the left symmetry edge to (0, R), then the quarter arc back to (R, 0).
const plateHolePoints = (() => {
  const R = 10, W = 50, H = 100, arcSegments = 16;
  const pts = [[R, 0, 0], [W, 0, 0], [W, H, 0], [0, H, 0], [0, R, 0]];
  for (let i = 1; i < arcSegments; i++) {
    const a = Math.PI / 2 - (i / arcSegments) * Math.PI / 2;
    pts.push([R * Math.cos(a), R * Math.sin(a), 0]);
  }
  return pts;
})();

const cantileverStatic = (id, title, size) => ({
  id, title: id === 'structural' ? 'Structural cantilever' : title, problemtype: 'structural',
  publicationPending: id !== 'structural',
  verificationFamily: 'cantilever-three-mesh',
  verificationLevel: id.endsWith('coarse') ? 'coarse' : id.endsWith('fine') ? 'fine' : 'base',
  source: 'cad/examples/STP/block.stp', geometry: `${id}.stp`,
  ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 1, 1] }],
  parts: [{ name: 'Solid', volumes: ['solid-0'] }, { name: 'Support', surfaces: ['face-3'] }, { name: 'Load', surfaces: ['face-1'] }],
  options: { dimension: 3, sizeMin: size, sizeMax: size },
  problem: { analysisType: 'non_linear', endTime: 1, timeStep: 0.125 },
  assignments: [assignment('parts', 'Solid'), assignment('displacement', 'Support', { value: [0, 0, 0], constrained: true }), assignment('surfacePressure', 'Load', { value: 100000 })],
  materials: [material('Solid', 'linear_elastic_3d', { DENSITY: 7850, YOUNG_MODULUS: 210000000000, POISSON_RATIO: 0.3 })],
  field: 'DISPLACEMENT',
});

// A uniform transverse end traction, distinct from the pressure-loaded tutorial.
// SI reference dimensions L × b × h = 36 × 4 × 5 mm. Measure mean end-face -Uz.
const endLoaded = (id, size) => ({
  ...cantileverStatic(id, `End-loaded cantilever (${size} mm mesh)`, size),
  publicationPending: false,
  verificationFamily: 'end-loaded-three-mesh',
  ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [12, 1, 1] }],
  parts: [{ name: 'Solid', volumes: ['solid-0'] }, { name: 'Support', surfaces: ['face-3'] }, { name: 'Load', surfaces: ['face-5'] }],
  problem: { solverType: 'static', analysisType: 'linear', timeStep: 1, endTime: 1 },
  assignments: [
    assignment('parts', 'Solid'),
    assignment('displacement', 'Support', { value: [0, 0, 0], constrained: true }),
    assignment('surfaceLoad', 'Load', { modulus: 10, direction: [0, 0, -1], loadMode: 'total' }),
  ],
});

const generatedHeatBar = (id, title, size) => ({
  id, title: id === 'thermal-generation' ? 'Uniform heat generation between fixed ends' : title, problemtype: 'convectionDiffusion',
  publicationPending: id !== 'thermal-generation',
  verificationFamily: 'generated-heat-three-mesh',
  verificationLevel: id.endsWith('coarse') ? 'coarse' : id.endsWith('fine') ? 'fine' : 'base',
  source: 'cad/examples/STP/block.stp', geometry: `${id}.stp`,
  ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 1, 1] }],
  parts: [{ name: 'Domain', volumes: ['solid-0'] }, { name: 'ColdEnd', surfaces: ['face-3'] }, { name: 'HotEnd', surfaces: ['face-5'] }],
  options: { dimension: 3, sizeMin: size, sizeMax: size },
  problem: { solverType: 'stationary', timeStep: 1, endTime: 1 },
  assignments: [
    assignment('parts', 'Domain'),
    assignment('temperature', 'ColdEnd', { value: 300 }),
    assignment('temperature', 'HotEnd', { value: 300 }),
    assignment('heatFlux', 'Domain', { value: 800000 }),
  ],
  materials: [material('Domain', 'thermal', { DENSITY: 1000, CONDUCTIVITY: 1, SPECIFIC_HEAT: 1000 })],
  field: 'TEMPERATURE',
});

const heatedSlab = (id, title, size) => ({
  id, title, problemtype: 'convectionDiffusion',
  publicationPending: false,
  verificationFamily: 'heated-slab-three-mesh',
  verificationLevel: id.endsWith('coarse') ? 'coarse' : id.endsWith('fine') ? 'fine' : 'base',
  source: 'cad/examples/STP/block.stp', geometry: `${id}.stp`,
  ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 1, 1] }],
  parts: [{ name: 'Domain', volumes: ['solid-0'] }, { name: 'HotFace', surfaces: ['face-5'] }],
  options: { dimension: 3, sizeMin: size, sizeMax: size },
  problem: { solverType: 'stationary', timeStep: 1, endTime: 1 },
  assignments: [
    assignment('parts', 'Domain'),
    assignment('temperature', 'HotFace', { value: 300 }),
    assignment('heatFlux', 'Domain', { value: 800000 }),
  ],
  materials: [material('Domain', 'thermal', { DENSITY: 1000, CONDUCTIVITY: 1, SPECIFIC_HEAT: 1000 })],
  field: 'TEMPERATURE',
});

export const cases = [
  endLoaded('end-loaded-coarse', 1.0),
  endLoaded('end-loaded', 0.7),
  endLoaded('end-loaded-fine', 0.45),
  cantileverStatic('structural-coarse', 'Structural cantilever (coarse mesh)', 1.6),
  cantileverStatic('structural', 'Structural cantilever (base mesh)', 0.8),
  cantileverStatic('structural-fine', 'Structural cantilever (fine mesh)', 0.4),
  {
    id: 'fluid', title: 'Laminar flow around an obstacle', problemtype: 'fluid', planar: true, planarGeometry: 'obstacle',
    obstacle: { widthMm: 2000, heightMm: 600, centerMm: [500, 300], radiusMm: 60, sides: 32 },
    // Section-keyed solver values, as published with the case (monolithic vms);
    // classic VMS + Bossak — the BDF2 scheme SEGVs in the tier4 runtime's
    // Kratos 10.4.3 (fluid_solver.py Predict, first solution step, any thread
    // count; vms with the default or Bossak scheme and vms+no time_scheme key
    // all finish), so the case pins Bossak the same way the FSI case pins
    // its published fluid section.
    problem: { timeStep: 0.1, endTime: 5, echoLevel: 0, maxIterations: 20, elementType: 'vms', timeScheme: 'bossak' },
    assignments: [assignment('parts', 'Domain'), assignment('inlet', 'Inlet', { modulus: 0.1, direction: 'x' }), assignment('outlet', 'Outlet', { value: 0 }), assignment('slip', 'Walls'), assignment('noSlip', 'Obstacle')],
    materials: [material('Domain', 'newtonian_2d', { DENSITY: 1000, DYNAMIC_VISCOSITY: 0.6 })], field: 'VELOCITY',
  },
  {
    id: 'thermal', title: 'Stationary heat conduction', problemtype: 'convectionDiffusion',
    source: 'cad/examples/STP/block.stp', geometry: 'body.stp', ops: [],
    parts: [{ name: 'Domain', volumes: ['solid-0'] }, { name: 'Cold', surfaces: ['face-3'] }, { name: 'Hot', surfaces: ['face-5'] }],
    options: { dimension: 3, sizeMin: 0.8, sizeMax: 0.8 },
    problem: { solverType: 'stationary', timeStep: 1, endTime: 1 },
    assignments: [assignment('parts', 'Domain'), assignment('temperature', 'Cold', { value: 300 }), assignment('temperature', 'Hot', { value: 400 })],
    materials: [material('Domain', 'thermal', { DENSITY: 1000, CONDUCTIVITY: 1, SPECIFIC_HEAT: 1000 })], field: 'TEMPERATURE',
  },
  {
    // Item 43 (b): the same bar with a convective instead of a fixed-temperature
    // end. Exact solution: series resistances L/(kA) + 1/(hA) (verify.py).
    id: 'thermal-convective', title: 'Heat conduction with a convective end', problemtype: 'convectionDiffusion',
    source: 'cad/examples/STP/block.stp', geometry: 'convective-bar.stp',
    ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 1, 1] }],
    parts: [{ name: 'Domain', volumes: ['solid-0'] }, { name: 'ConvectiveEnd', surfaces: ['face-3'] }, { name: 'HotEnd', surfaces: ['face-5'] }],
    options: { dimension: 3, sizeMin: 0.8, sizeMax: 0.8 },
    problem: { solverType: 'stationary', timeStep: 1, endTime: 1 },
    assignments: [
      assignment('parts', 'Domain'),
      assignment('temperature', 'HotEnd', { value: 400 }),
      assignment('thermalFace', 'ConvectiveEnd', { ambientTemperature: 300, addConvection: true, convectionCoefficient: 50, addRadiation: false }),
    ],
    materials: [material('Domain', 'thermal', { DENSITY: 1000, CONDUCTIVITY: 1, SPECIFIC_HEAT: 1000 })], field: 'TEMPERATURE',
  },
  // Uniform generation between fixed ends: exact parabola in verify.py.
  generatedHeatBar('thermal-generation-coarse', 'Generated heat (coarse mesh)', 1.6),
  generatedHeatBar('thermal-generation', 'Generated heat (base mesh)', 0.8),
  generatedHeatBar('thermal-generation-fine', 'Generated heat (fine mesh)', 0.4),
  heatedSlab('heated-slab-coarse', 'Insulated heated slab (coarse mesh)', 1.6),
  heatedSlab('heated-slab', 'Insulated heated slab (base mesh)', 0.8),
  heatedSlab('heated-slab-fine', 'Insulated heated slab (fine mesh)', 0.4),
  {
    // Natural convection in a 50 x 50 mm cavity (roadmap item *Natural
    // convection from a heated vertical plate*): hot left wall (350 K), cold
    // right wall (293.15 K), adiabatic top/bottom, air properties, gravity
    // -y. Checked in verify.py against the MacGregor-Emery vertical-cavity
    // correlation (hot-wall Nusselt number) with a hot/cold wall heat
    // balance. Ra ~ 8e5 at film properties (laminar boundary layers).
    id: 'buoyancy-cavity', title: 'Natural convection in a cavity', problemtype: 'buoyancy',
    cavity: { widthMm: 50, heightMm: 50 },
    source: 'cad/examples/BREP/blank.brep', geometry: 'cavity.brep',
    ops: [{ op: 'addRectangleProfile', center: [25, 25, 0], normal: [0, 0, 1], up: [1, 0, 0], width: 50, height: 50 }],
    options: { dimension: 2, sizeMin: 1, sizeMax: 2.5 },
    problem: { timeStep: 0.25, endTime: 150, echoLevel: 1 },
    assignments: [
      assignment('parts', 'Domain'),
      assignment('noSlip', 'Hot'), assignment('noSlip', 'Cold'), assignment('noSlip', 'Walls'),
      assignment('t_temperature', 'Hot', { value: 350 }),
      assignment('t_temperature', 'Cold', { value: 293.15 }),
      assignment('t_initialTemperature', 'Domain', { value: 293.15 }),
      assignment('pressureConstraints', 'Datum', { value: 0 }),
    ],
    materials: [material('Domain', 'newtonian_2d', { DENSITY: 1.225, DYNAMIC_VISCOSITY: 0.000018, CONDUCTIVITY: 0.024, SPECIFIC_HEAT: 1006 })],
    field: 'TEMPERATURE', timeout: 1200000,
  },
  {
    // Conjugate heat transfer: air forced through a duct over a heated
    // aluminium slab (roadmap item *Heatsink in a duct*). Gravity is off
    // (forced convection): with the Boussinesq force on, the heated-channel
    // circulation makes the fluid Newton iteration diverge within ~20 steps
    // on the pinned runtime and the coupling explodes; with it off the
    // coupled solve converges every step (verified in verify.py by counting
    // the solver's own convergence lines). The mesh resolves the solid
    // (25 mm on a 100 mm slab); coarser interface meshes undershoot at the
    // interface and the mortar redistribution amplifies it.
    id: 'conjugate-channel', title: 'Heated channel (conjugate heat transfer)', problemtype: 'conjugateHeatTransfer',
    cht: { widthMm: 1000, fluidHeightMm: 300, solidHeightMm: 100 },
    source: 'cad/examples/BREP/blank.brep', geometry: 'channel.brep',
    ops: [
      { op: 'addBox', center: [500, 150, 50], size: [1000, 300, 100] },
      { op: 'addBox', center: [500, -50, 50], size: [1000, 100, 100] },
    ],
    options: { dimension: 3, sizeMin: 25, sizeMax: 25 },
    values: { problem: { gravityVector: [0, 0, 0], timeStep: 0.02, endTime: 60, echoLevel: 1 } },
    assignments: [
      assignment('parts', 'Fluid'),
      assignment('inlet', 'Inlet', { modulus: 0.1, direction: 'x' }),
      assignment('outlet', 'Outlet', { value: 0 }),
      assignment('slip', 'Walls'),
      assignment('fluidThermalInterface', 'Interface'),
      assignment('t_temperature', 'Inlet', { value: 300 }),
      assignment('initialTemperature', 'Fluid', { value: 300 }),
      assignment('t_initialTemperature', 'Fluid', { value: 300 }),
      assignment('s_parts', 'Solid'),
      assignment('solidThermalInterface', 'Interface'),
      assignment('s_temperature', 'Base', { value: 350 }),
      assignment('s_initialTemperature', 'Solid', { value: 300 }),
    ],
    materials: [
      material('Fluid', 'newtonian_3d', { DENSITY: 1.2, DYNAMIC_VISCOSITY: 0.000018, CONDUCTIVITY: 0.026, SPECIFIC_HEAT: 1005 }),
      material('Solid', 'solid_thermal', { DENSITY: 2700, CONDUCTIVITY: 180, SPECIFIC_HEAT: 900 }),
    ],
    field: 'TEMPERATURE', timeout: 1800000,
  },
  {
    // Quarter model of a plate with a central hole under uniaxial tension:
    // full plate 100 x 200 mm, hole diameter 20 mm (d/W = 0.2), traction
    // 100 MPa on the cut edge, a negative pressure. Symmetry supports fix only the normal
    // component on each cut plane. Checked against Kirsch/Heywood.
    id: 'plate-hole', title: 'Plate with a hole (stress concentration)', problemtype: 'structural',
    plateHole: { widthMm: 50, heightMm: 100, radiusMm: 10, arcSegments: 16 },
    source: 'cad/examples/BREP/blank.brep', geometry: 'plate-hole.brep',
    ops: [
      { op: 'addPolyline', points: plateHolePoints, closed: true },
      { op: 'addSurfaceFromLines', edges: plateHolePoints.map((_, n) => `edge-${n}`) },
    ],
    options: { dimension: 2, sizeMin: 0.5, sizeMax: 2.0 },
    problem: { solverType: 'static', analysisType: 'linear', timeStep: 1, endTime: 1 },
    assignments: [
      assignment('parts', 'Domain'),
      assignment('displacement', 'SymLeft', { value: [0, 0, 0], constrained: [true, false, false] }),
      assignment('displacement', 'SymBottom', { value: [0, 0, 0], constrained: [false, true, false] }),
      assignment('surfacePressure', 'Load', { value: -100000000 }),
    ],
    materials: [material('Domain', 'linear_elastic_plane_stress', { DENSITY: 7850, YOUNG_MODULUS: 210000000000, POISSON_RATIO: 0.3 })],
    field: 'DISPLACEMENT',
  },
  {
    // Adaptive-refinement study (roadmap item: adaptive-refinement study):
    // an L-bracket (20 mm vertical arm, 80 mm horizontal arm, 10 mm thick)
    // fixed at the foot of the vertical arm and loaded downward at the free
    // end. The re-entrant corner (20, 60) is a stress singularity: cycle 0 is
    // a coarse solve, then mesh_adapt (error indicator on DISPLACEMENT)
    // refines twice. verify.py checks the tip deflection against the
    // two-arm frame formula (arm bending plus corner rotation carried over
    // the horizontal arm) and the corner element size / peak stress trends.
    // The generation branch lives in
    // generate.mjs (`adaptiveBracket`): it enriches each cycle's case mesh
    // with the result field before adapting, because adapting the bare
    // result file would drop every SubModelPart.
    id: 'adaptive-l', title: 'Adaptive refinement on an L-bracket', problemtype: 'structural', adaptiveBracket: true,
    source: 'cad/examples/BREP/blank.brep', geometry: 'bracket.brep',
    ops: [
      { op: 'addBox', center: [10, 40, 5], size: [20, 80, 10] },
      { op: 'addBox', center: [50, 70, 5], size: [80, 20, 10] },
      { op: 'boolean', kind: 'union', a: ['solid-0'], b: ['solid-1'] },
    ],
    options: { dimension: 3, sizeMin: 1.5, sizeMax: 5 },
    adapt: { hMin: 0.0008, hMax: 0.008, targets: [12000, 30000] },
    cornerMm: [20, 60, 5],
    problem: { solverType: 'static', analysisType: 'linear', timeStep: 1, endTime: 1 },
    assignments: [
      assignment('parts', 'Solid'),
      assignment('displacement', 'Support', { value: [0, 0, 0], constrained: true }),
      assignment('surfaceLoad', 'Load', { modulus: 2000, direction: [0, -1, 0], loadMode: 'total' }),
    ],
    materials: [material('Solid', 'linear_elastic_3d', { DENSITY: 7850, YOUNG_MODULUS: 210000000000, POISSON_RATIO: 0.3 })],
    field: 'DISPLACEMENT',
    timeout: 900000,
  },
  {
    // Shake-table sweep (roadmap item 46): the eigen tutorial's cantilever
    // under 1 g base excitation along Z. A single-stage modal harmonic case:
    // generation composes the eigen pre-stage on the shared model part (the
    // modal strategy superposes modes it does not compute itself), maps the
    // sweep to TIME as omega = 2*pi*f, and loads every node's lumped mass.
    // Damping is stiffness-proportional Rayleigh beta set for zeta = 2 % at
    // the vertical-bending mode (12831 Hz, from the eigen tutorial's
    // verification record); verify.py checks the peak against that mode, the
    // amplification against 1/(2*zeta), and the low-frequency response
    // against the static deflection under the same acceleration.
    id: 'shake-table', title: 'Shake-table sweep of a cantilever', problemtype: 'structural',
    source: 'cad/examples/STP/block.stp', geometry: 'cantilever-shake.stp',
    ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 1, 1] }],
    parts: [{ name: 'Solid', volumes: ['solid-0'] }, { name: 'Support', surfaces: ['face-3'] }],
    options: { dimension: 3, sizeMin: 0.8, sizeMax: 0.8 },
    shakeTable: {
      frequencyMinHz: 1070, frequencyMaxHz: 16049, frequencyPoints: 30,
      fLateralHz: 10699.367870276254, fVerticalHz: 12831.106651663093,
      lengthMm: 18, widthMm: 4, heightMm: 5, amplitudeG: 1,
    },
    problem: {
      solverType: 'harmonic_analysis', harmonicType: 'modal', harmonicDamping: false,
      rayleighAlpha: 0, rayleighBeta: 4.961e-7, echoLevel: 1,
    },
    assignments: [
      assignment('parts', 'Solid'),
      assignment('displacement', 'Support', { value: [0, 0, 0], constrained: true }),
      assignment('baseExcitation', 'Support', { axis: 'z', amplitude: 1, amplitudeUnit: 'g', frequencyMin: 1070, frequencyMax: 16049, frequencyPoints: 30, density: 7850 }),
    ],
    materials: [material('Solid', 'linear_elastic_3d', { DENSITY: 7850, YOUNG_MODULUS: 210000000000, POISSON_RATIO: 0.3 })],
    field: 'DISPLACEMENT',
    timeout: 900000,
  },
  {
    // Item 45: the scaled block bar clamped at BOTH ends and heated uniformly
    // by 50 K. Exact interior stress is uniaxial sigma = -E*alpha*dT; the
    // fully fixed ends add triaxial constraint decaying from the faces.
    id: 'thermal-stress-clamped', title: 'Thermal stress in a clamped bar', problemtype: 'structural',
    source: 'cad/examples/STP/block.stp', geometry: 'clamped-bar.stp',
    ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 1, 1] }],
    parts: [{ name: 'Domain', volumes: ['solid-0'] }, { name: 'EndA', surfaces: ['face-3'] }, { name: 'EndB', surfaces: ['face-5'] }],
    options: { dimension: 3, sizeMin: 0.8, sizeMax: 0.8 },
    problem: { solverType: 'static', analysisType: 'linear', timeStep: 1, endTime: 1 },
    assignments: [
      assignment('parts', 'Domain'),
      assignment('displacement', 'EndA', { value: [0, 0, 0], constrained: true }),
      assignment('displacement', 'EndB', { value: [0, 0, 0], constrained: true }),
      assignment('temperature', 'Domain', { value: 343.15 }),
    ],
    materials: [material('Domain', 'thermal_elastic_3d', { DENSITY: 7850, YOUNG_MODULUS: 210000000000, POISSON_RATIO: 0.3, THERMAL_EXPANSION_COEFFICIENT: 0.000012, REFERENCE_TEMPERATURE: 293.15 })],
    field: 'DISPLACEMENT',
  },
  {
    // Item 45: the same bar fixed at one end only — free thermal expansion.
    id: 'thermal-stress-free', title: 'Free thermal expansion of a bar', problemtype: 'structural',
    source: 'cad/examples/STP/block.stp', geometry: 'free-bar.stp',
    ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 1, 1] }],
    parts: [{ name: 'Domain', volumes: ['solid-0'] }, { name: 'EndA', surfaces: ['face-3'] }],
    options: { dimension: 3, sizeMin: 0.8, sizeMax: 0.8 },
    problem: { solverType: 'static', analysisType: 'linear', timeStep: 1, endTime: 1 },
    assignments: [
      assignment('parts', 'Domain'),
      assignment('displacement', 'EndA', { value: [0, 0, 0], constrained: true }),
      assignment('temperature', 'Domain', { value: 343.15 }),
    ],
    materials: [material('Domain', 'thermal_elastic_3d', { DENSITY: 7850, YOUNG_MODULUS: 210000000000, POISSON_RATIO: 0.3, THERMAL_EXPANSION_COEFFICIENT: 0.000012, REFERENCE_TEMPERATURE: 293.15 })],
    field: 'DISPLACEMENT',
  },
  {
    // Item 45: bimetal strip — steel/aluminium layers of equal thickness,
    // one end clamped, uniform +50 K. Checked against Timoshenko's bimetal
    // curvature formula (tip deflection kappa*L^2/2).
    id: 'thermal-stress-bimetal', title: 'Bimetal strip curvature', problemtype: 'structural', bimetal: true,
    bimetalDims: { lengthMm: 100, layerMm: 2, depthMm: 2 },
    source: 'cad/examples/BREP/blank.brep', geometry: 'bimetal.brep',
    ops: [
      { op: 'addBox', center: [50, -1, 1], size: [100, 2, 2] },
      { op: 'addBox', center: [50, 1, 1], size: [100, 2, 2] },
    ],
    options: { dimension: 3, sizeMin: 1.0, sizeMax: 1.0 },
    problem: { solverType: 'static', analysisType: 'linear', timeStep: 1, endTime: 1 },
    assignments: [
      assignment('parts', 'Steel'), assignment('parts', 'Alu'),
      assignment('displacement', 'Fixed', { value: [0, 0, 0], constrained: true }),
      assignment('temperature', 'Steel', { value: 343.15 }),
      assignment('temperature', 'Alu', { value: 343.15 }),
    ],
    materials: [
      material('Steel', 'thermal_elastic_3d', { DENSITY: 7850, YOUNG_MODULUS: 210000000000, POISSON_RATIO: 0.3, THERMAL_EXPANSION_COEFFICIENT: 0.000012, REFERENCE_TEMPERATURE: 293.15 }),
      material('Alu', 'thermal_elastic_3d', { DENSITY: 2700, YOUNG_MODULUS: 70000000000, POISSON_RATIO: 0.33, THERMAL_EXPANSION_COEFFICIENT: 0.000023, REFERENCE_TEMPERATURE: 293.15 }),
    ],
    field: 'DISPLACEMENT',
  },
  {
    id: 'potential-flow', title: 'Uniform potential flow', problemtype: 'potentialFlow', planar: true,
    problem: { formulation: 'incompressible', echoLevel: 1 },
    assignments: [assignment('parts', 'Domain'), assignment('farField', 'Boundary', { angleOfAttack: 0, machInfinity: 0.03, speedOfSound: 340 })],
    materials: [], field: 'VELOCITY_POTENTIAL',
  },
  {
    id: 'shallow-water', title: 'Still-water basin', problemtype: 'shallowWater', planar: true,
    problem: { timeStep: 0.015625, endTime: 0.125, gravity: 9.81 },
    assignments: [assignment('parts', 'Domain'), assignment('topography', 'Domain', { value: '0.0' }), assignment('initialWaterLevel', 'Domain', { variable: 'HEIGHT', value: 1 }), assignment('slip', 'Boundary')],
    materials: [material('Domain', 'manning', { MANNING: 0.01 })], field: 'HEIGHT',
  },
  {
    // The Kratos validation case fsi_mok: a channel whose convergent lower
    // wall carries an elastic wall (500..505 x 0..250, clamped at its base)
    // that the flow bends. Fluid 956 kg/m3, 0.145 Pa s; wall plane stress,
    // E = 2.3 MPa, nu = 0.45, unit thickness; dt 0.1 s, 25 s; the two-phase
    // inlet ramps with the Dijkstra-style parabola until t = 10 s and holds
    // until the end. Two planar faces in mm: the fluid region (the channel
    // with the wall's slot cut out of its bottom) and the wall itself. The
    // wall loop is drawn counterclockwise like the fluid one — the CAD op
    // materialises its own copies of the slot edges where the traversal runs
    // against them — and the conformal surface fragment merges the coincident
    // boundaries at mesh time, so one shared Interface Part serves both
    // solvers (the 3D cases' pattern).
    id: 'fsi', title: 'Fluid-structure interaction (Mok benchmark)', problemtype: 'fsi', mok: true,
    source: 'cad/examples/BREP/blank.brep',
    geometry: 'mok-channel.brep',
    ops: [
      { op: 'addPolyline', points: mokPoints, closed: true },
      { op: 'addLine', start: [500, 0, 0], end: [505, 0, 0] },
      { op: 'addSurfaceFromLines', edges: mokFluid.map((_, n) => `edge-${n}`) },
      { op: 'addSurfaceFromLines', edges: [`edge-${mokFluid.length}`, 'edge-3', 'edge-2', 'edge-1'] },
    ],
    options: { dimension: 2, sizeMin: 2, sizeMax: 40 },
    // Section-keyed solver values merged into the problemtype defaults (fsi:
    // problem/fluid/structure), as published with the case: monolithic vms
    // Bossak fluid, non-linear dynamic Bossak structure with total Lagrangian
    // elements, MVQN coupling to 1e-8 within 25 iterations.
    values: {
      problem: { endTime: 25, nlTol: 1e-8, nlMaxIt: 25, couplingStrategy: 'MVQN' },
      fluid: {
        // dt = 0.05 s: at dt = 0.1 s the structure Newton stops converging at
        // t ≈ 4 s on this Kratos build (the upstream Kratos-7.0 reference ran
        // dt = 0.1 s to 25 s; its own files diverge here too, at t ≈ 6.7 s),
        // while dt = 0.05 s converges every step — the documented case setup.
        f_elementType: 'vms', f_timeScheme: 'bossak', f_dynamicTau: 1.0, f_timeStep: 0.05,
        f_maxIterations: 20, f_relVelTol: 1e-8, f_absVelTol: 1e-10, f_relPresTol: 1e-8, f_absPresTol: 1e-10,
        // The structure takes the fluid REACTION as its interface load.
        f_computeReactions: true, f_echoLevel: 0,
      },
      structure: {
        s_solverType: 'dynamic', s_analysisType: 'non_linear', s_elementBase: 'TotalLagrangianElement',
        s_schemeType: 'bossak', s_convergenceCriterion: 'residual_criterion', s_maxIteration: 20,
        s_residualRelTol: 1e-8, s_residualAbsTol: 1e-10, s_echoLevel: 0,
      },
    },
    assignments: [
      assignment('f_parts', 'Fluid'),
      assignment('f_inlet', 'Inlet', { modulus: 0.0607, modulusExpression: '0.1214*(1-cos(0.1*pi*t))*y*(1-y)', intervalStart: 0, intervalEnd: '10' }),
      assignment('f_inlet', 'Inlet', { modulus: 0.0607, modulusExpression: '0.2428*y*(1-y)', intervalStart: 10, intervalEnd: 'End' }),
      assignment('f_outlet', 'Outlet', { value: 0 }),
      assignment('f_noSlip', 'Walls'),
      assignment('f_slip', 'Slip'),
      assignment('fluidInterface', 'Interface'),
      // Every outer boundary holds the ALE mesh; only the wall interface moves.
      assignment('aleMeshBC', 'Inlet'), assignment('aleMeshBC', 'Outlet'),
      assignment('aleMeshBC', 'Walls'), assignment('aleMeshBC', 'Slip'),
      assignment('s_parts', 'Structure'),
      assignment('s_displacement', 'Fixed', { value: [0, 0, 0], constrained: true }),
      assignment('structureInterface', 'Interface'),
    ],
    materials: [
      material('Fluid', 'newtonian_2d', { DENSITY: 956, DYNAMIC_VISCOSITY: 0.145 }),
      material('Structure', 'linear_elastic_plane_stress', { DENSITY: 1500, YOUNG_MODULUS: 2300000, POISSON_RATIO: 0.45, THICKNESS: 1.0 }),
    ],
    field: 'VELOCITY', structureField: 'DISPLACEMENT', benchmark: true, timeout: 7200000,
    // Every 10 steps (0.5 s) keeps the 25 s run's output browsable while the
    // tip's 9.5 s peak stays resolved.
    output: { interval: 10 },
    // Captures: the wall's centimetre-scale bend needs no warp (1× keeps the
    // deflected shape in frame), and the manual capture replays the full 25 s
    // solve inside the app, so it gets the full solver budget too.
    warp: 1, manualTimeout: 7200000,
  },
  {
    id: 'cosim', title: 'Partitioned coupling (strong CoSimulation with ALE)', problemtype: 'cosim', coupled3d: true,
    coupled: { widthMm: 2000, fluidHeightMm: 600, solidHeightMm: 50, depthMm: 100 },
    source: 'cad/examples/BREP/blank.brep',
    geometry: 'coupled-channel.brep',
    ops: [
      { op: 'addBox', center: [1000, 300, 50], size: [2000, 600, 100] },
      { op: 'addBox', center: [1000, -25, 50], size: [2000, 50, 100] },
    ],
    options: { dimension: 3, sizeMin: 100, sizeMax: 100 },
    // cosim sections are coupling/fluid/structure. Strong coupling repeats each
    // step until the interface agrees; ALE moves the fluid mesh. With one exchange
    // per step the slab swings too far, because it is no denser than the fluid.
    values: {
      coupling: { couplingType: 'strong', aleMesh: true, mapperType: 'nearest_element', endTime: 0.15 },
      // Bossak: this Kratos branch segfaults in BDF2 Predict on 3D monolithic
      // fluid (verified live); Bossak runs cleanly and stays monolithic.
      // Compute reactions: the structure pulls the fluid REACTION as its load —
      // without this the coupling transfers zero force (user-facing:
      // the sidebar exposes it as a fluid checkbox; coupled generation could
      // force it on upstream).
      fluid: { f_timeStep: 0.05, f_echoLevel: 0, f_timeScheme: 'bossak', f_computeReactions: true },
      structure: {
        // Dynamic non-linear like Mok: a linear analysis assembles once and
        // never sees the per-step transferred POINT_LOAD; non-linear rebuilds
        // every iteration. Bossak dodges this branch's broken BDF2 Predict.
        s_solverType: 'dynamic', s_schemeType: 'bossak', s_analysisType: 'non_linear',
      },
    },
    assignments: [
      assignment('f_parts', 'Fluid'),
      assignment('f_inlet', 'Inlet', { modulus: 0.1, direction: 'x' }),
      assignment('f_outlet', 'Outlet', { value: 0 }),
      assignment('f_slip', 'Walls'),
      assignment('fluidInterface', 'Interface'),
      assignment('aleMeshBC', 'Inlet'), assignment('aleMeshBC', 'Outlet'), assignment('aleMeshBC', 'Walls'),
      assignment('s_parts', 'Structure'),
      assignment('s_displacement', 'Fixed', { value: [0, 0, 0], constrained: true }),
      assignment('structureInterface', 'Interface'),
    ],
    materials: [
      material('Fluid', 'newtonian_3d', { DENSITY: 1000, DYNAMIC_VISCOSITY: 0.6 }),
      material('Structure', 'linear_elastic_3d', { DENSITY: 1000, YOUNG_MODULUS: 500000000, POISSON_RATIO: 0.3 }),
    ],
    field: 'VELOCITY', structureField: 'DISPLACEMENT',
    driver: 'MainKratosCoSim.py', primaryDocument: 'ProjectParametersCoSim.json', benchmark: false, timeout: 600000,
  },
  {
    // Same obstacle channel as the laminar case, but air at 1 m/s: the
    // Reynolds number based on the 120 mm obstacle diameter is about 7900,
    // so the wake is turbulent and the case runs the RANS k-epsilon model
    // with the logarithmic wall function on the obstacle. The channel walls
    // stay slip (no boundary layer grows there); only the obstacle carries
    // the wall function, and it is the only wall part RANS accepts. The
    // first wall-adjacent row lands at y+ ~ 33 (log layer) on the 16-sided
    // obstacle with 25 mm wall grading.
    id: 'rans', title: 'Turbulent flow around an obstacle (RANS k-epsilon)', problemtype: 'rans', planar: true, planarGeometry: 'obstacle',
    // 16 obstacle sides, not the laminar 32: Gmsh sizes the wall-adjacent
    // row from the boundary edges (11.8 mm chords at 32 sides pin the first
    // cell there whatever sizeAtWall says), and the wall function needs the
    // first row near 25 mm for a log-layer y+. The 16-gon sags 1.1 mm from
    // the r = 60 mm circle; the grading below is quoted against its 23.4 mm
    // chords.
    obstacle: { widthMm: 2000, heightMm: 600, centerMm: [500, 300], radiusMm: 60, sides: 16 },
    // Twice the laminar wall grading (measured, not derived: the
    // wall-adjacent row follows the obstacle boundary edges, so the grading
    // only takes effect past the chord length — the 16 sides below are what
    // move the first row, not this number alone).
    obstacleWallGrading: { sizeAtWall: 25, sizeFar: 60, distNear: 25, distFar: 350 },
    // The background mesh floors the grading: Gmsh takes the minimum of the
    // wall-grading field and the global sizes, so sizeMin must clear the
    // 25 mm wall target or the first row lands at ~12 mm (y+ ~ 18).
    meshOptions: { dimension: 2, sizeMin: 25, sizeMax: 70 },
    // Bossak transient: the BDF2 default of the fluid formulation segfaults
    // the tier4 runtime's Kratos 10.4.3 at the first solution step (same
    // branch as the laminar case's pin), so the case pins Bossak.
    problem: {
      scheme: 'bossak', timeStep: 0.1, endTime: 5, echoLevel: 0,
      flowSolver: 'monolithic', elementType: 'vms', turbulenceModel: 'k_epsilon',
      freestreamSpeed: 1, turbulenceIntensity: 0.01, turbulenceLength: 0.01,
      maxIterations: 20,
    },
    assignments: [
      assignment('parts', 'Domain'),
      assignment('inlet', 'Inlet', { modulus: 1, direction: 'x' }),
      assignment('outlet', 'Outlet', { value: 0 }),
      assignment('slip', 'Walls'),
      assignment('ransWall', 'Obstacle'),
      assignment('yPlus', 'Obstacle'),
      assignment('flowForces', 'Obstacle', { referencePoint: [0.5, 0.3, 0] }),
    ],
    materials: [
      material('Domain', 'rans_newtonian_2d', { DENSITY: 1.204, DYNAMIC_VISCOSITY: 0.00001825 }),
      material('Obstacle', 'rans_wall', {}),
    ],
    field: 'VELOCITY', timeout: 600000,
  },
  {
    // The laminar cantilever's own geometry, solved for its free-vibration
    // modes instead of its static deflection: solverType eigen_value with
    // the Spectra shift-invert eigensolver. Only the clamped support is
    // constrained; no load is needed (a free vibration has none). Checked
    // against the Euler-Bernoulli cantilever frequencies, with the tolerance
    // a 6:1 solid-mesh aspect ratio earns.
    id: 'eigen', title: 'Structural eigenvalue (cantilever modes)', problemtype: 'structural',
    source: 'cad/examples/STP/block.stp', geometry: 'cantilever.stp',
    ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 1, 1] }],
    parts: [{ name: 'Solid', volumes: ['solid-0'] }, { name: 'Support', surfaces: ['face-3'] }],
    options: { dimension: 3, sizeMin: 0.8, sizeMax: 0.8 },
    // One time step, so the driver solves once: the modes do not depend on time,
    // and the default run repeated the identical solve at eleven pseudo-steps.
    problem: { solverType: 'eigen_value', eigenCount: 3, eigenMaxIteration: 1000, eigenTolerance: 1e-6, eigenSolver: 'eigen_eigensystem', timeStep: 1, endTime: 1 },
    assignments: [assignment('parts', 'Solid'), assignment('displacement', 'Support', { value: [0, 0, 0], constrained: true })],
    materials: [material('Solid', 'linear_elastic_3d', { DENSITY: 7850, YOUNG_MODULUS: 210000000000, POISSON_RATIO: 0.3 })],
    field: 'DISPLACEMENT', eigen: true, manual: 'setup', timeout: 600000, timoshenkoTolerance: 0.10,
  },
  {
    // Item 43 (eigen half): the same cantilever at a coarse 2.0 mm sizing.
    // With eigen-fine it brackets the published 0.8 mm case: the three
    // levels' errors against the Timoshenko frequencies decrease with
    // refinement (observed order is read off the published records).
    id: 'eigen-coarse', title: 'Cantilever modes (coarse mesh)', problemtype: 'structural',
    source: 'cad/examples/STP/block.stp', geometry: 'cantilever-coarse.stp',
    ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 1, 1] }],
    parts: [{ name: 'Solid', volumes: ['solid-0'] }, { name: 'Support', surfaces: ['face-3'] }],
    options: { dimension: 3, sizeMin: 2.0, sizeMax: 2.0 },
    problem: { solverType: 'eigen_value', eigenCount: 3, eigenMaxIteration: 1000, eigenTolerance: 1e-6, eigenSolver: 'eigen_eigensystem', timeStep: 1, endTime: 1 },
    assignments: [assignment('parts', 'Solid'), assignment('displacement', 'Support', { value: [0, 0, 0], constrained: true })],
    materials: [material('Solid', 'linear_elastic_3d', { DENSITY: 7850, YOUNG_MODULUS: 210000000000, POISSON_RATIO: 0.3 })],
    field: 'DISPLACEMENT', eigen: true, manual: 'setup', timeout: 600000, timoshenkoTolerance: 0.30, eulerBernoulliTolerance: 0.30,
  },
  {
    // Item 43 (eigen half): the same cantilever at a fine 0.4 mm sizing.
    id: 'eigen-fine', title: 'Cantilever modes (fine mesh)', problemtype: 'structural',
    source: 'cad/examples/STP/block.stp', geometry: 'cantilever-fine.stp',
    ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 1, 1] }],
    parts: [{ name: 'Solid', volumes: ['solid-0'] }, { name: 'Support', surfaces: ['face-3'] }],
    options: { dimension: 3, sizeMin: 0.4, sizeMax: 0.4 },
    problem: { solverType: 'eigen_value', eigenCount: 3, eigenMaxIteration: 1000, eigenTolerance: 1e-6, eigenSolver: 'eigen_eigensystem', timeStep: 1, endTime: 1 },
    assignments: [assignment('parts', 'Solid'), assignment('displacement', 'Support', { value: [0, 0, 0], constrained: true })],
    materials: [material('Solid', 'linear_elastic_3d', { DENSITY: 7850, YOUNG_MODULUS: 210000000000, POISSON_RATIO: 0.3 })],
    field: 'DISPLACEMENT', eigen: true, manual: 'setup', timeout: 600000, timoshenkoTolerance: 0.05,
  },
  {
    // Item 43 (eigen half): the same bar with NO support — free-free
    // vibration. Six rigid-body modes sit at zero frequency; the pinned
    // shift-invert eigensolver at sigma=0 meets a singular stiffness and
    // returns garbage, so the case uses the Spectra shift solver with a
    // small positive shift, which returns the elastic modes (the rigid
    // modes are not among them — asserted as the documented behaviour).
    // Checked against free-free Euler-Bernoulli/Timoshenko bending
    // (beta*L = 4.7300) and the rod axial frequency.
    id: 'eigen-free-free', title: 'Free-free bar modes', problemtype: 'structural',
    source: 'cad/examples/STP/block.stp', geometry: 'freefree-bar.stp',
    ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 1, 1] }],
    parts: [{ name: 'Solid', volumes: ['solid-0'] }],
    options: { dimension: 3, sizeMin: 0.8, sizeMax: 0.8 },
    problem: { solverType: 'eigen_value', eigenCount: 10, eigenMaxIteration: 1000, eigenTolerance: 1e-6, eigenSolver: 'spectra_sym_g_eigs_shift', eigenShift: 1000000, timeStep: 1, endTime: 1 },
    assignments: [assignment('parts', 'Solid')],
    materials: [material('Solid', 'linear_elastic_3d', { DENSITY: 7850, YOUNG_MODULUS: 210000000000, POISSON_RATIO: 0.3 })],
    field: 'DISPLACEMENT', eigen: true, manual: 'setup', timeout: 600000,
  },
  {
    // A 2D dam break: a 1 m x 0.8 m water column against the left wall of a
    // 4 x 1 m tank, open at the top to the atmosphere, under gravity 9.81 m/s^2
    // along -Y. The interface is the zero of the nodal DISTANCE field, the exact
    // signed distance to the column (negative in the water), set from the
    // geometry by signedDistance. Both fluid materials live on the same Domain
    // part, water first then air, in solver order. The top is an outlet at zero
    // pressure, which gives the pressure its reference (a closed tank drifts).
    // The stock Kratos 10.4.3 serial wrapper imports the singular module name
    // navier_stokes_two_fluid_solver, which the package does not ship (its file
    // is navier_stokes_two_fluids_solver.py); solverAlias writes that one-file
    // alias before the solve, and the published case README tells users to
    // create the same file.
    id: 'two-fluids', title: 'Two-fluid dam break (level set)', problemtype: 'twoFluids', twoFluids: true,
    source: 'cad/examples/BREP/blank.brep', geometry: 'tank.brep',
    tank: { widthMm: 4000, heightMm: 1000, waterWidthMm: 1000, waterHeightMm: 800 },
    ops: [{ op: 'addRectangleProfile', center: [2000, 500, 0], normal: [0, 0, 1], up: [1, 0, 0], width: 4000, height: 1000 }],
    // 45 mm, not 50: at 50 mm the 4 m edges hold 80 segments, so the free
    // surface x = 1 m lands exactly on a boundary node and the level set has
    // exact zeros on element edges. At 45 mm the surface falls between nodes.
    options: { dimension: 2, sizeMin: 45, sizeMax: 45 },
    problem: { timeStep: 0.005, endTime: 0.5, gravityValue: 9.81 },
    output: { interval: 5 },
    assignments: [
      assignment('parts', 'Domain'),
      assignment('noSlip', 'Walls'),
      assignment('outlet', 'Outlet', { value: 0 }),
      assignment('massConservationCheck', 'Domain', { perform: false, frequency: 20, log: false }),
    ],
    materials: [
      material('Domain', 'phase_1_2d', { DENSITY: 1000, DYNAMIC_VISCOSITY: 0.001 }),
      material('Domain', 'phase_2_2d', { DENSITY: 1.0, DYNAMIC_VISCOSITY: 0.000018 }),
    ],
    // The exact signed distance to the water column [0, 1] x [0, 0.8] m, taken
    // from a box that reaches past the walls to [-1, 1] x [-1, 0.8] (centre
    // (0, -0.1), half sizes (1, 0.9)). Its faces at x = 1 and y = 0.8 are the
    // free surface; the faces on the walls would put exact zeros on the wall
    // nodes the column touches. Negative inside the water, positive in the air.
    signedDistance: {
      expr: 'sqrt(max(abs(x) - 1, 0)^2 + max(abs(y + 0.1) - 0.9, 0)^2) + min(max(abs(x) - 1, abs(y + 0.1) - 0.9), 0)',
      output: 'DISTANCE',
    },
    solverAlias: { name: 'navier_stokes_two_fluid_solver', target: 'navier_stokes_two_fluids_solver' },
    // The setup cards and mesh shot are replayed like eigen's (manual.mjs stops after geometry only for 'geometry').
    manual: 'setup',
    field: 'VELOCITY', timeout: 600000,
  },
  {
    // The wizard's own pipeline as a tutorial: a CAD sphere (r = 400 mm)
    // skinned to an STL, a read-only plan, then the graded tunnel mesh, the
    // carved body, the wall layer and the prepared steady RANS k-omega SST
    // case. Sphere diameter 0.8 m at 10 m/s in air is Re 5.3e5; the plan's
    // first-layer y+ 150 lands the first row in the outer log layer while
    // keeping the wall-layer build cheap.
    id: 'wind-tunnel', title: 'Virtual wind tunnel (sphere, RANS k-omega SST)', problemtype: 'rans',
    source: 'cad/examples/BREP/blank.brep', geometry: 'sphere.brep', ops: [],
    windTunnel: {
      // The body STL is meshed fine on purpose (15/30 mm on D = 0.8 m):
      // the wizard carves and snaps the tunnel wall to that surface, so a
      // chunky body STL bakes facets into the wall the y+ check measures.
      // The tunnel lattice itself stays coarse (see plan below).
      radiusMm: 400, sizeMinMm: 15, sizeMaxMm: 30, stem: 'tunnel',
      plan: {
        // Small and coarse by design: a steady RANS run stops when it
        // converges, and a coarse mesh is both fast per step and dissipative
        // enough to settle instead of shedding resolved vortices for 300
        // steps. The y+ plan (first-layer height) does not depend on these
        // sizes. Full model: the half-model symmetry plane meets the wall
        // layer in sliver cells where k-omega SST blows up within three
        // steps, while the full tunnel runs (measured). D = 0.8 m at 10 m/s
        // keeps Re above the planner's 5e5 laminar/turbulent switch (below
        // it the Blasius first height explodes the mesh).
        flow: { speed: 10, turbulence: 'k_omega_sst' },
        tunnel: { upstream: 1.5, downstream: 2.5, side: 1.5, top: 2.5, bottom: 2.5 },
        mesh: { surfaceSize: 0.35, farSize: 3.0, wakeLength: 0.5, wakeSize: 0.5, yPlus: 150 },
      },
    },
    field: 'VELOCITY', manual: 'geometry', timeout: 18000000,
  },
].map(c => !c.planar ? c : {
  ...c,
  source: 'cad/examples/BREP/blank.brep',
  geometry: c.planarGeometry === 'obstacle' ? 'obstacle-channel.brep' : 'rectangle.brep',
  ops: c.planarGeometry === 'obstacle'
    ? [
      { op: 'addPolyline', points: [[0, 0, 0], [c.obstacle.widthMm, 0, 0], [c.obstacle.widthMm, c.obstacle.heightMm, 0], [0, c.obstacle.heightMm, 0]], closed: true },
      { op: 'addPolyline', points: Array.from({ length: c.obstacle.sides }, (_, i) => {
        // The outer boundary is counter-clockwise; reverse the obstacle loop
        // so the hole's skin conditions inherit the fluid-outward normal.
        const angle = -2 * Math.PI * i / c.obstacle.sides;
        return [c.obstacle.centerMm[0] + c.obstacle.radiusMm * Math.cos(angle), c.obstacle.centerMm[1] + c.obstacle.radiusMm * Math.sin(angle), 0];
      }), closed: true },
    ]
    : [{ op: 'addRectangleProfile', center: [2000, 500, 0], normal: [0, 0, 1], up: [1, 0, 0], width: 4000, height: 1000 }],
  options: c.planarGeometry === 'obstacle'
    ? { dimension: 2, sizeMin: 15, sizeMax: 70 }
    : { dimension: 2, sizeMin: 200, sizeMax: 200 },
});
