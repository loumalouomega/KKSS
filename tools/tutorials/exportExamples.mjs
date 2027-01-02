#!/usr/bin/env node
// Exports the tutorial cases and worked examples published with KKSS into a
// standalone KKSS-Examples repository checkout:
//
//   npm run examples:export -- --out ../KKSS-Examples
//   npm run examples:export -- --out ../KKSS-Examples --check
//
// The export is generated from the shared tutorial metadata (cases.mjs),
// published verification records, recipe.json, the screenshot catalog and
// the tutorial pages' own overview paragraphs. Every hashed payload file is
// checked against its verification.json SHA-256 before it is copied, no
// solver output is invented, and rerunning the exporter is deterministic and
// prunes stale files under the generator-owned roots.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cases } from './cases.mjs';
import { benchmarkChecks } from './verificationInputs.mjs';
import { PAGES } from './writeDocs.mjs';
import { CATALOG } from './shots.mjs';
import { loadReports, renderTable, renderConvergence } from './verificationPage.mjs';
import { KRATOS_PACKAGES, KRATOS_VERSION, checkRows, verifiedIsland } from './docIslands.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** KKSS documentation site and repository. */
export const KKSS_SITE = 'https://loumalouomega.github.io/KKSS';
export const KKSS_REPO = 'https://github.com/loumalouomega/KKSS';
const GUIDE_BASE = `${KKSS_SITE}/guide`;

/** The generated repository's owned roots: only these are pruned; `.git` and other root files stay untouched. */
export const OWNED_ROOTS = ['examples', 'screenshots'];
export const OWNED_FILES = ['README.md', 'logo.png', 'VERIFICATION.md', 'LICENSE', 'tutorials-v1.json'];

/** Screenshots not in the tutorial catalog (the CAD-side examples' own captures). */
export const EXTRA_SCREENSHOTS = [
  'fit-cad-source.png',
  'fit-cad-fitted.png',
  'openscad-source.png',
  'openscad-customizer.png',
];

const PRE_RUN_PRODUCERS = new Set(['manual', 'fe-mesh', 'parts', 'wizard']);
const RESULT_PRODUCERS = new Set(['gallery', 'eigen', 'plot', 'animation', 'legacy']);
const EIGEN_VARIANTS = {
  'eigen-coarse': {
    base: 'eigen',
    level: 'coarse',
    meshSize: '2.0 mm',
    note: '130 nodes, 317 cells',
  },
  'eigen-fine': {
    base: 'eigen',
    level: 'fine',
    meshSize: '0.4 mm',
    note: '5721 nodes, 26718 cells',
  },
  'eigen-free-free': {
    base: 'eigen',
    level: 'free-free',
  },
};

/** Physics families for the root index. Every tutorial case appears exactly once. */
const benchmarks = cases.filter(c => benchmarkChecks[c.verificationFamily] && !c.publicationPending);
const FAMILIES = [
  {
    title: 'Structural mechanics',
    ids: ['structural', 'eigen', 'eigen-coarse', 'eigen-fine', 'eigen-free-free', 'plate-hole', 'adaptive-l', 'shake-table'],
  },
  {
    title: 'Thermal stress and thermo-elasticity',
    ids: ['thermal-stress-clamped', 'thermal-stress-free', 'thermal-stress-bimetal'],
  },
  {
    title: 'Heat transfer and convection',
    ids: ['thermal', 'thermal-convective', 'thermal-generation', 'buoyancy-cavity', 'conjugate-channel'],
  },
  {
    title: 'Fluid dynamics',
    ids: ['fluid', 'rans', 'wind-tunnel'],
  },
  {
    title: 'Potential flow and shallow water',
    ids: ['potential-flow', 'shallow-water'],
  },
  {
    title: 'Coupled and free-surface multiphysics',
    ids: ['fsi', 'cosim', 'two-fluids'],
  },
];

const KRATOS_CASES = [
  {
    id: 'cantilever',
    title: 'Structural cantilever',
    apps: '`KratosStructuralMechanicsApplication`',
    description: 'Two-dimensional plane-strain structural model with 10 nodes and 4 quadrilateral elements. `left` is fixed; `right` carries a downward line load of 1 MN/m. Final maximum vertical displacement: -0.25312169 mm.',
    results: ['vtk_output/Structure_0_1.vtk'],
  },
  {
    id: 'lid_driven_cavity',
    title: 'Lid-driven cavity',
    apps: '`KratosFluidDynamicsApplication`',
    description: 'Two-dimensional monolithic fluid case with 121 nodes and 200 elements. The final output is at time 30 and carries `VELOCITY` and `PRESSURE`; the measured maximum speed is 1.0 in the case units.',
    results: ['vtk_output/FluidModelPart_0_30.vtk'],
  },
  {
    id: 'multistage_load_steps',
    title: 'Two-stage structural load',
    apps: '`KratosStructuralMechanicsApplication`',
    description: 'Two-stage structural case on one 55-node, 40-element mesh; the second stage doubles the line load. Maximum vertical displacement magnitudes: 0.39978517 mm (stage one) and 0.79957047 mm (stage two).',
    results: ['vtk_stage_1/Structure_0_1.vtk', 'vtk_stage_2/Structure_0_1.vtk'],
  },
];

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const sha256File = (file) => sha256(fs.readFileSync(file));
export const sha256Text = (text) => sha256(Buffer.from(text, 'utf8'));

const toPosix = (p) => p.split(path.sep).join('/');
const cell = (text) => String(text).replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** Rejects a relative path that would escape the output or is not POSIX-safe. */
function safeRelative(name, context) {
  if (typeof name !== 'string' || name === '' || name.includes('\\') || name.includes('\0') || name.startsWith('/') || /^[A-Za-z]:/.test(name)) {
    throw new Error(`${context}: unsafe path "${name}"`);
  }
  const parts = name.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..')) throw new Error(`${context}: unsafe path "${name}"`);
  return parts.join('/');
}

function pathsFor(rootDir) {
  return {
    published: path.join(rootDir, 'doc/public/examples/tutorials'),
    shots: path.join(rootDir, 'doc/public/screenshots'),
    guide: path.join(rootDir, 'doc/guide'),
    kratos: path.join(rootDir, 'doc/public/examples/kratos'),
    upstream: path.join(rootDir, 'doc/public/examples/kratos-upstream'),
    fitCad: path.join(rootDir, 'doc/public/examples/fit-cad'),
    openscad: path.join(rootDir, 'doc/public/examples/openscad'),
  };
}

// ---------------------------------------------------------------------------
// Link rewriting
// ---------------------------------------------------------------------------

/**
 * Rewrites KKSS documentation links in copied/generated prose so they work in
 * the standalone examples repository: `/screenshots/…` becomes a relative path
 * under `screenshots/`, and `/guide/…` links plus bare `tutorial-…` page links
 * point at the published KKSS documentation site.
 */
