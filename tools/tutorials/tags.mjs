// Tags for the tutorial picker, read from each case's own files.
//   node tools/tutorials/tags.mjs          write app/main/services/tutorialTags.json
// test/tutorialTags.test.ts fails when the committed file disagrees with the cases.
import fs from 'node:fs';
import path from 'node:path';

const LOADS = {
  surfacePressure: 'pressure load', surfaceLoad: 'surface load', displacement: 'prescribed displacement',
  baseExcitation: 'base excitation', temperature: 'prescribed temperature', t_temperature: 'prescribed temperature',
  s_temperature: 'prescribed temperature', heatFlux: 'heat flux', thermalFace: 'convection to ambient',
  inlet: 'inlet velocity', f_inlet: 'inlet velocity', outlet: 'outlet pressure', f_outlet: 'outlet pressure',
  noSlip: 'no-slip wall', f_noSlip: 'no-slip wall', slip: 'slip wall', f_slip: 'slip wall', farField: 'far field',
  initialWaterLevel: 'initial water level', topography: 'topography', fluidInterface: 'coupling interface',
  fluidThermalInterface: 'coupling interface', pressureConstraints: 'pressure datum', ransWall: 'turbulent wall function',
};
const MATERIALS = [
  [/thermal_elastic/, 'thermal expansion'], [/linear_elastic/, 'linear elastic'],
  [/newtonian/, 'newtonian fluid'], [/phase_[12]/, 'two phases'], [/rans/, 'turbulent fluid'],
  [/thermal$|solid_thermal/, 'thermal conductivity'], [/manning/, 'manning friction'],
];
const PHYSICS = {
  structural: ['structural'], fluid: ['fluid'], rans: ['fluid', 'turbulence'], convectionDiffusion: ['thermal'],
  buoyancy: ['fluid', 'thermal', 'buoyancy'], conjugateHeatTransfer: ['fluid', 'thermal', 'coupled'],
  fsi: ['fluid', 'structural', 'coupled'], cosim: ['fluid', 'structural', 'coupled'],
  potentialFlow: ['potential flow'], shallowWater: ['shallow water'], twoFluids: ['fluid', 'free surface'],
};
const ELEMENTS = [[/Element3D4N$/, ['tetrahedron', '3d']], [/Element2D3N$/, ['triangle', '2d']], [/Shell/, ['shell']]];

function analysis(problem) {
  const solver = problem.solverType;
  if (solver === 'static') return 'static';
  if (solver === 'eigen_value') return 'eigenvalue';
  if (solver === 'harmonic_analysis') return 'harmonic';
  if (solver === 'stationary') return 'stationary';
  return 'transient';
}

export function caseTags(caseJson, mdpaText) {
  const tags = new Set(PHYSICS[caseJson.problemtypeId] ?? []);
  const problem = caseJson.values?.problem ?? {};
  // Potential flow has no time at all; the time-stepping solvers name no solver type.
  tags.add(caseJson.problemtypeId === 'potentialFlow' ? 'stationary' : analysis(problem));
  if (problem.analysisType === 'non_linear') tags.add('nonlinear');
  else if (problem.analysisType === 'linear') tags.add('linear');
  for (const [, type] of mdpaText.matchAll(/^Begin (?:Elements|Conditions)\s+(\S+)/gm)) {
    for (const [pattern, names] of ELEMENTS) if (pattern.test(type)) names.forEach((n) => tags.add(n));
  }
  if (/Shell/.test(problem.elementBase ?? '')) tags.add('shell');
  for (const a of caseJson.assignments ?? []) if (LOADS[a.conditionId]) tags.add(LOADS[a.conditionId]);
  for (const m of caseJson.materials ?? []) {
    const found = MATERIALS.find(([pattern]) => pattern.test(m.lawId ?? ''));
    if (found) tags.add(found[1]);
  }
  return [...tags].sort();
}

export function buildTags(examples) {
  const out = {};
  for (const id of fs.readdirSync(examples).sort()) {
    const file = path.join(examples, id, 'mesh.kratoscase.json');
    if (!fs.existsSync(file)) continue;
    const mesh = path.join(examples, id, 'mesh.mdpa');
    out[id] = caseTags(JSON.parse(fs.readFileSync(file, 'utf8')), fs.existsSync(mesh) ? fs.readFileSync(mesh, 'utf8') : '');
  }
  return out;
}

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
if (process.argv[1] && path.resolve(process.argv[1]) === path.join(root, 'tools/tutorials/tags.mjs')) {
  const tags = buildTags(path.join(root, 'doc/public/examples/tutorials'));
  fs.writeFileSync(path.join(root, 'app/main/services/tutorialTags.json'), JSON.stringify(tags, null, 2) + '\n');
  console.log(`Tagged ${Object.keys(tags).length} tutorials.`);
}
