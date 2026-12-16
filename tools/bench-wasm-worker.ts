import { readFile } from 'node:fs/promises';
import { mdpaCountsStreaming, mdpaRegionsStreaming } from '../app/main/services/workflows/meshCounts';
import { listMdpaRegions } from '../app/main/services/workflows/regionReferences';
import { mdpaCounts, parseStructuralConvergence } from '../app/main/services/workflows/review';
import { convergencePlots } from '../app/shared/convergencePlots';
import { isMdpaWasmAvailable } from '../mesh/src/parser/mdpaWasm';

const [, , file, task, backend] = process.argv;
async function run() {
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
  const times = [];
  let result;
  for (let i = 0; i < 6; i++) {
    const start = performance.now();
    result = await run();
    times.push(+(performance.now() - start).toFixed(2));
  }
  const [coldMs, ...warm] = times;
  const medianMs = warm.sort((a, b) => a - b)[2];
  const peakMiB = Math.round(process.resourceUsage().maxRSS / 1024);
  console.log(JSON.stringify({ result, coldMs, medianMs, peakMiB }));
}
void measure();