export function rewriteLinks(markdown, { screenshotsPrefix = '../../screenshots', docsBase = GUIDE_BASE } = {}) {
  const base = String(screenshotsPrefix).replace(/\/+$/, '');
  const docs = String(docsBase).replace(/\/+$/, '');
  const stripMd = (target) => target.replace(/\.md(?=$|#)/, '');
  const mapTarget = (target) => {
    if (target.startsWith('/screenshots/')) return `${base}/${target.slice('/screenshots/'.length)}`;
    if (target.startsWith('/guide/')) return `${docs}/${stripMd(target.slice('/guide/'.length))}`;
    if (/^tutorial-[a-z0-9-]+(?:\.md)?(?:#.*)?$/.test(target)) return `${docs}/${stripMd(target)}`;
    return target;
  };
  return markdown.replace(/\]\(([^)\s]+)(\s+"[^"]*")?\)/g, (match, target, title = '') => `](${mapTarget(target)}${title})`);
}

// ---------------------------------------------------------------------------
// Payload verification
// ---------------------------------------------------------------------------

/**
 * Verifies every file named in a case's verification.json is present and has
 * the recorded SHA-256. Throws with the file and both hashes on a mismatch.
 * Pure enough to test with a temporary directory and a hand-written record.
 */
export function verifyPayloadHashes(caseDir, report) {
  let verified = 0;
  for (const [name, expected] of Object.entries(report.files ?? {})) {
    const rel = safeRelative(name, `${report.case}: verification.json files`);
    if (!/^[0-9a-f]{64}$/.test(String(expected))) throw new Error(`${report.case}: invalid SHA-256 for ${rel}`);
    const file = path.join(caseDir, ...rel.split('/'));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      throw new Error(`${report.case}: payload file ${rel} is missing (expected SHA-256 ${expected})`);
    }
    const actual = sha256File(file);
    if (actual !== expected) {
      throw new Error(`${report.case}: payload file ${rel} has SHA-256 ${actual}, expected ${expected}`);
    }
    verified++;
  }
  return verified;
}

// ---------------------------------------------------------------------------
// Case metadata helpers
// ---------------------------------------------------------------------------

function firstParagraph(rootDir, file) {
  const markdown = fs.readFileSync(path.join(pathsFor(rootDir).guide, file), 'utf8');
  const lines = markdown.split(/\r?\n/);
  const h1 = lines.findIndex((line) => line.startsWith('# '));
  let i = h1 >= 0 ? h1 + 1 : 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const paragraph = [];
  while (i < lines.length && lines[i].trim()) paragraph.push(lines[i++].trim());
  if (!paragraph.length) throw new Error(`${file}: no overview paragraph after the title`);
  return paragraph.join(' ');
}

/** Kratos pip packages the case needs, as `Kratos…` names without a version. */
function kratosPackagesFor(rootDir, id) {
  const dir = path.join(pathsFor(rootDir).published, id);
  const packages = [];
  const add = (name) => {
    const normalized = name.startsWith('Kratos') ? name : `Kratos${name}`;
    if (!packages.includes(normalized)) packages.push(normalized);
  };
  // The runner's explicit preflight list is the most direct requirement; the
  // shared tutorial metadata may name additional solver packages (e.g. LinearSolvers).
  for (const file of fs.readdirSync(dir).filter((f) => /^MainKratos.*\.py$/.test(f)).sort()) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    const match = text.match(/_KKSS_REQUIRED_APPLICATIONS\s*=\s*\[([^\]]*)\]/);
    if (match) for (const name of match[1].matchAll(/"([^"]+)"/g)) add(name[1]);
  }
  if (!packages.length) {
    const recipe = JSON.parse(fs.readFileSync(path.join(dir, 'recipe.json'), 'utf8'));
    const apps = recipe.preflight?.applications;
    if (Array.isArray(apps)) for (const name of apps) add(name);
  }
  if (!packages.length) {
    for (const file of fs.readdirSync(dir).filter((f) => /^ProjectParameters.*\.json$/.test(f)).sort()) {
      const text = fs.readFileSync(path.join(dir, file), 'utf8');
      for (const match of text.matchAll(/KratosMultiphysics\.(\w+)Application\./g)) add(`${match[1]}Application`);
    }
  }
  for (const name of KRATOS_PACKAGES[id] ?? []) add(name);
  return packages;
}

/** Human-readable description for a case payload file (all published names are covered; new kinds must be added here). */
function describeCaseFile(name) {
  const rules = [
    [/^README\.md$/, 'This generated overview'],
    [/^verification\.json$/, 'Recorded solver checks, environment and SHA-256 hashes of the payload files'],
    [/^LICENSE$/, 'Case license (AGPL-3.0-or-later)'],
    [/^recipe\.json$/, 'Publish-time generation recipe (geometry, Parts, assignments, materials and problemtype settings)'],
    [/^kkss-convergence-v2\.jsonl$/, 'Recorded convergence-monitor stream from the solve'],
    [/^ProjectParameters.*\.json$/, 'Generated Kratos problem parameters'],
    [/^(?:(?:Structural|Fluid|Solid|Buoyancy|ConvectionDiffusion|Topography))?Materials\.json$/, 'Generated Kratos materials file'],
    [/^MainKratos.*\.py$/, 'KKSS runner script for the standalone Kratos solve'],
    [/^kkss_multistage_stages\.py$/, 'Multi-stage orchestration helper for the eigen and harmonic stages'],
    [/\.edits\.json$/, 'Saved CAD edit history sidecar replayed on open'],
    [/\.parts\.json$/, 'Named Parts sidecar'],
    [/\.mesh\.json$/, 'Saved mesh-settings sidecar'],
    [/\.(?:brep|stp|step)$/, 'CAD geometry (open in Pre-Processing)'],
    [/^mesh\.mdpa$/, 'Exported Kratos MDPA mesh (open in Post-Processing)'],
    [/^(?:mesh|tunnel)\.kratoscase\.json$/, 'Saved Problemtype case state'],
    [/^tunnel\.kratosvwt\.json$/, 'Saved virtual wind-tunnel plan and report state'],
    [/^tunnel\.mdpa$/, 'Published virtual wind-tunnel mesh (open in Post-Processing)'],
    [/^tunnel_body\.stl$/, 'Sphere body skin used by the wind-tunnel wizard'],
    [/^(?:mesh|tunnel)_case\.mdpa$/, 'Generated case mesh carrying the case submodel parts'],
    [/^mesh_adapted\d+\.mdpa$/, 'Adapted cycle mesh (open the matching `_case.mdpa` for its generated case)'],
    [/^mesh_adapted\d+_case\.mdpa$/, 'Generated case mesh for the adapted refinement cycle'],
    [/^mesh_(?:Fluid|Structural)\.mdpa$/, 'Per-participant mesh for the partitioned/coupled solve'],
    [/^obstacle-channel\.svg$/, 'Reference sketch of the obstacle channel geometry'],
  ];
  const basename = name.includes('/') ? name.slice(name.lastIndexOf('/') + 1) : name;
  for (const [pattern, description] of rules) if (pattern.test(basename)) return description;
  return null;
}

function describeFile(name, context) {
  const description = describeCaseFile(name);
  if (!description) throw new Error(`${context}: no README description for file ${name}`);
  return description;
}

function tutorialSlug(id) {
  return (PAGES[id] ?? 'tutorial-eigen.md').replace(/\.md$/, '');
}

function tutorialUrl(id) {
  return `${GUIDE_BASE}/${tutorialSlug(id)}`;
}

function fileTable(entries) {
  const lines = ['| File | Description |', '|---|---|'];
  for (const { name, description } of entries) lines.push(`| [\`${cell(name)}\`](${name}) | ${cell(description)} |`);
  return lines.join('\n');
}

function shotCaption(shot, caseEntry) {
  switch (shot.producer) {
    case 'manual': {
      if (shot.file.endsWith('-geometry.png')) return `CAD geometry — ${caseEntry.geometry} with the Parts panel`;
      if (shot.file.endsWith('-setup.png')) return 'Problemtype setup — Parts and Materials';
      if (shot.file.endsWith('-setup-conditions.png')) return 'Problemtype conditions — boundary conditions and loads';
      if (shot.file.endsWith('-setup-solver.png')) return 'Problemtype solution settings, preflight and Generate';
      if (shot.file.endsWith('-mesh.png')) return 'Exported mesh in Post-Processing';
      return 'Pre-run capture in KKSS';
    }
    case 'fe-mesh':
      return 'FE mesh generated in CAD';
    case 'parts':
      return 'Named Parts in CAD';
    case 'wizard':
      return `Virtual wind tunnel wizard — step ${Number(shot.step ?? 0) + 1}${shot.phase === 'result' ? ' (built result)' : ''}`;
    case 'gallery': {
      const frame = shot.frame === 'last' ? ' (final frame)' : typeof shot.frame === 'number' ? ` (frame ${shot.frame})` : '';
      const modes = Array.isArray(shot.modes) && shot.modes.includes('Quiver') ? ' with vector glyphs' : '';
      return `${shot.field} result${frame}${modes}`;
    }
    case 'eigen': {
      const mode = String(shot.field ?? '').match(/^MODE(\d+)_DISPLACEMENT$/);
      return mode ? `Mode ${mode[1]} displacement — mode shape` : `${shot.field ?? 'Eigenvalue'} mode shape`;
    }
    case 'plot': {
      const stem = path.posix.basename(String(shot.recipe ?? 'plot'), '.json').replace(/[-_]+/g, ' ');
      return `Plot — ${stem}`;
    }
    case 'animation':
      return `Animation — ${shot.field} over time (GIF)`;
    case 'legacy': {
      const stem = shot.file.replace(/^tutorial-[^-]+-/, '').replace(/\.(png|gif)$/, '').replace(/[-_]+/g, ' ');
      return `${shot.file.endsWith('.gif') ? 'Result animation' : 'Result image'} — ${stem}`;
    }
    default:
      return 'Screenshot';
  }
}

function screenshotBlock(shots, caseEntry) {
  const lines = [];
  for (const shot of shots) {
    const caption = shotCaption(shot, caseEntry);
    lines.push(`![${caption}](../../screenshots/${shot.file})`, '', `*${caption}*`, '');
  }
  return lines.join('\n').trim();
}

// ---------------------------------------------------------------------------
// Per-case README
// ---------------------------------------------------------------------------

function renderVariantOverview(id, report) {
  if (id === 'eigen-free-free') {
    return [
      'This is the free-free companion of the [cantilever eigenmodes tutorial](' + tutorialUrl(id) + '): it removes the `Support`',
      'from the 18 × 4 × 5 mm bar and solves the unconstrained eigenvalue problem with the shifted Spectra eigensolver for',
      '10 modes (' + report.nodes + ' nodes, ' + report.elements + ' cells). The tutorial’s **The free-free bar** section',
      'documents the six rigid-body modes the shifted solver does not return and the bending/axial comparisons recorded in',
      '`verification.json`. Screenshots are shared with the base case — see [Cantilever eigenmodes](../eigen/README.md#screenshots).',
    ].join(' ');
  }
  const info = EIGEN_VARIANTS[id];
  const sibling = info.level === 'coarse'
    ? 'the base case at 0.8 mm ([`eigen`](../eigen/README.md)) and the fine level at 0.4 mm ([`eigen-fine`](../eigen-fine/README.md))'
    : 'the coarse level at 2.0 mm ([`eigen-coarse`](../eigen-coarse/README.md)) and the base case at 0.8 mm ([`eigen`](../eigen/README.md))';
  return [
    `This is the ${info.level}-mesh companion of the [cantilever eigenmodes tutorial](${tutorialUrl(id)}) and the`,
    `[base eigen case](../eigen/README.md): the same 18 × 4 × 5 mm cantilever and eigenvalue setup at mesh size ${info.meshSize}`,
    `(${report.nodes} nodes, ${report.elements} cells), published with ${sibling} for the three-level mesh-convergence`,
    `study. See [Mesh-convergence evidence](../../VERIFICATION.md#mesh-convergence-evidence) for the observed order and fine-level GCI.`,
  ].join(' ');
}

function renderCaseReadme(rootDir, id, { caseEntry, report, payloadNames, shots, packages }) {
  const variant = EIGEN_VARIANTS[id];
  const overview = variant
    ? renderVariantOverview(id, report)
    : rewriteLinks(firstParagraph(rootDir, PAGES[id]), { screenshotsPrefix: '../../screenshots' });
  const runner = payloadNames.find((name) => /^MainKratos.*\.py$/.test(name)) ?? 'MainKratos.py';
  const geometry = caseEntry.geometry;
  const meshName = payloadNames.includes('mesh.mdpa') ? 'mesh.mdpa' : payloadNames.includes('tunnel.mdpa') ? 'tunnel.mdpa' : null;
  const packageLine = packages.length
    ? packages.map((name) => `\`${name}==${KRATOS_VERSION}\``).join(', ')
    : 'Kratos core only (no application packages required)';
  const lines = [
    `# ${caseEntry.title}`,
    '',
    overview,
    '',
    `[KKSS tutorial](${tutorialUrl(id)}) · [Full verification table](../../VERIFICATION.md) · [All examples](../../README.md)${variant ? ` · [Base eigen case](../eigen/README.md)` : ''}`,
    '',
    '## Prerequisites',
    '',
    `- **KKSS** for the interactive CAD → mesh → Problemtype → solver workflow: [download](https://loumalouomega.github.io/KKSS/download) or [build from source](${KKSS_REPO}).`,
    `- **Kratos Multiphysics ${KRATOS_VERSION}** with ${packageLine} for the standalone solve.`,
    `- The recorded verification used Python ${report.python}, Kratos ${report.kratos} and \`OMP_NUM_THREADS=${report.threads ?? 2}\`.`,
    '',
    '## Files',
    '',
    fileTable([
      ...payloadNames.map((name) => ({ name, description: describeFile(name, `${id}`) })),
      { name: 'verification.json', description: describeFile('verification.json', id) },
      { name: 'README.md', description: describeFile('README.md', id) },
    ]),
    '',
    'The payload bytes are copied unchanged from the published KKSS case; their SHA-256 hashes are recorded in [`verification.json`](verification.json) and checked by the exporter. `README.txt` and the downloadable `.zip` archive are not duplicated — this directory is the published case itself.',
    '',
    '## Open in KKSS',
    '',
  ];

  if (id === 'wind-tunnel') {
    lines.push(
      '1. Open `sphere.brep` in **Pre-Processing** (CAD). The body is one `addSphere` op replayed from the sidecars.',
      '2. The wizard mesh and prepared case are published as `tunnel.mdpa`, with `tunnel.kratosvwt.json` (plan and report) and `tunnel.kratoscase.json` (prepared case). Open `tunnel.mdpa` in **Post-Processing** to inspect the case.',
      '3. To rerun, set **Settings ▸ Kratos ▸ Python Interpreter** to an environment with Kratos 10.4.3 and the applications above, click **Check environment** on Home and then **Run case**. Results go to `vtk_output/` and are not included here.',
    );
  } else {
    lines.push(
      `1. Open \`${geometry}\` in **Pre-Processing** (CAD). The \`.edits.json\`, \`.parts.json\` and \`.mesh.json\` sidecars replay the documented geometry edits, named Parts and mesh settings.`,
      meshName
        ? `2. Open \`${meshName}\` in **Post-Processing** for the saved Problemtype setup (\`mesh.kratoscase.json\`).`
        : '2. Open the case mesh in **Post-Processing** for the saved Problemtype setup.',
      '3. To rerun, set **Settings ▸ Kratos ▸ Python Interpreter** to an environment with Kratos 10.4.3 and the applications above, click **Check environment** on Home and then **Run case**. Solver output is written by the case and is not included here.',
    );
  }
  if (id === 'adaptive-l') {
    lines.push('', 'The directory also carries the adapted cycle meshes `mesh_adapted1.mdpa` and `mesh_adapted2.mdpa`, each with its `_case.mdpa` case mesh beside it; follow the tutorial’s reproduction section to regenerate each cycle.');
  }
  lines.push(
    '',
    'Files from this repository are not registered with KKSS’s built-in example menu: open them with **File ▸ Open…** (or pass the path on the command line). **Help ▸ Examples**, `kkss --example <id>` and `kkss://open?example=<id>` only unpack the ids bundled inside KKSS itself.',
    '',
    '## Run standalone',
    '',
    'Run from a writable copy of this directory with a Python interpreter that can import the Kratos applications listed above; rerunning overwrites generated outputs.',
    '',
    '```sh',
    `cd examples/${id}`,
    `OMP_NUM_THREADS=${report.threads ?? 2} python ${runner}`,
    '```',
    '',
  );
  if (id === 'two-fluids') {
    lines.push(
      'Kratos 10.4.3’s stock serial two-fluid wrapper imports the singular module name `navier_stokes_two_fluid_solver` while the package ships the plural one. Create the one-line alias once in the interpreter you use (see the [tutorial’s reproduction section](' + tutorialUrl(id) + '#reproduce-and-download)):',
      '',
      '```bash',
      "echo 'from KratosMultiphysics.FluidDynamicsApplication.navier_stokes_two_fluids_solver import *' \\",
      '  > <kratos>/KratosMultiphysics/FluidDynamicsApplication/navier_stokes_two_fluid_solver.py',
      '```',
      '',
    );
  }
  if (id === 'adaptive-l') {
    lines.push('The command above runs the base cycle; the tutorial’s **Reproduce and download** section explains solving the adapted cycles with their own mesh stems.', '');
  }
  lines.push(
    '## Recorded run and verification',
    '',
    verifiedIsland(report),
    '',
    'The raw record — environment, checks, revision identities and the SHA-256 hash of every payload file — is [`verification.json`](verification.json).',
    '',
    '## Screenshots',
    '',
  );

  if (variant) {
    lines.push(
      'This companion has no separate screenshot captures. Screenshots, the setup walkthrough and the comparison figures live with the base case: [Cantilever eigenmodes — screenshots](../eigen/README.md#screenshots).',
      '',
    );
    return lines.join('\n');
  }

  const preRun = shots.filter((shot) => PRE_RUN_PRODUCERS.has(shot.producer));
  const results = shots.filter((shot) => RESULT_PRODUCERS.has(shot.producer));
  if (preRun.length) {
    lines.push('### Pre-run captures', '', 'Taken in KKSS from the geometry, Problemtype setup and exported mesh, without running the solver.', '', screenshotBlock(preRun, caseEntry), '');
  }
  if (results.length) {
    lines.push(
      '### Result screenshots',
      '',
      'Captured from the recorded Kratos solve. They are illustrations of that recorded run, not regenerated by this repository; solver output files are not shipped — run the case to produce your own.',
      '',
      screenshotBlock(results, caseEntry),
      '',
    );
  } else {
    lines.push(
      '### Result screenshots',
      '',
      'None are included: the captures above show the pre-run geometry, setup and generated mesh only. No result screenshot or solver output is included in this repository; rerun the case with Kratos 10.4.3 to produce its `vtk_output`.',
      '',
    );
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Root README, VERIFICATION.md and the non-tutorial example READMEs
// ---------------------------------------------------------------------------

function headlineCheck(report) {
  const row = checkRows(report.checks).find((r) => r.limit);
  return row ? `\`${row.name}\`: ${row.measured} (${row.limit})` : '—';
}

function renderRootReadme(rootDir, caseIds, reportById, shotsByCase) {
  const withResults = caseIds.filter((id) => (shotsByCase.get(id) ?? []).some((shot) => RESULT_PRODUCERS.has(shot.producer)));
  const preOnly = caseIds.filter((id) => !withResults.includes(id) && (shotsByCase.get(id) ?? []).length > 0);
  const companions = caseIds.filter((id) => !withResults.includes(id) && !preOnly.includes(id));
  const shotsSentence = `Of the ${caseIds.length} tutorial cases, ${withResults.length} include result images captured from recorded solves, ${preOnly.length} newer cases have pre-run captures only (geometry, Problemtype setup and generated mesh)${companions.length ? `, and the ${companions.length} eigen companions share the base case’s screenshots` : ''}.`;
  const lines = [
    '<div align="center">',
    '  <img src="logo.png" alt="Open book with triangular mesh pages above KKSS" width="96" height="96" />',
    '  <h1>KKSS Examples</h1>',
    '</div>',
    '',
    `Worked examples for [KKSS (Keep Kratos Simple Stupid)](https://github.com/loumalouomega/KKSS), the desktop pre- and post-processing app for [Kratos Multiphysics](https://github.com/KratosMultiphysics/Kratos). The repository collects **${caseIds.length} solver-verified tutorial cases** — each with its CAD geometry, mesh, Problemtype setup, generated Kratos case files, verification record and screenshots — plus the MIT-licensed worked Kratos reference cases, the mesh → CAD (Fit to CAD) example and the OpenSCAD example.`,
    '',
    `Start with the [case index](#tutorial-cases) or the [verification table](VERIFICATION.md). Each case directory has a README with its prerequisites, file list, how to open it in KKSS, the standalone command and its recorded checks. The published KKSS documentation has a walkthrough for every case at [loumalouomega.github.io/KKSS](${KKSS_SITE}/guide/tutorial-geometry-to-results) (the three eigen companions are covered by the cantilever eigenmodes tutorial).`,
    '',
    'Browse [editable Kratos projects](https://github.com/loumalouomega/KKSS-Examples/tree/master/native) or the [versioned download index](tutorials-v1.json).',
    '',
    '## What is in this repository',
    '',
    '- **`examples/<tutorial-case>/`** — the published case payload, `verification.json` and a generated `README.md`. Solver output (VTK etc.) is **not** shipped for tutorial cases: every case starts at its inputs so you can regenerate results yourself.',
    `- **\`examples/kratos/\`** — three small MIT-licensed reference cases that do include completed VTK results from a Kratos ${KRATOS_VERSION} solve.`,
    '- **`examples/fit-cad/`** — a 100,000-triangle sphere skin fitted to one exact analytic sphere, with the B-rep/IGA side-channel files.',
    '- **`examples/openscad/`** — a parametric OpenSCAD bracket evaluated by the bundled OpenSCAD build.',
    '- **`screenshots/`** — every screenshot referenced by the case READMEs (pre-run captures and recorded result images).',
    '- **`VERIFICATION.md`** — the full checks table and the cantilever mesh-convergence evidence generated from each `verification.json`.',
    '',
    `${shotsSentence} No tutorial case ships solver output files; rerun a case to regenerate them.`,
    '',
    '## Three-mesh benchmarks', '',
    'These packages are maintained separately under `benchmarks/`. See the [verification guide](https://loumalouomega.github.io/KKSS/guide/verification) for the analytical references.', '',
    ...benchmarks.map(({id, title}) => `- [${title}](https://github.com/loumalouomega/KKSS-Examples/tree/master/benchmarks/${id}) · [Download ZIP](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/${id}.zip)`),
    '',
    '## Models with published answers', '',
    'Also kept under `benchmarks/`: the input files only, with the expected answer in the linked page.', '',
    ...[['large-bend', 'Large-bend cantilever', 'tutorial-large-bend'], ['rotating-disc', 'Spinning disc', 'tutorial-rotating-disc'], ['nafems-heat', 'NAFEMS T2, T3 and T4 heat', 'tutorial-nafems'], ['clamped-plate', 'Clamped square plate', 'tutorial-clamped-plate'], ['pressurised-pipe', 'Pressurised thick pipe', 'tutorial-pressurised-pipe'], ['elliptical-bar', 'Twisted elliptical bar', 'tutorial-elliptical-bar'], ['buckling-column', 'Buckling column', 'tutorial-buckling-column'], ['loaded-bar', 'Vibrating bar under load', 'tutorial-loaded-bar'], ['two-spheres', 'Two charged spheres', 'tutorial-two-spheres'], ['heated-wire', 'Heated wire', 'tutorial-heated-wire'], ['mbb-beam', 'MBB beam', 'tutorial-mbb-beam'], ['stepped-shaft', 'Stepped shaft', 'tutorial-stepped-shaft'], ['ball-on-plate', 'Ball on a plate', 'tutorial-ball-on-plate'], ['nafems-stress', 'NAFEMS LE1 and LE10 stress', 'tutorial-nafems-stress'], ['cooks-membrane', 'Cook’s membrane', 'tutorial-cooks-membrane']]
      .map(([id, title, page]) => `- [${title}](https://github.com/loumalouomega/KKSS-Examples/tree/master/benchmarks/${id}) · [Download ZIP](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/${id}.zip) · [Expected answer](https://loumalouomega.github.io/KKSS/guide/${page})`),
    '',
    '## Tutorial cases',
    '',
  ];
  for (const family of FAMILIES) {
    lines.push(`### ${family.title}`, '', '| Case | Tutorial | Mesh | Headline verified check |', '|---|---|---|---|');
    for (const id of family.ids) {
      const entry = JSON.parse(fs.readFileSync(path.join(pathsFor(rootDir).published, id, 'recipe.json'), 'utf8'));
      if (!entry) throw new Error(`FAMILIES names unknown case ${id}`);
      const report = reportById.get(id);
      const mesh = `${report.nodes} nodes${report.elements ? ` / ${report.elements} cells` : ''}`;
      const tutorial = `[${id.startsWith('eigen-') ? 'Cantilever eigenmodes' : 'Tutorial'}](${tutorialUrl(id)})`;
      lines.push(`| [${cell(entry.title)}](examples/${id}/README.md) | ${tutorial} | ${cell(mesh)} | ${cell(headlineCheck(report))} |`);
    }
    lines.push('');
  }

  lines.push(
    '## Other examples',
    '',
    '| Example | What it is | Guide |',
    '|---|---|---|',
    `| [Worked Kratos reference cases](examples/kratos/README.md) | Three small MDPA cases with completed VTK results: a 2-D cantilever, a lid-driven cavity and a two-stage structural load. Input cases are MIT-licensed; see \`examples/kratos/LICENSE\` and \`NOTICE.md\`. | [Worked Kratos Cases](${KKSS_SITE}/guide/tutorial-kratos-examples) |`,
    '| [Kratos Examples cases](examples/kratos-upstream/README.md) | Twelve input-only cases (structural, contact, fluid, potential flow, poromechanics, shallow water) imported from KratosMultiphysics/Examples; Kratos BSD-4-Clause, no results shipped. | — |',
    `| [Mesh → CAD (Fit to CAD)](examples/fit-cad/README.md) | A 100,000-triangle sphere skin fitted to one exact spherical face, plus its \`.cad.json\` IGA side-channel and a refined NURBS version. | [Mesh to CAD](${KKSS_SITE}/guide/tutorial-mesh-to-cad) |`,
    `| [OpenSCAD](examples/openscad/README.md) | A parametric L-bracket evaluated and customised by KKSS's bundled OpenSCAD build; no OpenSCAD install needed. | [OpenSCAD, with No Install](${KKSS_SITE}/guide/tutorial-openscad) |`,
    '',
    '## Opening cases in KKSS',
    '',
    '- **Files in this repository:** clone or download it, then open any file with **File ▸ Open…** (or pass its path to `kkss`). CAD geometry opens in **Pre-Processing**, while `.mdpa`/VTK files open in **Post-Processing**. Each case README names its geometry, mesh and generated inputs.',
    '- **Built-in examples only:** KKSS’s **Help ▸ Examples**, `kkss --example <id> [--into <folder>]` and `kkss://open?example=<id>` only unpack the tutorial ids bundled inside the app. They do not read this repository and cannot open arbitrary case folders from it; use **File ▸ Open…** for these files.',
    '',
    '## Running cases standalone',
    '',
    'The tutorial cases contain generated Kratos inputs (`ProjectParameters.json`, materials file, `MainKratos.py` or `MainKratosCoSim.py`). From a writable copy of a case directory, with a Python interpreter that can import the Kratos applications named in its README:',
    '',
    '```sh',
    'cd examples/<case-id>',
    'OMP_NUM_THREADS=2 python MainKratos.py',
    '```',
    '',
    `The CoSimulation case uses \`MainKratosCoSim.py\`; the two-fluid dam-break case needs a one-file alias for the stock Kratos ${KRATOS_VERSION} serial two-fluid wrapper, described in its [tutorial](${GUIDE_BASE}/tutorial-two-fluids#reproduce-and-download) and its README. The recorded verification used Python 3.12.14, Kratos Multiphysics ${KRATOS_VERSION} and two OpenMP threads (\`OMP_NUM_THREADS=2\`). Rerunning overwrites generated outputs. The cases under \`examples/kratos/\` also ship their VTK results and run with the same command inside each case folder; \`examples/fit-cad/\` and \`examples/openscad/\` are CAD-side examples opened in KKSS.`,
    '',
    '## Verification',
    '',
    `Every tutorial case carries a \`verification.json\` with its solver-produced checks, the recorded environment and the SHA-256 hash of each payload file; [VERIFICATION.md](VERIFICATION.md) collects the full table and the cantilever mesh-convergence evidence. The exporter verifies every payload hash before copying it. These are recorded tutorial checks with the documented tolerances, not formal solver certification.`,
    '',
    '## Screenshots',
    '',
    `All ${CATALOG.length + EXTRA_SCREENSHOTS.length} images live in [\`screenshots/\`](screenshots) and are embedded in the case and CAD-example READMEs. Pre-run captures were taken in KKSS (CAD geometry, Problemtype setup, exported mesh and wizard steps); result screenshots were captured from recorded Kratos runs. ${preOnly.length} newer tutorial cases include pre-run captures only, with no result screenshot or solver output shipped${companions.length ? `; the ${companions.length} eigen companions link to the base case’s screenshots` : ''}.`,
    '',
    '### Pre-run captures of the newer tutorial cases',
    '',
    'The geometry captures added for those cases; every case README below embeds its full set of pre-run captures.',
    '',
    '| Case | CAD geometry capture |',
    '|---|---|',
    ...preOnly.flatMap((id) => {
      const entry = JSON.parse(fs.readFileSync(path.join(pathsFor(rootDir).published, id, 'recipe.json'), 'utf8'));
      const shot = (shotsByCase.get(id) ?? []).find((candidate) => PRE_RUN_PRODUCERS.has(candidate.producer) && candidate.file.endsWith('-geometry.png'));
      return shot ? [`| [${cell(entry.title)}](examples/${id}/README.md) | ![${shotCaption(shot, entry)}](screenshots/${shot.file}) |`] : [];
    }),
    '',
    '## Repository layout',
    '',
    '```text',
    'README.md',
    'VERIFICATION.md',
    'LICENSE',
    'examples/<tutorial-case>/README.md   one folder per tutorial case',
    'examples/kratos/README.md            three MIT reference cases with VTK results',
    'examples/kratos-upstream/README.md   twelve input-only cases from KratosMultiphysics/Examples',
    'examples/fit-cad/README.md           mesh → analytic CAD example',
    'examples/openscad/README.md          parametric OpenSCAD example',
    'screenshots/                         every embedded screenshot',
    '```',
    '',
    '## Licensing',
    '',
    `The repository and tutorial assets are distributed under **AGPL-3.0-or-later** — see [LICENSE](LICENSE), the per-case \`LICENSE\` copies and the \`LICENSE\` files in \`examples/fit-cad/\` and \`examples/openscad/\`. The three reference cases under [\`examples/kratos/\`](examples/kratos/README.md) are inputs from \`kratos-mcp-server\` 0.3.0 distributed under the **MIT License** ([examples/kratos/LICENSE](examples/kratos/LICENSE), [examples/kratos/NOTICE.md](examples/kratos/NOTICE.md)); that MIT license applies only to those reference-case inputs. Their VTK result files were generated locally with Kratos Multiphysics ${KRATOS_VERSION}.`,
    '',
    '## Regenerating this repository',
    '',
    'The benchmark folders and ZIPs are published separately by KKSS’s `tools/tutorials/publish.mjs --examples-out=../KKSS-Examples`. The exporter checks their records and payload hashes when the directory is present and leaves the packages in place.', '',
    'The remaining content is generated from a KKSS checkout (shared tutorial metadata, published cases, verification records and the screenshot catalog):',
    '',
    '```sh',
    'npm run examples:export -- --out ../KKSS-Examples',
    'npm run examples:export -- --out ../KKSS-Examples --check',
    '```',
    '',
    '`--check` validates hashes, required files and generated text without writing; rerunning the export rewrites generated files and prunes stale files under `examples/` and `screenshots/`. Edit the source cases or `tools/tutorials/exportExamples.mjs` in KKSS rather than hand-editing generated files here.',
  );
  return lines.join('\n');
}

function renderVerificationMarkdown(rootDir, rawReports, dirReports) {
  const shaSource = `**How this page is produced:** generated from each case’s published \`verification.json\` by KKSS’s \`tools/tutorials/verificationPage.mjs\` helpers (\`loadReports\`, \`renderTable\`, \`renderConvergence\`). Re-running the solves is a separate manual step; the [KKSS Verification page](${GUIDE_BASE}/verification) carries the same records.`;
  return [
    '# Verification',
    '',
    'Every geometry-to-results tutorial case in [`examples/`](examples) records what was checked against what when its case was generated and solved. This page collects those records in one table: each row is an asserted check with its limit, while checks without a limit stay on the case’s own README. These are **recorded tutorial checks with the tolerances shown, not formal solver certification**.',
    '',
    shaSource,
    '',
    `All tutorial records were produced with Python 3.12.14, Kratos Multiphysics ${KRATOS_VERSION} and two OpenMP threads unless their own record says otherwise. The separate three-mesh benchmarks include downloadable archives in \`benchmarks/\`. Every \`verification.json\` also carries the SHA-256 of each payload file in its folder, and the exporter verifies those hashes before copying.`,
    '',
    '## Recorded checks',
    '',
    renderTable(dirReports),
    '',
    '## Mesh-convergence evidence',
    '',
    renderConvergence(rawReports),
    '',
    '## Other examples',
    '',
    'The three reference cases in [`examples/kratos/`](examples/kratos/README.md) carry completed VTK results and MIT notices but no `verification.json`: they are small upstream inputs and the reported values are generated outputs, not analytical references. [`examples/fit-cad/`](examples/fit-cad/README.md) and [`examples/openscad/`](examples/openscad/README.md) are CAD-side examples without solver verification records.',
    '',
  ].join('\n');
}

function renderKratosReadme(rootDir, filesByCase) {
  const lines = [
    '# Worked Kratos reference cases',
    '',
    'These three small cases include their MDPA mesh, materials, solver parameters, runner and **VTK output from a completed Kratos solve**. They start from an MDPA case so you can inspect real result fields in KKSS without first building a geometry or mesh. They are the examples behind the KKSS guide’s [Worked Kratos Cases](https://loumalouomega.github.io/KKSS/guide/tutorial-kratos-examples) page.',
    '',
    'The cases were recorded with Python 3.12 and Kratos Multiphysics 10.4.3 on Linux x86-64 using two OpenMP threads. The checked-in VTK files are the solver output from those runs. Each `MainKratos.py` reads the adjacent `ProjectParameters.json` and runs its AnalysisStage (or Kratos’s sequential orchestrator for the staged case).',
    '',
    '## Cases',
    '',
  ];
  for (const example of KRATOS_CASES) {
    lines.push(
      `### ${example.title} (\`${example.id}\`)`,
      '',
      example.description,
      '',
      `- **Result${example.results.length === 1 ? '' : 's'}:** ${example.results.map((r) => `[\`${r}\`](${example.id}/${r})`).join(', ')}`,
      `- **Kratos application:** ${example.apps}`,
      '',
      '| File | What it is |',
      '|---|---|',
    );
    for (const rel of filesByCase.get(example.id) ?? []) {
      const basename = rel.includes('/') ? rel.slice(rel.lastIndexOf('/') + 1) : rel;
      const description = rel.endsWith('.vtk')
        ? 'Solver-produced VTK output from the recorded Kratos run'
        : basename === 'MainKratos.py'
          ? 'KKSS example runner using the standard Kratos Python API'
          : basename === 'Materials.json'
            ? 'Kratos materials definitions'
            : basename === 'ProjectParameters.json'
              ? 'Kratos problem parameters'
              : basename === 'mesh.mdpa'
                ? 'MDPA mesh (open in Post-Processing)'
                : describeFile(rel, `kratos/${example.id}`);
      lines.push(`| [\`${cell(rel)}\`](${example.id}/${rel}) | ${cell(description)} |`);
    }
    lines.push('');
  }
  lines.push(
    '## Open in KKSS',
    '',
    'Open any supplied VTK file directly in **Post-Processing** to inspect the result fields without rerunning. To rerun from the input, open `mesh.mdpa` in **Post-Processing**, run `MainKratos.py` from the embedded terminal, then open the generated VTK file. The supplied result files can also be opened directly. Use **File ▸ Open…** for files in this checkout: these folders are not registered with KKSS’s built-in **Help ▸ Examples** menu.',
    '',
    '## Run standalone',
    '',
    'Copy a case folder to a writable location and run it in a Python environment with Kratos Multiphysics 10.4.3 and the case’s application:',
    '',
    '```sh',
    'cd examples/kratos/cantilever',
    'OMP_NUM_THREADS=2 python MainKratos.py',
    '```',
    '',
    'If you manage that interpreter with uv, select the existing Kratos Python explicitly:',
    '',
    '```sh',
    'uv run --python /path/to/kratos/python --no-project python MainKratos.py',
    '```',
    '',
    '`uv` provides the runner; it does not by itself install Kratos or its applications. Rerunning overwrites the generated output directories.',
    '',
    '## Provenance and license',
    '',
    'The `cantilever`, `lid_driven_cavity` and `multistage_load_steps` input cases are from `kratos-mcp-server` 0.3.0, Copyright (c) 2026 Vicente Mataix Ferrándiz, and are distributed under the **MIT License** in this directory ([`LICENSE`](LICENSE), [`NOTICE.md`](NOTICE.md)). `MainKratos.py` is a KKSS example runner using the standard Kratos Python API. Their VTK result files were generated locally with Kratos Multiphysics 10.4.3; the MIT license applies to the upstream reference-case inputs, while the repository as a whole is AGPL-3.0-or-later.',
    '',
    `For the full CAD-to-solver workflow, see [Geometry to results](${KKSS_SITE}/guide/tutorial-geometry-to-results) and the [complete example collection](../../README.md).`,
  );
  return lines.join('\n');
}

function renderUpstreamReadme(manifest, filesByCase) {
  const lines = [
    '# Cases from the Kratos Examples repository',
    '',
    `Twelve self-contained cases imported unmodified from [KratosMultiphysics/Examples](${manifest.upstream}) (commit \`${manifest.commit.slice(0, 7)}\`). Each folder holds the upstream README, the \`source/\` case (MDPA mesh, \`ProjectParameters.json\`, materials, \`MainKratos.py\`) any small still images and, for the planar and beam cases, a \`geometry/\` folder with CAD reconstructed from the mesh outline by \`tools/tutorials/upstreamGeometry.mjs\` (STEP plus an editable BREP and its edits sidecar; curved boundaries are polylines, and the 3D press-fit and self-contact cases stay mesh-only). Animations and large images are not copied; their README links point to the upstream repository.`,
    '',
    'They ship **inputs only**: no solver was run for this repository, so there are no result files. Open the \`.mdpa\` mesh in KKSS **Post-Processing** to inspect the mesh and regions, or rerun the case with a matching Kratos installation (see each README for the required applications; the upstream cases target current Kratos and may need adjustments for 10.4.3).',
    '',
    '## Cases',
    '',
    '| Case | Area | Source files |',
    '|---|---|---|',
  ];
  for (const c of manifest.cases) {
    const mdpas = (filesByCase.get(c.id) ?? []).filter((f) => f.endsWith('.mdpa'));
    lines.push(`| [${cell(c.title)}](${c.id}/README.md) | ${cell(c.area)} | ${mdpas.map((f) => `[\`${cell(f.replace(/^source\//, ''))}\`](${c.id}/${f})`).join(', ')} |`);
  }
  lines.push(
    '',
    '## Provenance and license',
    '',
    'These cases are copied from KratosMultiphysics/Examples, which carries no license file of its own; by Kratos convention the Kratos core license (**BSD-4-Clause**, Copyright (c) 2016 Pooyan Dadvand, Riccardo Rossi, CIMNE) applies and is reproduced in [`LICENSE`](LICENSE) with attribution in [`NOTICE.md`](NOTICE.md). That license applies only to the files in this directory; the repository as a whole is AGPL-3.0-or-later. The BSD-4-Clause advertising clause applies: *This product includes Kratos Multi-Physics technology.*',
  );
  return lines.join('\n');
}

function renderUpstreamNotice(manifest) {
  return [
    '# Notice',
    '',
    `The cases in this directory are copied unmodified (README links to uncopied images aside) from ${manifest.upstream} at commit \`${manifest.commit}\`.`,
    '',
    'They are Kratos Multiphysics example cases by the Kratos contributors and CIMNE and are redistributed under the Kratos BSD-4-Clause license in [`LICENSE`](LICENSE). This product includes Kratos Multi-Physics technology.',
    '',
  ].join('\n');
}

function renderFitCadReadme() {
  return [
    '# Mesh → CAD (Fit to CAD)',
    '',
    'A worked mesh → analytic-CAD example for [KKSS](https://github.com/loumalouomega/KKSS), generated live by the app’s own pipeline (nothing here is hand-edited):',
    '',
    '| File | What it is |',
    '| --- | --- |',
    '| [`large-sphere.stl`](large-sphere.stl) | The source: a 100,000-triangle STL skin of a sphere (the CAD Preview fixture, renamed). Open it in CAD mode and run the Mesh Health panel’s **Fit to CAD…**, or call the assistant’s `fit_mesh_to_cad`. |',
    '| [`large-sphere.step`](large-sphere.step) | `fit_mesh_to_cad`’s output: a valid AP214 STEP solid whose **one face is one exact sphere** — 100,000 triangles replaced by a single analytic surface. Validated by OpenCASCADE’s own B-rep check (`valid: true`), volume ratio 1.0002 vs the source skin’s enclosed volume, Hausdorff deviation 0.2964 (model units, the STL’s own `mm`). |',
    '| [`large-sphere.cad.json`](large-sphere.cad.json) | The solid’s B-rep side channel (the optional `cadJsonPath` output): one trimmed rational NURBS face of degree 2 with [7, 5] knot spans and 35 control points — the file the IGA tools read. Open it with `load_model` like any format; `iga_sample` reports the inventory and re-samples every face (288 `quad9` cells at its automatic density). |',
    '| [`large-sphere-refined.cad.json`](large-sphere-refined.cad.json) | `iga_refine` on the `.cad.json` with `subdivisions: 2`: knot spans refined to [10, 7] and 35 → 70 control points, the geometry provably unchanged — the exact representation growth a fine isogeometric analysis or a denser sampling needs. |',
    '',
    'Reproduce inside the app: open `large-sphere.stl` in Pre-Processing, click **Check Healability** (the skin is clean), then **Fit to CAD…**, save the STEP, and ask the assistant to `iga_refine`/`iga_sample` the written `.cad.json`. Walk through it in [Mesh to CAD (Fit to CAD)](https://loumalouomega.github.io/KKSS/guide/tutorial-mesh-to-cad).',
    '',
    'Regenerate from a checkout with the bundled servers (any MCP client works):',
    '',
    '```text',
    'fit_mesh_to_cad  { "path": ".../large-sphere.stl", "outputPath": ".../large-sphere.step",',
    '                   "cadJsonPath": ".../large-sphere.cad.json" }',
    'iga_refine       { "path": ".../large-sphere.cad.json",',
    '                   "outputPath": ".../large-sphere-refined.cad.json", "subdivisions": 2 }',
    '```',
    '',
    '## Screenshots',
    '',
    '![The 100,000-triangle sphere skin in CAD](../../screenshots/fit-cad-source.png)',
    '',
    '*The source skin in Pre-Processing: 100,000 triangles, one closed component.*',
    '',
    '![The fitted solid reopened in CAD](../../screenshots/fit-cad-fitted.png)',
    '',
    '*The fitted STEP solid: one face, one exact sphere, editable like any STEP model.*',
    '',
    '## Licensing',
    '',
    'KKSS and these example assets are distributed under **AGPL-3.0-or-later**; see [`LICENSE`](LICENSE) and the repository root [`LICENSE`](../../LICENSE). The source STL is the CAD-Preview project’s own `examples/STL/large-sphere-100k.stl`.',
  ].join('\n');
}

function renderOpenscadReadme() {
  return [
    '# OpenSCAD example',
    '',
    'A parametric L-bracket for the [OpenSCAD walkthrough](https://loumalouomega.github.io/KKSS/guide/tutorial-openscad):',
    '',
    '| File | What it is |',
    '| --- | --- |',
    '| [`bracket.scad`](bracket.scad) | Source — five Customizer parameters (`base_w`, `base_d`, `height`, `thickness`, `hole_d`), plain OpenSCAD, no libraries |',
    '| [`LICENSE`](LICENSE) | AGPL-3.0-or-later license text |',
    '',
    'Copy `bracket.scad` into a scratch folder and follow along. Open it in CAD mode — KKSS evaluates `.scad` with its bundled OpenSCAD WebAssembly build, so nothing needs to be installed; a user-installed `openscad` binary stays as the fallback for the few constructs the bundled build declines. Applying a Customizer value writes `bracket.scad-params.json` beside *your copy* — the published file stays at its defaults.',
    '',
    '## Screenshots',
    '',
    '![The bracket evaluated by the bundled OpenSCAD build](../../screenshots/openscad-source.png)',
    '',
    '*`bracket.scad` at its defaults: 60 × 40 mm base, 40 mm upright, 6 mm walls, an 8 mm hole.*',
    '',
    '![The Customizer with an applied hole diameter](../../screenshots/openscad-customizer.png)',
    '',
    '*`hole_d = 12` applied: the override lives in `bracket.scad-params.json`, replayed as `-D hole_d=12`.*',
    '',
    '## Licensing',
    '',
    'KKSS and these example assets are distributed under **AGPL-3.0-or-later**; see [`LICENSE`](LICENSE) and the repository root [`LICENSE`](../../LICENSE).',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Plan and filesystem operations
// ---------------------------------------------------------------------------

function walkFiles(dir, prefix = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(abs, rel));
    else if (entry.isFile()) out.push({ rel, abs });
    else throw new Error(`unsupported entry ${abs}`);
  }
  return out;
}

/**
 * Builds the complete deterministic output plan for the examples repository.
 * Each entry carries its expected SHA-256; every hashed payload file is
 * verified against its case's verification.json while planning.
 */
// The app bundles this reviewed manifest. Network responses never supply paths,
// URLs, sizes or trusted digests. Native cases remain owned by KKSS-Examples.
function tutorialIndex(entries, caseIds, nativeRoot) {
  const catalog = [];
  function include(folder, id, title, family, files) {
    const mesh = files.find(f => f.name === 'mesh.mdpa' || f.name === 'tunnel.mdpa');
    if (!mesh || !files.some(f => f.name === 'verification.json') || catalog.some(c => c.id === id))
      throw Error(`Invalid tutorial entry: ${id}`);
    const bytes = files.reduce((total, f) => total + f.bytes, 0);
    catalog.push({ folder, id, title, family, bytes, mesh: mesh.name, files });
  }
  for (const id of caseIds) {
    const prefix = `examples/${id}/`;
    const payload = entries.filter(e => e.path.startsWith(prefix));
    const files = payload.map(e => ({
      name: e.path.slice(prefix.length), sha256: e.hash,
      bytes: e.kind === 'copy' ? fs.statSync(e.source).size : Buffer.byteLength(e.content),
    }));
    const recipe = payload.find(e => e.path === prefix + 'recipe.json');
    include('examples', id, JSON.parse(fs.readFileSync(recipe.source, 'utf8')).title,
      FAMILIES.find(f => f.ids.includes(id)).title, files);
  }
  if (nativeRoot && fs.existsSync(nativeRoot)) {
    for (const id of fs.readdirSync(nativeRoot).sort()) {
      const dir = path.join(nativeRoot, id);
      const record = path.join(dir, 'verification.json');
      if (!fs.existsSync(record)) {
        if (fs.existsSync(path.join(dir, 'mesh.mdpa'))) throw Error(`${id}: missing verification.json`);
        continue;
      }
      const report = JSON.parse(fs.readFileSync(record, 'utf8'));
      if (report.case !== id || !report.title || !report.family) throw Error(`${id}: incomplete verification.json`);
      verifyPayloadHashes(dir, report);
      const files = [...Object.keys(report.files).sort(), 'verification.json'].map(name => {
        const file = path.join(dir, name);
        return { name, bytes: fs.statSync(file).size, sha256: sha256File(file) };
      });
      for (const name of ['LICENSE', 'NOTICE.md']) {
        const file = path.join(nativeRoot, name);
        files.push({ name, bytes: fs.statSync(file).size, sha256: sha256File(file), shared: true });
      }
      include('native', id, report.title, report.family, files);
    }
  }
  return JSON.stringify({ version: 1, cases: catalog }, null, 2);
}

export function buildExamplesPlan(rootDir = DEFAULT_ROOT, nativeRoot) {
  const p = pathsFor(rootDir);
  const entries = [];
  const seen = new Set();
  const add = (entry) => {
    const rel = safeRelative(entry.path, 'examples plan');
    if (seen.has(rel)) throw new Error(`duplicate output path ${rel}`);
    seen.add(rel);
    entries.push({ ...entry, path: rel });
  };
  const addText = (rel, content) => {
    const text = content.endsWith('\n') ? content : `${content}\n`;
    const buffer = Buffer.from(text, 'utf8');
    add({ path: rel, kind: 'text', content: text, hash: sha256(buffer) });
  };
  const addCopy = (rel, source, expectedHash) => {
    if (!fs.existsSync(source) || !fs.statSync(source).isFile()) throw new Error(`missing source file ${source}`);
    const hash = sha256File(source);
    if (expectedHash && hash !== expectedHash) throw new Error(`${rel}: source SHA-256 ${hash} does not match recorded ${expectedHash}`);
    add({ path: rel, kind: 'copy', source, hash });
  };

  const publishedIds = fs.readdirSync(p.published, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(p.published, e.name, 'verification.json')))
    .map((e) => e.name)
    .sort();
  // New analytical refinement candidates enter generation before they are
  // publishable. Keep the standalone examples export pinned to solver-verified
  // records until their real runs and verification.json files are reviewed.
  const expected = cases.filter(c => !c.publicationPending);
  const caseIds = expected.filter(c => !benchmarkChecks[c.verificationFamily]).map(c => c.id);
  const missingCases = expected.map(c => c.id).filter((id) => !publishedIds.includes(id));
  const extraCases = publishedIds.filter(id => !expected.some(c => c.id === id));
  if (missingCases.length || extraCases.length) {
    throw new Error(`published tutorial cases do not match cases.mjs (missing: ${missingCases.join(', ') || 'none'}; unexpected: ${extraCases.join(', ') || 'none'})`);
  }

  const reportById = new Map();
  const shotsByCase = new Map();
  const packagesById = new Map();
  for (const id of caseIds) {
    const dir = path.join(p.published, id);
    const report = JSON.parse(fs.readFileSync(path.join(dir, 'verification.json'), 'utf8'));
    reportById.set(id, report);
    const payloadNames = Object.keys(report.files ?? {}).sort();
    const actualPayload = walkFiles(dir).map((f) => f.rel)
      .filter((name) => name !== 'README.txt' && name !== 'verification.json')
      .sort();
    if (JSON.stringify(actualPayload) !== JSON.stringify(payloadNames)) {
      const extra = actualPayload.filter((name) => !payloadNames.includes(name));
      const missing = payloadNames.filter((name) => !actualPayload.includes(name));
      throw new Error(`${id}: payload files do not match verification.json (extra: ${extra.join(', ') || 'none'}; missing: ${missing.join(', ') || 'none'})`);
    }
    verifyPayloadHashes(dir, report);
    const shots = CATALOG.filter((shot) => shot.case === id);
    shotsByCase.set(id, shots);
    const packages = kratosPackagesFor(rootDir, id);
    packagesById.set(id, packages);
    const caseEntry = JSON.parse(fs.readFileSync(path.join(dir, 'recipe.json'), 'utf8'));
    const readme = renderCaseReadme(rootDir, id, { caseEntry, report, payloadNames, shots, packages });
    for (const name of payloadNames) {
      const rel = safeRelative(name, `${id}: payload`);
      addCopy(`examples/${id}/${rel}`, path.join(dir, ...rel.split('/')), report.files[name]);
    }
    addCopy(`examples/${id}/verification.json`, path.join(dir, 'verification.json'));
    addText(`examples/${id}/README.md`, readme);
  }

  // Every family must cover the whole collection exactly once.
  const familyIds = FAMILIES.flatMap((family) => family.ids);
  const duplicated = familyIds.filter((id, i) => familyIds.indexOf(id) !== i);
  const uncovered = caseIds.filter((id) => !familyIds.includes(id));
  const unknown = familyIds.filter((id) => !caseIds.includes(id));
  if (duplicated.length || uncovered.length || unknown.length) {
    throw new Error(`family index does not match cases (duplicated: ${duplicated.join(', ') || 'none'}; uncovered: ${uncovered.join(', ') || 'none'}; unknown: ${unknown.join(', ') || 'none'})`);
  }

  // Screenshots: every catalog entry plus the four non-case captures.
  for (const shot of CATALOG) {
    if (!caseIds.includes(shot.case)) throw new Error(`screenshot catalog names unknown case ${shot.case}: ${shot.file}`);
    addCopy(`screenshots/${shot.file}`, path.join(p.shots, shot.file));
  }
  for (const file of EXTRA_SCREENSHOTS) addCopy(`screenshots/${file}`, path.join(p.shots, file));

  // Non-tutorial example folders.
  const kratosFiles = new Map();
  for (const example of KRATOS_CASES) {
    const dir = path.join(p.kratos, example.id);
    if (!fs.existsSync(dir)) throw new Error(`missing Kratos reference case ${dir}`);
    const files = walkFiles(dir);
    kratosFiles.set(example.id, files.map((f) => f.rel));
    for (const file of files) addCopy(`examples/kratos/${example.id}/${file.rel}`, file.abs);
  }
  addCopy('examples/kratos/LICENSE', path.join(p.kratos, 'LICENSE'));
  addCopy('examples/kratos/NOTICE.md', path.join(p.kratos, 'NOTICE.md'));
  addText('examples/kratos/README.md', renderKratosReadme(rootDir, kratosFiles));

  const upstreamManifest = JSON.parse(fs.readFileSync(path.join(p.upstream, 'manifest.json'), 'utf8'));
  const upstreamFiles = new Map();
  for (const c of upstreamManifest.cases) {
    const dir = path.join(p.upstream, c.id);
    if (!fs.existsSync(dir)) throw new Error(`missing upstream example ${dir}`);
    const files = walkFiles(dir);
    upstreamFiles.set(c.id, files.map((f) => f.rel));
    for (const file of files) if (file.rel !== 'README.md') addCopy(`examples/kratos-upstream/${c.id}/${file.rel}`, file.abs);
    const upstreamReadme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8').replace(/\s*$/, '\n');
    addText(`examples/kratos-upstream/${c.id}/README.md`, c.todo ? `${upstreamReadme}\n## TODO (KKSS)\n\n${c.todo}\n` : upstreamReadme);
  }
  addCopy('examples/kratos-upstream/LICENSE', path.join(p.upstream, 'LICENSE'));
  addText('examples/kratos-upstream/NOTICE.md', renderUpstreamNotice(upstreamManifest));
  addText('examples/kratos-upstream/README.md', renderUpstreamReadme(upstreamManifest, upstreamFiles));

  for (const file of walkFiles(p.fitCad)) {
    if (file.rel === 'README.md') continue;
    addCopy(`examples/fit-cad/${file.rel}`, file.abs);
  }
  for (const file of walkFiles(p.openscad)) {
    if (file.rel === 'README.md') continue;
    addCopy(`examples/openscad/${file.rel}`, file.abs);
  }
  addCopy('examples/openscad/LICENSE', path.join(p.published, 'LICENSE'));

  // Generated docs.
  addText('examples/fit-cad/README.md', renderFitCadReadme());
  addText('examples/openscad/README.md', renderOpenscadReadme());
  addCopy('logo.png', path.join(rootDir, 'icons/examples.png'));
  addText('README.md', renderRootReadme(rootDir, caseIds, reportById, shotsByCase));
  const rawReports = loadReports(p.published);
  const dirReports = publishedIds.map((id) => ({
    ...JSON.parse(fs.readFileSync(path.join(p.published, id, 'verification.json'), 'utf8')),
    case: id,
  }));
  addText('VERIFICATION.md', renderVerificationMarkdown(rootDir, rawReports, dirReports));
  addCopy('LICENSE', path.join(p.published, 'LICENSE'));

  addText('tutorials-v1.json', tutorialIndex(entries, caseIds, nativeRoot));
  return { entries, ownedRoots: [...OWNED_ROOTS], ownedFiles: [...OWNED_FILES] };
}

function checkOutput(plan, outDir) {
  const desired = new Map(plan.entries.map((entry) => [entry.path, entry]));
  const missing = [];
  const changed = [];
  for (const entry of plan.entries) {
    const abs = path.join(outDir, ...entry.path.split('/'));
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      missing.push(entry.path);
      continue;
    }
    if (sha256File(abs) !== entry.hash) changed.push(entry.path);
  }
  const stale = [];
  const rootSet = new Set(plan.entries.map((entry) => entry.path));
  for (const rootName of plan.ownedRoots) {
    const rootPath = path.join(outDir, rootName);
    if (!fs.existsSync(rootPath)) continue;
    const stat = fs.lstatSync(rootPath);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      stale.push(rootName);
      continue;
    }
    const walk = (dir, prefix) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const rel = `${prefix}/${entry.name}`;
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(abs, rel);
        else if (!rootSet.has(rel)) stale.push(rel);
      }
    };
    walk(rootPath, rootName);
  }
  for (const file of plan.ownedFiles) {
    const abs = path.join(outDir, file);
    if (fs.existsSync(abs) && fs.lstatSync(abs).isDirectory()) stale.push(file);
  }
  return { ok: missing.length === 0 && changed.length === 0 && stale.length === 0, missing, changed, stale };
}

