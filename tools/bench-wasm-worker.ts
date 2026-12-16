import { readFile } from 'node:fs/promises';
import { mdpaCountsStreaming, mdpaRegionsStreaming } from '../app/main/services/workflows/meshCounts';
import { listMdpaRegions } from '../app/main/services/workflows/regionReferences';
import { mdpaCounts, parseStructuralConvergence } from '../app/main/services/workflows/review';
import { guardPairs, wasmEnvelope } from '../app/main/services/workflows/kkssCore';
import { DivergenceMonitor } from '../app/main/services/workflows/divergenceMonitor';
import { divergenceFired } from '../app/main/services/workflows/runGuards';
import { convergencePlots, selectEnvelope } from '../app/shared/convergencePlots';
import { isMdpaWasmAvailable } from '../mesh/src/parser/mdpaWasm';

const [, , file, task, backend] = process.argv;
const adapter = 'kkss.structural-convergence';
const spec = { factor: 2, windowSteps: 5 };
let history: string | undefined;
const values = task === 'envelope' ? Float64Array.from({ length: 150_000 }, (_, i) => Math.sin(i)) : undefined;

async function run() {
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

async function measure() {
  if (task.startsWith('guard')) history = await readFile(file, 'utf8');
  const times = [];
  let result;
  for (let i = 0; i < 6; i++) {
    const start = performance.now();
    result = await run();
    times.push(+(performance.now() - start).toFixed(2));
  }
  if (history && backend === 'wasm' && !guardPairs(history, adapter)) throw new Error('guard benchmark fell back');
  const [coldMs, ...warm] = times;
  const medianMs = warm.sort((a, b) => a - b)[2];
  const peakMiB = Math.round(process.resourceUsage().maxRSS / 1024);
  console.log(JSON.stringify({ result, coldMs, medianMs, peakMiB }));
}
void measure();
