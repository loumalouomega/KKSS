import { readFile } from 'node:fs/promises';
import { mdpaCountsStreaming, mdpaRegionsStreaming } from '../app/main/services/workflows/meshCounts';
import { listMdpaRegions } from '../app/main/services/workflows/regionReferences';
import { mdpaCounts, parseStructuralConvergence } from '../app/main/services/workflows/review';
import { guardPairs, scalarProfileKernel, wasmEnvelope } from '../app/main/services/workflows/kkssCore';
import { assessWakeStatistics, assessWakeStatisticsTs } from '../app/main/services/workflows/wakeStatistics';
import { assessFatigue, assessFatigueTs } from '../app/main/services/workflows/fatigue';
import { analyzeScalarTransport, analyzeScalarTransportTs } from '../app/main/services/workflows/scalarTransport';
import { interfaceOverlap, interfaceOverlapTs } from '../app/main/services/workflows/nonmatchingInterface';
import { compareFieldDifferences, compareFieldDifferencesTs } from '../app/main/services/workflows/fieldDifferences';
import { computeLoadResultants, computeLoadResultantsTs } from '../app/main/services/workflows/loadResultants';
import { analyzeModeTracking, analyzeModeTrackingTs } from '../app/main/services/workflows/modeTracking';
import { assessExperimentalAlignment, assessExperimentalAlignmentTs } from '../app/main/services/workflows/experimentalAlignment';
import { evaluateUncertaintySensitivity, evaluateUncertaintySensitivityTs } from '../app/main/services/workflows/uncertaintySensitivity';
import { runManufacturedSolution, runManufacturedSolutionTs } from '../app/main/services/workflows/manufacturedSolution';
import { DivergenceMonitor } from '../app/main/services/workflows/divergenceMonitor';
import { divergenceFired } from '../app/main/services/workflows/runGuards';
import { convergencePlots, selectEnvelope } from '../app/shared/convergencePlots';
import { isMdpaWasmAvailable } from '../mesh-host/src/parser/mdpaWasm';

const [, , file, task, backend] = process.argv;
const adapter = 'kkss.structural-convergence';
const spec = { factor: 2, windowSteps: 5 };
let history: string | undefined;
let prepared: (() => unknown) | undefined;
const values = task === 'envelope' ? Float64Array.from({ length: 150_000 }, (_, i) => Math.sin(i)) : undefined;

type Vec3 = [number, number, number];
type Tri = [Vec3, Vec3, Vec3];

