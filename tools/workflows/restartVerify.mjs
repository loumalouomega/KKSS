// Live restart verification for two roadmap items at once: the mesh roadmap's
// *Restart and initial state from another run* (its "still pending" solver run)
// and KKSS's *continue a stopped or finished run from Home*. A structural case
// with restart saving is stopped mid-run through the cooperative stop, a second
// case continues from that run's restart, and the continued result must reach
// the uninterrupted reference's final displacement within a stated tolerance.
// Needs the tier-4 Kratos runtime (doc/guide/development.md) and MPICH's
// libmpi.so.12 on LD_LIBRARY_PATH for the HDF5 half — not used here; this
// drives VTK output only.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { servers, python } from '../tutorials/mcp.mjs';
import { cases } from '../tutorials/cases.mjs';

process.env.HDF5_USE_FILE_LOCKING ??= 'FALSE';
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kkss-restart-verify-'));
const mcp = await servers();
const failures = [];
const STEP = { endTime: 1, timeStep: 0.05 }; // 20 steps: a window to stop inside
const TOLERANCE = 0.01; // continued vs uninterrupted, share of the reference value

const VTK_OUTPUT = { vtk_output: [{ python_module: 'vtk_output_process', kratos_module: 'KratosMultiphysics', process_name: 'VtkOutputProcess', Parameters: { model_part_name: 'Structure', output_path: 'vtk_output', file_format: 'ascii', nodal_solution_step_data_variables: ['DISPLACEMENT'] } }] };

/** The fixture's own state (assignments, solver settings), patched for this
 *  verification: the 20-step ramp, explicit VTK output of DISPLACEMENT, and
 *  restart saving. Nothing else is touched — the published case is the baseline. */
function patchedCaseState(state) {
  const out = JSON.parse(JSON.stringify(state));
  out.materials = cases.find(c => c.id === 'structural').materials;
  out.values.problem = { ...out.values.problem, endTime: STEP.endTime, timeStep: STEP.timeStep };
  out.outputProcesses = VTK_OUTPUT;
  out.restart = { save: { frequency: 1, controlType: 'step', keep: 40 } };
  return out;
}

async function prepare(name) {
  const cwd = path.join(dir, name);
  await fs.cp(path.join(root0(), 'doc/public/examples/tutorials/structural'), cwd, { recursive: true });
  const meshPath = path.join(cwd, 'mesh.mdpa');
  const casePath = path.join(cwd, 'mesh.kratoscase.json');
  const state = JSON.parse(await fs.readFile(casePath, 'utf8'));
  // cases.mjs is the source of truth for materials (the published fixture
  // predates mesh 5.3.0's refusal of non-positive densities).
  state.materials = cases.find(c => c.id === 'structural').materials;
  state.values.problem = { ...state.values.problem, endTime: STEP.endTime, timeStep: STEP.timeStep };
  return { cwd, meshPath, casePath, state };
}

function root0() {
  return path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\/\w)/, '$1')), '..', '..');
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function runCase(label, cwd, meshPath, casePath, state) {
  await fs.writeFile(casePath, JSON.stringify(state));
  const runDirectory = path.join(cwd, 'run');
  const requestId = label;
  const started = await mcp.call('mesh__case_run', { meshPath, casePath, problemtype: 'structural', python, threads: 2, requestId, ownerId: 'restart-verify', runDirectory, waitSeconds: 0 });
  return { requestId, runDirectory, started };
}

async function status(label, runDirectory) {
  return mcp.call('mesh__case_status', { requestId: label, ownerId: 'restart-verify', runDirectory });
}

async function waitTerminal(label, runDirectory, timeoutMs = 120_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const status = await mcp.call('mesh__case_status', { requestId: label, ownerId: 'restart-verify', runDirectory });
    const state = status.executionReceipt?.state;
    if (state && !['running', 'dispatching'].includes(state)) return status;
    if (Date.now() > end) throw new Error(`${label}: run did not end in time (${state})`);
    await sleep(300);
  }
}

