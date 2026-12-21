#!/usr/bin/env node
// Imports a curated set of cases from a KratosMultiphysics/Examples checkout
// into doc/public/examples/kratos-upstream/ (the source the examples exporter
// publishes as examples/kratos-upstream/ in KKSS-Examples).
//
//   node tools/tutorials/importUpstreamExamples.mjs [--from ~/src/Examples]
//
// Only the case README, `source/` and small still images (<= 500 kB png/jpg)
// are copied; animations/PDFs/large images are not, and README image links to
// files that were not copied are rewritten to the upstream repository.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'doc/public/examples/kratos-upstream');
const UPSTREAM = 'https://github.com/KratosMultiphysics/Examples/blob/master';

const TODO_APPROX = 'The `geometry/` CAD is only approximated from the mesh outline (curves are polylines; no exact arcs, named boundary regions or Parts). Fully reconstruct the CAD input in the future, once the original model or a faithful reconstruction is possible.';
const TODO_NONE = 'No CAD geometry could be reconstructed: the 3D mesh has no flat outline to rebuild. Fully reconstruct the CAD input in the future, once that is possible.';
export const CASES = [
  { id: 'beam_eigenvalue_analysis', area: 'Structural mechanics', title: 'Beam eigenvalue analysis', from: 'structural_mechanics/validation/beam_eigenvalue_analysis', todo: TODO_APPROX },
  { id: 'beam_nonlinear_cantilever', area: 'Structural mechanics', title: 'Nonlinear beam cantilever', from: 'structural_mechanics/validation/beam_nonlinear_cantilever', todo: TODO_APPROX },
  { id: 'beam_roll_up', area: 'Structural mechanics', title: 'Beam roll-up', from: 'structural_mechanics/validation/beam_roll_up', todo: TODO_APPROX },
  { id: 'press_fit', area: 'Contact structural mechanics', title: 'Press fit (2D and 3D)', from: 'contact_structural_mechanics/validation/press_fit', todo: `${TODO_APPROX} The 3D variant has no reconstructed geometry at all.` },
  { id: 'self_contact', area: 'Contact structural mechanics', title: 'Self contact', from: 'contact_structural_mechanics/use_cases/self_contact', todo: TODO_NONE },
  { id: 'body_fitted_cylinder_100Re', area: 'Fluid dynamics', title: 'Body-fitted cylinder, Re 100', from: 'fluid_dynamics/validation/body_fitted_cylinder_100Re', todo: TODO_APPROX },
  { id: 'low_mach_thermally_driven_cavity', area: 'Fluid dynamics', title: 'Low-Mach thermally driven cavity', from: 'fluid_dynamics/validation/low_mach_thermally_driven_cavity', todo: TODO_APPROX },
  { id: 'naca0012_potential_incompressible_flow', area: 'Potential flow', title: 'NACA 0012, incompressible potential flow', from: 'potential_flow/validation/naca0012_potential_incompressible_flow', todo: TODO_APPROX },
  { id: 'naca0012_transonic_scheme', area: 'Potential flow', title: 'NACA 0012, transonic potential flow', from: 'potential_flow/validation/naca0012_transonic_scheme', todo: TODO_APPROX },
  { id: 'consolidation_2D', area: 'Poromechanics', title: '2D soil consolidation', from: 'poromechanics/validation/consolidation_2D', todo: TODO_APPROX },
  { id: 'undrained_soil_column_2D', area: 'Poromechanics', title: '2D undrained soil column', from: 'poromechanics/validation/undrained_soil_column_2D', todo: TODO_APPROX },
  { id: 'solitary_wave', area: 'Shallow water', title: 'Solitary wave', from: 'shallow_water/validation/solitary_wave', todo: TODO_APPROX },
];

const MAX_IMAGE = 500 * 1024;

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyTree(s, d);
    else if (e.isFile()) fs.copyFileSync(s, d);
  }
}

function main() {
  const fi = process.argv.indexOf('--from');
  const from = path.resolve(fi >= 0 ? process.argv[fi + 1] : path.join(os.homedir(), 'src/Examples'));
  const commit = execFileSync('git', ['-C', from, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  // Keep geometry/ (written by upstreamGeometry.mjs); everything else is re-imported.
  fs.mkdirSync(OUT, { recursive: true });
  for (const e of fs.readdirSync(OUT, { withFileTypes: true })) {
    if (e.isDirectory()) {
      for (const sub of fs.readdirSync(path.join(OUT, e.name))) if (sub !== 'geometry') fs.rmSync(path.join(OUT, e.name, sub), { recursive: true, force: true });
    } else fs.rmSync(path.join(OUT, e.name), { force: true });
  }
  const license = fs.readFileSync(process.env.KRATOS_LICENSE ?? path.join(from, '..', 'Kratos/kratos/license.txt'), 'utf8');
  fs.writeFileSync(path.join(OUT, 'LICENSE'), license.endsWith('\n') ? license : `${license}\n`);
  for (const c of CASES) {
    const src = path.join(from, c.from);
    const dst = path.join(OUT, c.id);
    copyTree(path.join(src, 'source'), path.join(dst, 'source'));
    const copied = new Set();
    const dataDir = path.join(src, 'data');
    if (fs.existsSync(dataDir)) {
      for (const f of fs.readdirSync(dataDir)) {
        const abs = path.join(dataDir, f);
        if (/\.(png|jpe?g)$/i.test(f) && fs.statSync(abs).size <= MAX_IMAGE) {
          fs.mkdirSync(path.join(dst, 'data'), { recursive: true });
          fs.copyFileSync(abs, path.join(dst, 'data', f));
          copied.add(`data/${f}`);
        }
      }
    }
    let readme = fs.existsSync(path.join(src, 'README.md')) ? fs.readFileSync(path.join(src, 'README.md'), 'utf8') : `# ${c.title}\n`;
    readme = readme.replace(/(!?\[[^\]]*\]\()(\.\/)?(data\/[^)\s]+)(\))/g, (m, pre, _dot, rel, post) =>
      copied.has(rel) ? m : `${pre}${UPSTREAM}/${c.from}/${rel}${post}`);
    fs.writeFileSync(path.join(dst, 'README.md'), readme);
  }
  fs.writeFileSync(path.join(OUT, 'manifest.json'), `${JSON.stringify({ upstream: 'https://github.com/KratosMultiphysics/Examples', commit, cases: CASES }, null, 2)}\n`);
  console.log(`imported ${CASES.length} cases from ${from} @ ${commit.slice(0, 7)}`);
}

main();
