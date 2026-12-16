/**
 * Solver-side negative controls (roadmap item 38b): variant cases that are
 * actually RE-SOLVED wrong — a coarsened mesh, a dropped load, a dropped
 * boundary condition, a one-iteration eigensolve — proving the tutorial
 * checks catch solver-side mistakes, not just perturbed fields
 * (`verify.py --controls`). Each variant starts from the published case
 * (geometry, sidecars and recorded state), mutates exactly one thing,
 * regenerates and re-solves on the pinned runtime, and must then fail
 * verification with exactly its named check (the one-iteration eigensolve
 * may instead return the wrong eigenvalue count, which the eigen verifier
 * asserts before any frequency check — any of these proves the layer
 * catches it).
 *
 * Run by .github/workflows/verification.yml after generation; locally:
 *   node tools/tutorials/solverControls.mjs [names...]
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { root, python, servers } from './mcp.mjs';

const exec = promisify(execFile);
const published = (id) => path.join(root, 'doc/public/examples/tutorials', id);
const selected = process.argv.slice(2);

async function copyCase(id, dir) {
  await fs.mkdir(dir, { recursive: true });
  for (const name of await fs.readdir(published(id))) {
    if (name === 'verification.json' || name === 'README.txt' || name === 'LICENSE') continue;
    await fs.copyFile(path.join(published(id), name), path.join(dir, name));
  }
}

/** The recorded case state, trimmed to the shape case_write_state accepts. */
async function readState(dir) {
  const raw = JSON.parse(await fs.readFile(path.join(dir, 'mesh.kratoscase.json'), 'utf8'));
  return { version: raw.version, problemtypeId: raw.problemtypeId, values: raw.values, assignments: raw.assignments, materials: raw.materials, output: raw.output };
}

async function solve(dir) {
  try {
    const { stdout, stderr } = await exec(python, ['MainKratos.py'], {
      cwd: dir, env: { ...process.env, OMP_NUM_THREADS: '2' }, timeout: 900_000, maxBuffer: 64 * 1024 * 1024,
    });
    await fs.writeFile(path.join(dir, 'solver.log'), stdout + stderr);
  } catch (e) {
    await fs.writeFile(path.join(dir, 'solver.log'), `${e.stdout ?? ''}\n${e.stderr ?? ''}`);
    throw new Error(`variant solve failed in ${dir} (see solver.log)`);
  }
}

/** verify.py must FAIL, and its assertion must name the expected check. */
async function expectFailure(caseId, dir, expected) {
  let stdout = '', stderr = '';
  try {
    ({ stdout } = await exec(python, [path.join(root, 'tools/tutorials/verify.py'), caseId, dir], { maxBuffer: 16 * 1024 * 1024 }));
  } catch (e) {
    stdout = e.stdout ?? ''; stderr = e.stderr ?? '';
  }
  const message = stderr.split('\n').filter(Boolean).at(-1) ?? '';
  const ok = expected.some((token) => message.includes(token));
  if (!ok) {
    throw new Error(`control for ${caseId} in ${dir} was not detected as ${expected.join(' | ')} (verify said: ${stdout.slice(0, 200) || message})`);
  }
  console.log(`ok ${path.basename(dir)}: ${message.replace(/^AssertionError: /, '')}`);
}

const mcp = await servers();
const out = await fs.mkdtemp(path.join(os.tmpdir(), 'kkss-solver-controls-'));
console.log(`solver-controls working directory: ${out}`);
let failed = false;
const run = async (name, fn) => {
  if (selected.length && !selected.includes(name)) return;
  try {
    await fn();
  } catch (e) {
    failed = true;
    console.error(`${name}: FAILED — ${e.message}`);
  }
};

try {
  // Coarsened mesh: same geometry and state, mesh size 0.8 mm -> 8 mm.
  await run('structural-coarse', async () => {
    const dir = path.join(out, 'structural-coarse');
    await copyCase('structural', dir);
    const geometry = path.join(dir, 'cantilever.stp');
    const options = { dimension: 3, sizeMin: 8, sizeMax: 8 };
    await mcp.call('cad__export_mesh', { path: geometry, outputPath: path.join(dir, 'mesh.mdpa'), format: 'mdpaElements', unit: 'm', options });
    const state = await readState(dir);
    await mcp.call('mesh__case_write_state', { meshPath: path.join(dir, 'mesh.mdpa'), state });
    await mcp.call('mesh__case_generate', { meshPath: path.join(dir, 'mesh.mdpa') });
    await solve(dir);
    await expectFailure('structural', dir, ['beam_displacement_relative_error']);
  });

  // Dropped load: the surface pressure assignment is removed (support stays).
  await run('structural-no-load', async () => {
    const dir = path.join(out, 'structural-no-load');
    await copyCase('structural', dir);
    const state = await readState(dir);
    state.assignments = state.assignments.filter((a) => a.conditionId !== 'surfacePressure');
    await mcp.call('mesh__case_write_state', { meshPath: path.join(dir, 'mesh.mdpa'), state });
    await mcp.call('mesh__case_generate', { meshPath: path.join(dir, 'mesh.mdpa') });
    await solve(dir);
    await expectFailure('structural', dir, ['beam_displacement_relative_error']);
  });

  // One-iteration eigensolve: the spectrum comes back underconverged.
  await run('eigen-one-iteration', async () => {
    const dir = path.join(out, 'eigen-one-iteration');
    await copyCase('eigen', dir);
    const state = await readState(dir);
    state.values.problem.eigenMaxIteration = 1;
    await mcp.call('mesh__case_write_state', { meshPath: path.join(dir, 'mesh.mdpa'), state });
    await mcp.call('mesh__case_generate', { meshPath: path.join(dir, 'mesh.mdpa') });
    await solve(dir);
    // The one-iteration spectrum lands the first mode within the loose
    // Euler-Bernoulli tolerance but outside the tighter Timoshenko one —
    // either assertion (or a short spectrum) proves detection.
    await expectFailure('eigen', dir, ['first_lateral_frequency_relative_error', 'first_lateral_timoshenko_relative_error', 'Expected 3 eigenvalues']);
  });

  // Dropped boundary condition: the hot end of the thermal bar floats.
  await run('thermal-no-hot', async () => {
    const dir = path.join(out, 'thermal-no-hot');
    await copyCase('thermal', dir);
    const state = await readState(dir);
    state.assignments = state.assignments.filter((a) => !(a.conditionId === 'temperature' && a.smpPath === 'Hot'));
    await mcp.call('mesh__case_write_state', { meshPath: path.join(dir, 'mesh.mdpa'), state });
    await mcp.call('mesh__case_generate', { meshPath: path.join(dir, 'mesh.mdpa') });
    await solve(dir);
    await expectFailure('thermal', dir, ['linear_temperature_error_K']);
  });
} finally {
  await mcp.close();
}
if (failed) process.exitCode = 1;