function pruneOwned(outDir, plan) {
  const rootSet = new Set(plan.entries.map((entry) => entry.path));
  let removed = 0;
  for (const rootName of plan.ownedRoots) {
    const rootPath = path.join(outDir, rootName);
    if (!fs.existsSync(rootPath)) continue;
    const stat = fs.lstatSync(rootPath);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      fs.rmSync(rootPath, { recursive: true, force: true });
      removed++;
      continue;
    }
    const walk = (dir, prefix) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const rel = `${prefix}/${entry.name}`;
        const abs = path.join(dir, entry.name);
        if (entry.isSymbolicLink()) {
          if (!rootSet.has(rel)) { fs.unlinkSync(abs); removed++; }
        } else if (entry.isDirectory()) {
          walk(abs, rel);
          if (fs.readdirSync(abs).length === 0) fs.rmdirSync(abs);
        } else if (!rootSet.has(rel)) {
          fs.unlinkSync(abs);
          removed++;
        }
      }
    };
    walk(rootPath, rootName);
  }
  for (const file of plan.ownedFiles) {
    const abs = path.join(outDir, file);
    if (fs.existsSync(abs) && fs.lstatSync(abs).isDirectory()) {
      fs.rmSync(abs, { recursive: true, force: true });
      removed++;
    }
  }
  return removed;
}