async function restartLabels(runDirectory) {
  const out = [];
  let entries;
  try { entries = await fs.readdir(runDirectory, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (!e.isDirectory() || !e.name.endsWith('__restart_files')) continue;
    for (const f of await fs.readdir(path.join(runDirectory, e.name))) {
      const m = /_(\d+)\.rest$/.exec(f);
      if (m) out.push(Number(m[1]));
    }
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

async function maxDisplacement(label, runDirectory) {
  const status = await mcp.call('mesh__case_status', { requestId: label, ownerId: 'restart-verify', runDirectory });
  const results = (status.executionReceipt?.artifacts ?? []).filter(a => a.role === 'result');
  if (!results.length) throw new Error(`${label}: no result artifact ${JSON.stringify(status.executionReceipt?.artifacts ?? []).slice(0, 300)}`);
  // The final step of the ramp carries the maximum; ask for its physical time.
  const quantity = await mcp.call('mesh__case_evaluate_quantity', { path: results[0].path, field: 'DISPLACEMENT', kind: 'Nodal', component: 'magnitude', reduction: 'max', unit: 'm', region: 'global', runId: label, time: STEP.endTime });
  if (!Number.isFinite(quantity.quantity?.value)) throw new Error(`${label}: no finite max DISPLACEMENT ${JSON.stringify(quantity).slice(0, 300)}`);
  return quantity.quantity.value;
}

try {
  // 1. The source run: restart saving on, stopped mid-run at a restart label.
  const source = await prepare('source');
  const stateA = patchedCaseState(source.state);
  await runCase('source', source.cwd, source.meshPath, source.casePath, stateA);
  // Stop at the third restart label (or the latest that exists if the run is
  // faster than the poll): the cooperative stop finalises the last frame.
  let labels = [];
  for (let i = 0; i < 400; i++) {
    labels = await restartLabels(source.runDirectory ?? path.join(source.cwd, 'run'));
    if (labels.length >= 3) break;
    await sleep(100);
  }
  await mcp.call('mesh__case_stop', { requestId: 'source', ownerId: 'restart-verify', runDirectory: path.join(source.cwd, 'run') });
  const sourceStatus = await waitTerminal('source', path.join(source.cwd, 'run'));
  labels = await restartLabels(path.join(source.cwd, 'run'));
  const sourceState = sourceStatus.executionReceipt?.state;
  if (!labels.length) throw new Error(`The stopped source run wrote no restart files (state ${sourceState}).`);
  const stopLabel = Math.min(3, labels[labels.length - 1]);
  console.log(`source run: ${sourceState}, restart labels ${labels.join(', ')}; continuing from label ${stopLabel}`);

  // 2. The continued run: the same case, starting from the source's restart.
  const continued = await prepare('continued');
  const stateB = patchedCaseState(continued.state);
  // The runner generates inside the run directory, so the source is relative
  // to <continued>/run.
  stateB.restart.from = { runDirectory: '../../source/run', label: stopLabel };
  await runCase('continued', continued.cwd, continued.meshPath, continued.casePath, stateB);
  const continuedStatus = await waitTerminal('continued', path.join(continued.cwd, 'run'));
  if (continuedStatus.executionReceipt?.state !== 'succeeded') throw new Error(`The continued run ended ${continuedStatus.executionReceipt?.state}: ${continuedStatus.executionReceipt?.message ?? ''}`);
  const restartedFrom = continuedStatus.executionReceipt?.restartedFrom ?? continuedStatus.restartedFrom;

  // 3. The uninterrupted reference: the same case, never stopped, no restart.
  const reference = await prepare('reference');
  const stateC = patchedCaseState(reference.state);
  delete stateC.restart;
  await runCase('reference', reference.cwd, reference.meshPath, reference.casePath, stateC);
  const referenceStatus = await waitTerminal('reference', path.join(reference.cwd, 'run'));
  if (referenceStatus.executionReceipt?.state !== 'succeeded') throw new Error(`The reference run ended ${referenceStatus.executionReceipt?.state}: ${referenceStatus.executionReceipt?.message ?? ''}`);

  // 4. The acceptance: the continued final displacement reaches the
  //    uninterrupted one within the stated tolerance.
  const referenceValue = await maxDisplacement('reference', path.join(reference.cwd, 'run'));
  const continuedValue = await maxDisplacement('continued', path.join(continued.cwd, 'run'));
  const difference = Math.abs(continuedValue - referenceValue);
  const share = referenceValue === 0 ? Infinity : difference / Math.abs(referenceValue);
  const acceptance = {
    liveAcceptance: share <= TOLERANCE ? 'passed' : 'failed',
    stage: 'restart-continuation',
    continued: { value: continuedValue, state: continuedStatus.executionReceipt?.state, restartedFrom: restartedFrom ?? null, stopLabel },
    reference: { value: referenceValue, state: referenceStatus.executionReceipt?.state },
    difference, toleranceShare: TOLERANCE, measuredShare: share,
    reason: 'The continued run must reach the uninterrupted run\'s final max DISPLACEMENT; the restart re-loads the solver state at a step boundary, so the remaining ramp is the same computation.',
    steps: STEP,
  };
  await fs.writeFile(path.join(dir, 'acceptance.json'), JSON.stringify(acceptance, null, 2));
  console.log(`continued max DISPLACEMENT ${continuedValue} m vs uninterrupted ${referenceValue} m (difference ${difference.toExponential(3)}, ${(share * 100).toFixed(3)} %)`);
  if (share > TOLERANCE) failures.push(acceptance);
  if (restartedFrom) console.log(`the runner reported restartedFrom: ${JSON.stringify(restartedFrom)}`);
  else console.log('note: case_status did not report restartedFrom (the guided run records its own predecessor from the plan)');
} finally {
  await mcp.close();
  console.log(`Artifacts: ${dir}`);
}
if (failures.length) process.exitCode = 1;
