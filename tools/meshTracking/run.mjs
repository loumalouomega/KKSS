/**
 * Meshes a fixed set of CAD examples through the built CAD server and reports
 * what moved against the recorded baseline.
 *
 *   npm run mesh:track            report differences, exit 1 when there are any
 *   npm run mesh:track -- --update   record the current results as the baseline
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import { compareRecords } from './compare.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const baselineFile = path.join(root, 'tools/meshTracking/baseline.json');
export const MODELS = [
  { id: 'block-3d', file: 'cad/examples/STP/block.stp', options: { dimension: 3, sizeMax: 0.5 } },
  { id: 'block-2d', file: 'cad/examples/STP/block.stp', options: { dimension: 2, sizeMax: 0.5 } },
  { id: 'bracket-2d', file: 'cad/examples/STP/angle1.stp', options: { dimension: 2, sizeMax: 10 } },
];

const version = async name => JSON.parse(await fs.readFile(path.join(root, 'cad/node_modules', name, 'package.json'), 'utf8')).version;

async function measure() {
  const runtime = path.join(root, 'out/cad-runtime');
  const client = new Client({ name: 'kkss-mesh-tracking', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(runtime, 'dist/mcp-server.js')], env: { ...process.env, CAD_PREVIEW_ROOT: runtime }, stderr: 'ignore' }));
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kkss-mesh-track-'));
  const rows = [];
  try {
    for (const model of MODELS) {
      const target = path.join(dir, `${model.id}${path.extname(model.file)}`);
      await fs.copyFile(path.join(root, model.file), target);
      const started = Date.now();
      try {
        const result = await client.callTool({ name: 'generate_mesh', arguments: { path: target, options: model.options } }, undefined, { timeout: 300_000 });
        const text = result.content.find(c => c.type === 'text')?.text ?? '';
        if (result.isError) throw new Error(text);
        const facts = JSON.parse(text);
        const quality = facts.quality ?? facts.qualitySummary;
        rows.push({ id: model.id, nodes: facts.nodeCount, elements: facts.elementCount, ...(quality?.min !== undefined ? { minQuality: Number(quality.min.toFixed(4)) } : {}), ms: Date.now() - started });
      } catch (error) {
        rows.push({ id: model.id, error: String(error.message ?? error).slice(0, 200) });
      }
    }
  } finally {
    await client.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
  const machine = createHash('sha256').update(`${os.hostname()}|${os.cpus()[0]?.model}|${os.cpus().length}`).digest('hex').slice(0, 16);
  return { engines: { gmsh: await version('@loumalouomega/gmsh-wasm'), mmg: await version('@loumalouomega/mmg-wasm'), meshio: await version('@meshioplusplus/wasm') }, machine, rows };
}

const current = await measure();
if (process.argv.includes('--update')) {
  await fs.writeFile(baselineFile, `${JSON.stringify(current, null, 2)}\n`);
  console.log(`Recorded ${current.rows.length} models in ${path.relative(root, baselineFile)}.`);
  process.exit(current.rows.some(r => r.error) ? 1 : 0);
}
const differences = compareRecords(JSON.parse(await fs.readFile(baselineFile, 'utf8')), current);
console.log(differences.length ? differences.join('\n') : 'No differences.');
process.exit(differences.length ? 1 : 0);