function prepareBench(workload: string): (() => unknown) | undefined {
  // `-cap` rows use the largest input the analysis accepts.
  const cap = workload.endsWith('-cap');
  const name = cap ? workload.slice(0, -4) : workload;
  const wasm = backend === 'wasm';
  if (name === 'wake') {
    const samples = Array.from({ length: 50_000 }, (_, i) => ({
      time: i * 0.001,
      value: 0.5 + Math.sin(2 * Math.PI * 7 * i * 0.001) + 0.01 * Math.sin(i),
    }));
    const run = wasm ? assessWakeStatistics : assessWakeStatisticsTs;
    return () => run(samples, { blockCount: 8, lagLimit: 500, characteristicLength: 1, velocity: 10 });
  }
  if (name === 'fatigue') {
    let value = 0;
    const values = Array.from({ length: cap ? 200_000 : 50_000 }, (_, i) => {
      value = Math.max(-80, Math.min(80, value + Math.sin(i * 0.37) * 2 + Math.cos(i * 0.011) * 0.5));
      return value;
    });
    const sn = [{ stressRange: 1, cycles: 1e7 }, { stressRange: 10, cycles: 1e5 }, { stressRange: 100, cycles: 1e3 }, { stressRange: 200, cycles: 100 }];
    const run = wasm ? assessFatigue : assessFatigueTs;
    return () => run(values, sn, { cycleLimit: 5000 });
  }
  if (name === 'scalar') {
    const points = 50_000;
    const profile = Array.from({ length: points }, (_, j) => {
      const x = j / points;
      let d = ((x - 0.5) % 1 + 1) % 1;
      if (d > 0.5) d -= 1;
      return Math.exp(-0.5 * (d / 0.03) ** 2);
    });
    const options = {
      domainLength: 1, velocity: 1, initialProfile: profile,
      runs: [{ id: 'r', discretization: 'd', timeStep: 0.01, profiles: Array.from({ length: 12 }, (_, i) => ({ time: 0.01 * (i + 1), values: profile })) }],
    };
    const run = wasm ? analyzeScalarTransport : analyzeScalarTransportTs;
    return () => run(options as never);
  }
  if (name === 'interface') {
    const make = (offset: number): Tri[][] => {
      const out: Tri[][] = [];
      const n = cap ? 44 : 16;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const x0 = x * 0.3 + offset, y0 = y * 0.3;
        const a: Vec3 = [x0, y0, 0], b: Vec3 = [x0 + 0.25, y0, 0], c: Vec3 = [x0 + 0.25, y0 + 0.25, 0], d: Vec3 = [x0, y0 + 0.25, 0];
        out.push([[a, b, c], [a, c, d]]);
      }
      return out;
    };
    const source = make(0), target = make(0.07);
    const basis = { e1: [1, 0, 0] as Vec3, e2: [0, 1, 0] as Vec3, origin: [0, 0, 0] as Vec3 };
    const run = wasm ? interfaceOverlap : interfaceOverlapTs;
    return () => run(source, target, basis);
  }
  if (name === 'field') {
    const grid = (nx: number, ny: number) => {
      const nodes: [number, number][] = [];
      for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) nodes.push([x / nx, y / ny]);
      const elements: Array<{ nodes: [number, number, number] }> = [];
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
        const n0 = y * (nx + 1) + x, n1 = n0 + 1, n2 = (y + 1) * (nx + 1) + x, n3 = n2 + 1;
        elements.push({ nodes: [n0, n1, n3] }, { nodes: [n0, n3, n2] });
      }
      return { nodes, elements, values: nodes.map(([x, y]) => Math.sin(x * 3) + y * y) };
    };
    const a = cap ? grid(31, 32) : grid(20, 20), b = cap ? grid(32, 31) : grid(21, 21);
    const options = {
      runA: { id: 'A', nodes: a.nodes, elements: a.elements, field: { name: 'f', unit: '1', values: a.values } },
      runB: { id: 'B', nodes: b.nodes, elements: b.elements, field: { name: 'f', unit: '1', values: b.values } },
    };
    const run = wasm ? compareFieldDifferences : compareFieldDifferencesTs;
    return () => run(options as never);
  }
  if (name === 'load') {
    const nodes = Array.from({ length: 20_000 }, (_, i) => ({ id: i + 1, x: (i % 223) * 0.1, y: Math.floor(i / 223) * 0.1, z: Math.sin(i) * 0.01 }));
    const facets = Array.from({ length: 50_000 }, (_, i) => ({
      nodes: [i % 20_000 + 1, (i + 1) % 20_000 + 1, (i + 2) % 20_000 + 1], region: `r${i % 10}`, side: 'positive' as const,
    }));
    const options = { nodes, facets, loads: [{ region: 'r0', kind: 'pressure' as const, pressure: 10, normalReference: [0, 0, 1] as Vec3 }] };
    const run = wasm ? computeLoadResultants : computeLoadResultantsTs;
    return () => run(options);
  }
  if (name === 'modes') {
    const dofs = 2000, count = cap ? 500 : 100;
    const mk = (phase: number) => Array.from({ length: count }, (_, m) => ({
      frequencyHz: 10 + m * 1.3,
      shape: Array.from({ length: dofs }, (_, d) => Math.sin((d + phase) * (m + 1) * 0.001) + 0.01 * Math.cos(d * 0.3 * m)),
    }));
    const options = {
      reference: { modes: mk(0), masses: Array.from({ length: dofs }, (_, i) => 1 + (i % 3) * 0.1) },
      candidate: { modes: mk(0.5) },
      influenceVector: Array.from({ length: dofs }, (_, i) => Math.sin(i * 0.01)),
    };
    const run = wasm ? analyzeModeTracking : analyzeModeTrackingTs;
    return () => run(options as never);
  }
  if (name === 'alignment') {
    const rows = 50_000;
    let csv = 'time,value,uncertainty\n';
    for (let i = 0; i < rows; i++) csv += `${(i * 0.001).toFixed(4)},${Math.sin(i * 0.01)},0.01\n`;
    const samples = Array.from({ length: rows }, (_, i) => ({ time: i * 0.001, value: Math.sin(i * 0.01) }));
    const options = { sensor: { csv, unit: 'N', uncertainty: 0.02 }, simulation: { samples, unit: 'N' } };
    const run = wasm ? assessExperimentalAlignment : assessExperimentalAlignmentTs;
    return () => run(options as never);
  }
  if (name === 'uncertainty') {
    const samples = 20_000, inputs = 10, outputs = 10;
    const options = {
      inputs: Array.from({ length: inputs }, (_, i) => ({ name: `x${i}`, distribution: 'uniform', min: 0, max: 1 + i })),
      design: { method: 'latinHypercube', samples, seed: 7 },
      observations: Array.from({ length: samples }, (_, s) => ({
        sampleIndex: s,
        outputs: Object.fromEntries(Array.from({ length: outputs }, (_, o) => [`y${o}`, Math.sin(s * (o + 1) * 0.013) + s * 1e-5 * o])),
      })),
    };
    const run = wasm ? evaluateUncertaintySensitivity : evaluateUncertaintySensitivityTs;
    return () => run(options as never);
  }
  if (name === 'manufactured') {
    const options = {
      caseKind: 'diffusion', length: 1, diffusivity: 2,
      exactField: { terms: [{ kind: 'sin', coefficient: 1, waveNumber: Math.PI }, { kind: 'cos', coefficient: 0.3, waveNumber: 7 }, { kind: 'poly', coefficient: 0.5, power: 3 }] },
      levels: [1250, 2500, 5000, 10_000, 20_000].map(count => ({ elements: count, quadratureOrder: 3 })),
    };
    const run = wasm ? runManufacturedSolution : runManufacturedSolutionTs;
    return () => run(options as never);
  }
  return undefined;
}

