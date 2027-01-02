// Steady flow through a pipe tee on hexahedra and on tetrahedra (doc/guide/tutorial-pipe-tee.md):
// drawn and meshed by the CAD server, set up by the Mesh server, solved by Kratos, judged by verifyPipeTee.py.
// Usage: node tools/tutorials/pipeTee.mjs [--report file.json] [--out folder] [--prepare]
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { servers, root, python } from './mcp.mjs';

const { values: options } = parseArgs({ options: { report: { type: 'string' }, out: { type: 'string' }, prepare: { type: 'boolean' } } });
const exec = promisify(execFile);
const work = path.resolve(options.out ?? await fs.mkdtemp(path.join(os.tmpdir(), 'kkss-tee-')));
const NODES = 'node,Run,,-50,0,0\nnode,Tee,,0,0,0\nnode,Out,,120,0,0\nnode,Branch,,0,50,0\nrun,,,Run,Tee,Out\n';
const TEE = `${NODES}run,,,Tee,Branch\n`, NARROW = `${NODES}run,16,2,Tee,Branch\n`;
const size = { diameter: 24, thickness: 2, create: 'fluid' };
// Mean speeds of 0.04 m/s in the run and 0.02 m/s in the branch: a Reynolds number of 60 behind the tee.
const PROFILE = { Run: { modulus: '0.08*(1-10000*(y^2+z^2))', direction: 'x' }, Branch: { modulus: '-0.04*(1-10000*(x^2+z^2))', direction: 'y' } };

const mcp = await servers();
const blank = async file => { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.copyFile(path.join(root, 'cad/examples/BREP/blank.brep'), file); return file; };

/** Draws the tee, fills it with cells of `cell` mm and writes the Kratos case. */
async function prepare(name, hexahedra, cell, subscales = true) {
  const dir = path.join(work, name), model = await blank(path.join(dir, 'tee.brep')), meshPath = path.join(dir, 'mesh.mdpa');
  const drawn = await mcp.call('cad__add_pipe_network', { path: model, table: TEE, ...size, ...(hexahedra ? { divided: 'square' } : {}) });
  assert.ok(drawn.applied, JSON.stringify(drawn));
  if (hexahedra) assert.equal(drawn.blocks, 24);
  else await mcp.call('cad__set_part', { path: model, name: 'Fluid', volumes: ['solid-0'] });
  await mcp.call('cad__export_mesh', { path: model, outputPath: meshPath, format: 'mdpaElements', unit: 'm', options: { dimension: 3, sizeMax: cell } });
  const state = (await mcp.call('mesh__problemtype_describe', { problemtype: 'fluid' })).defaultState;
  Object.assign(state.values.problem, { oss: subscales, timeStep: 2, endTime: 18, maxIterations: 20, relVelTol: 1e-5, relPresTol: 1e-5, echoLevel: 0 });
  const part = end => `Fluid_end_${end}`;
  state.assignments = [
    { conditionId: 'parts', smpPath: 'Fluid', values: {} },
    { conditionId: 'noSlip', smpPath: 'Fluid_wall', values: {} },
    ...Object.entries(PROFILE).map(([end, values]) => ({ conditionId: 'inlet', smpPath: part(end), values })),
    { conditionId: 'outlet', smpPath: part('Out'), values: { value: 0 } },
  ];
  state.materials = [{ smpPath: 'Fluid', lawId: 'newtonian_3d', values: { DENSITY: 1000, DYNAMIC_VISCOSITY: 0.02 } }];
  await mcp.call('mesh__case_write_state', { meshPath, state });
  const checked = await mcp.call('mesh__case_validate', { meshPath });
  assert.ok(checked.ok ?? checked.valid, JSON.stringify(checked));
  await mcp.call('mesh__case_generate', { meshPath });
  return dir;
}

async function solve(dir) {
  const started = Date.now();
  const { stdout } = await exec(python, ['MainKratos.py'], { cwd: dir, timeout: 30 * 60_000, maxBuffer: 64 * 1024 * 1024 });
  await fs.writeFile(path.join(dir, 'solver.log'), stdout);
  console.log(`${path.basename(dir)}: solved in ${Math.round((Date.now() - started) / 1000)} s`);
  return dir;
}

try {
  // A narrower branch cannot be divided: its node is named and nothing is drawn. Without blocks it becomes tetrahedra.
  const narrow = await blank(path.join(work, 'narrow-branch/tee.brep'));
  const refused = await mcp.call('cad__add_pipe_network', { path: narrow, table: NARROW, ...size, divided: 'square' });
  assert.ok(!refused.applied && /the pipes at Tee differ in size/.test(JSON.stringify(refused)), JSON.stringify(refused));
  assert.ok((await mcp.call('cad__add_pipe_network', { path: narrow, table: NARROW, ...size })).applied);

  const hexahedra = [await prepare('hexahedra-2', true, 2), await prepare('hexahedra-1.4', true, 1.4)];
  const tetrahedra = [await prepare('tetrahedra-2', false, 2), await prepare('tetrahedra-1.4', false, 1.4)];
  const control = await prepare('hexahedra-2-default', true, 2, false);
  if (!options.prepare) {
    for (const dir of [...hexahedra, ...tetrahedra, control]) await solve(dir);
    const report = options.report ? ['--report', path.resolve(options.report)] : [];
    const { stdout } = await exec(python, [path.join(root, 'tools/tutorials/verifyPipeTee.py'), '--hexahedra', ...hexahedra, '--tetrahedra', ...tetrahedra, '--control', control, ...report])
      .catch(error => { console.error(error.stdout); throw error; });
    console.log(stdout);
  }
  console.log(`Runs kept in ${work}`);
} finally {
  await mcp.close();
}
