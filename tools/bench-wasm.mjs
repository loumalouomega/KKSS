// Run each workload in a fresh process so maxRSS and cold Wasm loads are independent.
import { buildSync } from 'esbuild';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function assertClose(actual, expected, path) {
  if (typeof actual === 'number' && typeof expected === 'number') {
    if (Object.is(actual, expected) || (Number.isNaN(actual) && Number.isNaN(expected))) return;
    const scale = Math.max(1, Math.abs(actual), Math.abs(expected));
    assert.ok(Math.abs(actual - expected) <= 1e-8 * scale, `${path}: ${actual} vs ${expected}`);
    return;
  }
  if (Array.isArray(actual) && Array.isArray(expected)) {
    assert.equal(actual.length, expected.length, `${path}.length`);
    actual.forEach((item, index) => assertClose(item, expected[index], `${path}[${index}]`));
    return;
  }
  if (actual && expected && typeof actual === 'object' && typeof expected === 'object') {
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), `${path}.keys`);
    for (const key of Object.keys(expected)) assertClose(actual[key], expected[key], `${path}.${key}`);
    return;
  }
  assert.deepEqual(actual, expected, path);
}

// `--workflows` runs only the workflow kernels and needs no mesh benchmark files.
const workflowsOnly = process.argv.includes('--workflows');
// `--pool` compares main-thread stalls with and without the analysis workers.
const dir = mkdtempSync(join(tmpdir(), 'kkss-bench-'));
try {
  cpSync('app/main/services/workflows/kkss_core.wasm', join(dir, 'kkss_core.wasm'));
  const bundle = join(dir, 'bench.cjs');
  cpSync('mesh-host/src/parser/wasm/mdpa-core', join(dir, 'mdpa-core'), { recursive: true });
  buildSync({
    entryPoints: ['tools/bench-wasm-worker.ts'], bundle: true, platform: 'node', outfile: bundle,
  });
  if (process.argv.includes('--pool')) {
    buildSync({
      entryPoints: ['app/main/services/workflows/workflowAnalysis.worker.ts'], bundle: true, platform: 'node',
      outfile: join(dir, 'workflowAnalysis.worker.js'),
    });
    console.table(JSON.parse(execFileSync(process.execPath, [bundle, '-', 'pool'], { encoding: 'utf8' })));
    process.exitCode = 0;
  } else {
  const rows = [];
  for (const nodes of workflowsOnly ? [] : [1_000, 100_000, 1_000_000]) {
    const mesh = join(dir, 'mesh.mdpa');
    writeFileSync(mesh, 'Begin Nodes\n');
    for (let start = 1; start <= nodes; start += 10_000) {
      const count = Math.min(10_000, nodes - start + 1);
      appendFileSync(mesh, Array.from({ length: count }, (_, i) => `${start+i} ${start+i} 0 0\n`).join(''));
    }
    appendFileSync(mesh, 'End Nodes\nBegin SubModelPart A\nBegin SubModelPart B\nEnd SubModelPart\nEnd SubModelPart\n');
    for (const task of ['regions', 'counts']) {
      let expected;
      for (const backend of ['text', 'wasm']) {
        const { result, ...metrics } = JSON.parse(execFileSync(process.execPath, [bundle, mesh, task, backend], { encoding: 'utf8' }));
        if (backend === 'text') expected = result;
        else assert.deepEqual(result, expected);
        rows.push({ nodes, task, backend, ...metrics });
      }
    }
  }
  const log = join(dir, 'convergence.jsonl');
  const step = { adapter: 'kkss.structural-convergence', version: 2, event: 'step', converged: true, residual: 0.001, criterion: 'residual_criterion', runtime: { rank: 0 }, solverStepResult: true };
  writeFileSync(log, Array.from({ length: 10_000 }, (_, i) => JSON.stringify({ ...step, iteration: i, time: i, residual: i === 9999 ? 1 : step.residual })).join('\n') + '\n');
  for (const task of workflowsOnly ? [] : ['parse', 'parse+plots']) {
    const { result, ...metrics } = JSON.parse(execFileSync(process.execPath, [bundle, log, task, 'text'], { encoding: 'utf8' }));
    assert.equal(result, 10_000);
    rows.push({ steps: result, task, backend: 'text', ...metrics });
  }
  for (const task of workflowsOnly ? [] : ['guard', 'guard-append', 'envelope']) {
    let expected;
    for (const backend of ['text', 'wasm']) {
      const { result, ...metrics } = JSON.parse(execFileSync(process.execPath, [bundle, log, task, backend], { encoding: 'utf8' }));
      if (backend === 'text') expected = result;
      else assert.deepEqual(result, expected);
      rows.push({ steps: task === 'envelope' ? 150_000 : 10_000, task, backend, ...metrics });
    }
  }
  const workloads = ['wake', 'fatigue', 'scalar', 'interface', 'field', 'load', 'modes', 'alignment',
    'fatigue-cap', 'interface-cap', 'field-cap', 'modes-cap', 'uncertainty', 'manufactured'];
  for (const workload of workloads) {
    const task = `bench:${workload}`;
    let expected;
    for (const backend of ['text', 'wasm']) {
      const { result, ...metrics } = JSON.parse(execFileSync(process.execPath, [bundle, log, task, backend], { encoding: 'utf8' }));
      if (backend === 'text') expected = result;
      else assertClose(result, expected, task);
      rows.push({ suite: 'workflow-wasm-parity', task: workload, backend, ...metrics });
    }
  }
  console.table(rows);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