function summarizeResult(value: unknown): { numbers: number; sum: number } {
  let numbers = 0, sum = 0;
  const stack: unknown[] = [value];
  const seen = new Set<object>();
  while (stack.length) {
    const item = stack.pop();
    if (typeof item === 'number') { numbers++; sum += Number.isFinite(item) ? item : Number.NaN; }
    else if (item && typeof item === 'object') {
      if (seen.has(item)) continue;
      seen.add(item);
      if (Array.isArray(item)) for (const entry of item) stack.push(entry);
      else for (const entry of Object.values(item as Record<string, unknown>)) stack.push(entry);
    }
  }
  return { numbers, sum };
}

async function run() {
  if (prepared) return prepared();
  if (values) {
    const points = backend === 'wasm' ? wasmEnvelope(values, 180) : selectEnvelope(values, 180);
    if (!points) throw new Error('kkss-core unavailable');
    return Array.from(points);
  }
  if (history) {
    const text = history;
    const monitor = new DivergenceMonitor();
    const check = (input: string) => backend === 'wasm' ? monitor.check('run', input, adapter, spec)
      : divergenceFired(parseStructuralConvergence(input, adapter).samples, spec);
    if (task === 'guard-append') {
      const cuts = [];
      let end = text.length - 1;
      for (let i = 0; i < 10; i++) {
        end = text.lastIndexOf('\n', end - 1);
        cuts.push(end + 1);
      }
      for (const cut of cuts.reverse()) check(text.slice(0, cut));
    }
    return check(text) ?? null;
  }
  if (backend === 'wasm') {
    if (!isMdpaWasmAvailable()) throw new Error('mdpa-core unavailable');
    return task === 'regions' ? mdpaRegionsStreaming(file) : mdpaCountsStreaming(file);
  }
  const text = await readFile(file, 'utf8');
  if (task === 'regions') return listMdpaRegions(text);
  if (task === 'counts') return mdpaCounts(text);
  const { samples } = parseStructuralConvergence(text);
  if (task === 'parse+plots') convergencePlots(samples);
  return samples.length;
}

/** Longest event-loop stall and total time for `copies` identical analyses. */
async function comparePool() {
  const { AnalysisPool, pooled } = await import('../app/main/services/workflows/analysisPool');
  const { analysisArguments } = await import('./bench-pool-arguments');
  const pool = new AnalysisPool();
  const rows = [];
  for (const { name, tool, args } of analysisArguments()) {
    const direct = tool.invoke;
    const offloaded = pooled(tool, 'always', () => pool).invoke;
    for (const [mode, invoke] of [['inline', direct], ['pooled', offloaded]] as const) {
      await invoke(args); // warm
      for (const copies of [1, 4]) {
        // Gap between timer ticks: monitorEventLoopDelay can miss a stall.
        let last = performance.now(), stall = 0;
        const tick = () => { const now = performance.now(); stall = Math.max(stall, now - last); last = now; };
        const timer = setInterval(tick, 1);
        const start = performance.now();
        // Inline calls end up as JSON too, in callAppTool.
        await Promise.all(Array.from({ length: copies }, async () => {
          await new Promise(setImmediate);
          const value = await invoke(args);
          if (mode === 'inline') JSON.stringify(value);
        }));
        const totalMs = performance.now() - start;
        await new Promise(done => setTimeout(done, 30));
        clearInterval(timer);
        tick();
        rows.push({ task: name, mode, copies, totalMs: +totalMs.toFixed(1), longestStallMs: +stall.toFixed(1) });
      }
    }
  }
  pool.dispose();
  console.log(JSON.stringify(rows));
}

async function measure() {
  if (task.startsWith('guard')) history = await readFile(file, 'utf8');
  if (task.startsWith('bench:')) {
    prepared = prepareBench(task.slice('bench:'.length));
    if (!prepared) throw new Error(`Unknown benchmark task ${task}`);
  }
  const times = [];
  let result;
  const began = performance.now();
  // Slow near-cap rows stop early, after at least one warm call.
  for (let i = 0; i < 6 && (i < 2 || performance.now() - began < 4000); i++) {
    const start = performance.now();
    result = await run();
    times.push(+(performance.now() - start).toFixed(2));
  }
  if (history && backend === 'wasm' && !guardPairs(history, adapter)) throw new Error('guard benchmark fell back');
  if (task.startsWith('bench:') && backend === 'wasm') {
    const probe = scalarProfileKernel([0, 1, 0, 0, 0, 0, 0, 0], 1, 8, 0.1, 0.9);
    if (!probe) throw new Error('kkss-core unavailable');
  }
  if (task.startsWith('bench:')) result = summarizeResult(result);
  const [coldMs, ...warm] = times;
  const medianMs = warm.sort((a, b) => a - b)[Math.floor(warm.length / 2)];
  const peakMiB = Math.round(process.resourceUsage().maxRSS / 1024);
  console.log(JSON.stringify({ result, coldMs, medianMs, peakMiB }));
}
if (task !== 'pool') void measure();
else void comparePool();
