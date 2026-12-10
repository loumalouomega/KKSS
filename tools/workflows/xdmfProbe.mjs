// Live diagnostic for the roadmap's XDMF/HDF5 read-back item: does the staged
// meshio++ (@meshioplusplus/wasm, the tree both submodules lock) read ANY
// multi-step temporal XDMF index? Kratos 10.4.x's single_mesh_xdmf_output_process
// writes a temporal collection whose children are spatial collections (one per
// step, one .h5 companion per step) — meshio++ answers
// "XDMF: temporal collection carries no mesh grid" to that. This probe
// separates Kratos's nesting from the temporal collection itself by feeding
// three shapes of a minimal two-step, two-triangle toy index:
//   1. Kratos-like nesting (temporal -> spatial -> leaf grids, one .h5 per step)
//   2. flat multi-file   (temporal -> leaf grids directly, one .h5 per step)
//   3. flat single-file  (temporal -> leaf grids directly, all datasets in one .h5)
// If all three fail, the reader lacks temporal-collection support entirely and
// the upstream half is unblocked by nothing KKSS can do; if only the first
// fails, the nesting is the cause and the harness could flatten as a fallback.
// Run: node tools/workflows/xdmfProbe.mjs  (needs the tier-4 runtime, see
// doc/guide/development.md; no solver run).
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const python = process.env.KKSS_TUTORIAL_PYTHON ?? path.join(root, 'node_modules/.cache/kkss-tier4/runtime/bin/python');
const bridge = path.join(root, 'tools/tutorials/mcp-stdio-bridge.py');
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kkss-xdmf-probe-'));

// One flat 2-triangle mesh; coordinates/connectivities live in the first step's
// file (Kratos duplicates the mesh under /ModelData in every companion, but the
// standard XDMF shape may point every step at one geometry).
await fs.mkdir(dir, { recursive: true });
execFileSync(python, ['-c', `
import h5py, numpy as np
coords = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]], dtype='f8')
conn = np.array([[0, 1, 2], [1, 3, 2]], dtype='i4')
disp = np.array([[0, 0, 0], [0, -0.25, 0], [0, 0, 0], [0, 0, 0]], dtype='f8')
with h5py.File('${dir}/toy-0.0.h5', 'w') as f:
    g = f.create_group('ModelData')
    g.create_dataset('Nodes/Local/Coordinates', data=coords)
    g.create_dataset('Xdmf/Elements/Tetrahedron/Connectivities', data=conn)
    f.create_group('ResultsData').create_dataset('NodalSolutionStepData/DISPLACEMENT', data=np.zeros((4, 3)))
with h5py.File('${dir}/toy-0.5.h5', 'w') as f:
    g = f.create_group('ModelData')
    g.create_dataset('Nodes/Local/Coordinates', data=coords)
    g.create_dataset('Xdmf/Elements/Tetrahedron/Connectivities', data=conn)
    f.create_group('ResultsData').create_dataset('NodalSolutionStepData/DISPLACEMENT', data=disp)
with h5py.File('${dir}/toy-single.h5', 'w') as f:
    g = f.create_group('ModelData')
    g.create_dataset('Nodes/Local/Coordinates', data=coords)
    g.create_dataset('Xdmf/Elements/Tetrahedron/Connectivities', data=conn)
    r = f.create_group('ResultsData').create_group('NodalSolutionStepData')
    r.create_dataset('DISPLACEMENT_0', data=np.zeros((4, 3)))
    r.create_dataset('DISPLACEMENT_1', data=disp)
`], { stdio: 'inherit' });

const leaf = (file, dataset, time) =>
  `<Grid Name="toy">` +
  `<Topology TopologyType="Triangle" NumberOfElements="2"><DataItem Format="HDF" Dimensions="2 3">${file}:/ModelData/Xdmf/Elements/Tetrahedron/Connectivities</DataItem></Topology>` +
  `<Geometry GeometryType="XYZ"><DataItem Format="HDF" Dimensions="4 3">${file}:/ModelData/Nodes/Local/Coordinates</DataItem></Geometry>` +
  `<Attribute Name="DISPLACEMENT" Center="Node" AttributeType="Vector"><DataItem Format="HDF" Dimensions="4 3">${file}:${dataset}</DataItem></Attribute>` +
  `<Time TimeType="Single" Value="${time}" /></Grid>`;

// 1. Kratos-like: temporal -> spatial collections -> leaf grids, one .h5 per step.
const nested = (step, time) =>
  `<Grid Name="Mesh" GridType="Collection" CollectionType="Spatial">${leaf(`toy-${step}.h5`, '/ResultsData/NodalSolutionStepData/DISPLACEMENT', time)}</Grid>`;
const shapes = [
  ['kratos-like nested spatial', path.join(dir, 'nested.xdmf'),
    `<?xml version="1.0" ?><Xdmf Version="3.0"><Domain><Grid GridType="Collection" CollectionType="Temporal">${nested('0.0', '0.0')}${nested('0.5', '0.5')}</Grid></Domain></Xdmf>`],
  ['flat multi-file', path.join(dir, 'flat.xdmf'),
    `<?xml version="1.0" ?><Xdmf Version="3.0"><Domain><Grid GridType="Collection" CollectionType="Temporal">${leaf('toy-0.0.h5', '/ResultsData/NodalSolutionStepData/DISPLACEMENT', '0.0')}${leaf('toy-0.5.h5', '/ResultsData/NodalSolutionStepData/DISPLACEMENT', '0.5')}</Grid></Domain></Xdmf>`],
  ['flat single-file', path.join(dir, 'single.xdmf'),
    `<?xml version="1.0" ?><Xdmf Version="3.0"><Domain><Grid GridType="Collection" CollectionType="Temporal">${leaf('toy-single.h5', '/ResultsData/NodalSolutionStepData/DISPLACEMENT_0', '0.0')}${leaf('toy-single.h5', '/ResultsData/NodalSolutionStepData/DISPLACEMENT_1', '0.5')}</Grid></Domain></Xdmf>`],
];
for (const [name, file, xml] of shapes) await fs.writeFile(file, xml);

// Ask the staged mesh server (the same tree the app serves) to read each shape.
const mesh = new Client({ name: 'kkss-xdmf-probe', version: '1.0.0' });
await mesh.connect(new StdioClientTransport({
  command: python,
  args: ['-u', bridge, process.execPath, path.join(root, 'out/mcpServer.js')],
  env: { ...process.env, CAD_PREVIEW_ROOT: path.join(root, 'out/cad-runtime') },
  stderr: 'pipe',
}));
try {
  for (const [name, file] of shapes) {
    const result = await mesh.callTool({ name: 'mesh_info', arguments: { path: file } }, undefined, { timeout: 120_000 });
    const text = (result.content ?? []).map(row => row.text ?? '').join('\n').trim().replace(/\s+/g, ' ');
    console.log(`${name}: ${result.isError ? `REFUSED — ${text.slice(0, 140)}` : 'READ OK'}`);
  }
} finally {
  await mesh.close();
  await fs.rm(dir, { recursive: true, force: true });
}