function writeOutput(plan, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const removed = pruneOwned(outDir, plan);
  let written = 0;
  for (const entry of plan.entries) {
    const abs = path.join(outDir, ...entry.path.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    if (fs.existsSync(abs)) {
      const stat = fs.lstatSync(abs);
      if (stat.isSymbolicLink() || stat.isDirectory()) fs.rmSync(abs, { recursive: true, force: true });
    }
    if (entry.kind === 'copy') {
      const data = fs.readFileSync(entry.source);
      if (sha256(data) !== entry.hash) throw new Error(`${entry.path}: source changed while exporting`);
      fs.writeFileSync(abs, data);
    } else {
      fs.writeFileSync(abs, entry.content, 'utf8');
    }
    written++;
  }
  return { written, removed };
}

/**
 * Exports into `outDir` (writing) or validates an existing export when
 * `check: true`. Throws on unsafe targets, mismatched source hashes or missing
 * source files. Returns `{ ok, files, missing, changed, stale }` on check and
 * `{ ok, written, removed }` after writing.
 */
export function exportExamples({ rootDir = DEFAULT_ROOT, outDir, check = false } = {}) {
  if (!outDir) throw new Error('exportExamples requires an output directory (outDir / --out)');
  const out = path.resolve(outDir);
  const sourceRoot = path.resolve(rootDir);
  if (out === sourceRoot || out.startsWith(`${sourceRoot}${path.sep}`)) {
    throw new Error(`refusing to export into the KKSS checkout (${out})`);
  }
  // The publisher owns benchmarks/. Never copy or prune those inputs during an export.
  // Fresh exports can link to the public packages without a local benchmark checkout.
  if (fs.existsSync(path.join(out, 'benchmarks'))) {
    for (const { id } of benchmarks) {
      const dir = path.join(out, 'benchmarks', id);
      const record = path.join(pathsFor(sourceRoot).published, id, 'verification.json');
      if (sha256File(record) !== sha256File(path.join(dir, 'verification.json'))) {
        throw Error(id + ': benchmark verification record differs from KKSS');
      }
      verifyPayloadHashes(dir, JSON.parse(fs.readFileSync(record, 'utf8')));
      if (!fs.statSync(dir + '.zip').isFile()) throw Error(id + ': missing benchmark archive');
    }
  }
  const plan = buildExamplesPlan(sourceRoot, path.join(out, 'native'));
  if (check) {
    const result = checkOutput(plan, out);
    return { ...result, files: plan.entries.length };
  }
  const { written, removed } = writeOutput(plan, out);
  return { ok: true, written, removed };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  let outDir = null;
  let check = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') check = true;
    else if (arg === '--out') {
      outDir = argv[++i];
      if (!outDir) throw new Error('--out needs a directory');
    } else if (arg.startsWith('--out=')) outDir = arg.slice('--out='.length);
    else throw new Error(`unknown argument ${arg}`);
  }
  if (!outDir) throw new Error('usage: node tools/tutorials/exportExamples.mjs --out <dir> [--check]');
  return { outDir, check };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const { outDir, check } = parseArgs(process.argv.slice(2));
    const result = exportExamples({ outDir, check });
    if (!check) {
      console.log(`examples:export: wrote ${result.written} file${result.written === 1 ? '' : 's'} (removed ${result.removed} stale) into ${path.resolve(outDir)}`);
    } else if (result.ok) {
      console.log(`examples:export: ${path.resolve(outDir)} is up to date (${result.files} files)`);
    } else {
      const report = (label, list) => {
        if (!list.length) return;
        console.error(`  ${label} (${list.length}): ${list.slice(0, 12).join(', ')}${list.length > 12 ? ', …' : ''}`);
      };
      console.error(`examples:export: ${path.resolve(outDir)} is out of date`);
      report('missing', result.missing);
      report('changed', result.changed);
      report('stale', result.stale);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`examples:export: ${error.message}`);
    process.exitCode = 1;
  }
}
