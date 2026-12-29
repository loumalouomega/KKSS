import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import { parseMdpa } from '../mesh-host/src/parser/mdpaParser';
import type { MmgWorkResponse } from '../mesh-host/src/mmgWorkerClient';
import type { StreamlineWorkResponse } from '../mesh-host/src/streamlineWorker';
import type { DerivedWorkResponse } from '../mesh-host/src/derivedWorker';
import { TOOL_ACCESS } from '../app/main/services/chat/toolPolicy';

const root = path.resolve(__dirname, '..');
const server = path.join(root, 'out/mcpServer.js');
const fixture = `Begin Properties 1
DENSITY 1000
End Properties
Begin Properties 2
DENSITY 2000
End Properties
Begin Nodes
1 0 0 0
2 1 0 0
3 1 1 0
4 0 1 0
End Nodes
Begin Elements Element2D3N
1 1 1 2 3
2 2 1 3 4
End Elements
Begin NodalData T
1 0 0
2 0 1
3 0 3
4 0 2
End NodalData
`;

it.skipIf(!fs.existsSync(server))('bundled mesh MCP preserves selection, edits and sampled fields through export/reopen', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kkss-mesh-mcp-'));
  const client = new Client({ name: 'mesh-runtime-test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [server], cwd: dir, stderr: 'pipe' });
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
    return JSON.parse((result.content as Array<{ text?: string }>).find(c => c.text)!.text!);
  };
  try {
    await client.connect(transport);
    const tools = (await client.listTools()).tools;
    expect(tools.map(t => `mesh__${t.name}`).sort()).toEqual(Object.keys(TOOL_ACCESS).filter(n => n.startsWith('mesh__')).sort());
    expect(tools.find(t => t.name === 'mesh_flow_balance')?.inputSchema.properties).toHaveProperty('pressureDensity');
    expect(tools.find(t => t.name === 'mesh_pack_series')?.inputSchema.properties).toHaveProperty('provenance');
    expect(tools.find(t => t.name === 'mesh_info')?.inputSchema.properties).toHaveProperty('fields');
    expect(tools.find(t => t.name === 'mesh_convert')?.inputSchema.properties).toHaveProperty('fields');
    expect(tools.find(t => t.name === 'mesh_field_integrate')?.inputSchema.properties).toHaveProperty('revolveAbout');
    const source = path.join(dir, 'square.mdpa');
    fs.writeFileSync(source, fixture);
    // mesh 5.29.0 (meshio++ 18): read-only self-intersection report. The
    // fixture's two triangles share an edge, so the exact test finds a clean
    // surface; ids and counts come back without writing anything.
    expect(tools.find(t => t.name === 'mesh_intersections')?.inputSchema.properties).toHaveProperty('otherPath');
    // mesh 5.40.0 (meshio++ 20.1): the contact pairing tool (slave nodes to
    // master facets), and its optional .json/.csv output.
    const contactPairs = tools.find(t => t.name === 'mesh_contact_pairs')?.inputSchema.properties;
    expect(contactPairs).toHaveProperty('slavePart');
    expect(contactPairs).toHaveProperty('masterPart');
    expect(contactPairs).toHaveProperty('requireComplete');
    expect(contactPairs).toHaveProperty('outputPath');
    // adaptVolume and decimateVolume are mesh_transform/mesh_derive ops, so the
    // runtime schema carries them inside the free-form op shape rather than as
    // named arguments; mesh_capabilities below is the stable gate for the kernel.
    expect(tools.find(t => t.name === 'mesh_transform')?.inputSchema.properties).toHaveProperty('ops');
    const intersections = await call('mesh_intersections', { path: source });
    expect(JSON.stringify(intersections)).toMatch(/clean/);
    expect(JSON.stringify(intersections)).not.toMatch(/"clean":false/);
    // mesh 6.11 roadmap batch: the flow scorecard answers on the staged server,
    // and field transfer offers keeping the total.
    const scorecard = await call('mesh_flow_scorecard', { path: source });
    expect(JSON.stringify(scorecard)).toMatch(/not_checked/);
    // mesh 5.32.0 (meshio++ 18.3): STEP/IGES read controls, per-run quantity
    // plots against a case parameter, and the run-comparison quantity.
    expect(tools.find(t => t.name === 'mesh_info')?.inputSchema.properties).toHaveProperty('cadRead');
    expect(tools.find(t => t.name === 'case_run_quantity')?.inputSchema.properties).toHaveProperty('plotParameter');
    expect(tools.find(t => t.name === 'case_compare')?.inputSchema.properties).toHaveProperty('quantity');
    // mesh 5.31.0 (meshio++ 18.1): the connectivity graph, and a METIS file.
    expect(tools.find(t => t.name === 'mesh_graph')?.inputSchema.properties).toHaveProperty('outputPath');
    const graphFile = path.join(dir, 'square.graph');
    const graph = await call('mesh_graph', { path: source, outputPath: graphFile });
    expect(JSON.stringify(graph)).toMatch(/bandwidth/i);
    expect(fs.existsSync(graphFile)).toBe(true);
    // mesh 5.43.0: a weighted combination of the fixture with itself is written
    // as a new mesh, and the section tools expose their optional .csv output.
    for (const name of ['mesh_section_resultant', 'mesh_linearize_stress']) {
      expect(tools.find(t => t.name === name)?.inputSchema.properties).toHaveProperty('outputPath');
    }
    const combined = path.join(dir, 'combined.mdpa');
    await call('mesh_combine', { terms: [{ path: source, factor: 1 }, { path: source, factor: 2 }], outputPath: combined });
    expect(fs.existsSync(combined)).toBe(true);
    const capabilities = await call('mesh_capabilities');
    expect(JSON.stringify(capabilities)).toContain('vtk');
    expect(capabilities.exportFidelity.version).toBe(2);
    expect(capabilities.plotting).toBeDefined();
    // mesh 5.40.0 (meshio++ 20.1): the graded tetrahedral remesher is live in
    // the staged tree, and the kernel list names its new companions.
    expect(capabilities.operations.available).toEqual(expect.arrayContaining([expect.stringMatching(/^adaptVolume/)]));
    expect(capabilities.operations.available).toEqual(expect.arrayContaining([expect.stringMatching(/^computeNormals/), /* 5.43.0 folds decimateVolume into one entry */ expect.stringMatching(/^decimate .*volume/), expect.stringMatching(/^contactPairs/)]));
    // mesh 5.18.0: the partitioners are probed on real instantiations. The lean
    // build serves the Hilbert curve; KaHIP is linked only into the full
    // artifact, which is why the backend is named.
    expect(capabilities.partitioning.available).toEqual(expect.arrayContaining(['sfc', 'kahip']));
    expect(capabilities.partitioning.backends.kahip).toBe('full');
    // mesh 5.42.0 (roadmap item 87): the Rust/WASM mdpa-core is staged beside
    // out/main.js, so the runtime reports the fast backend instead of the
    // TypeScript fallback. The module also backs parse/write/summary, metrics
    // and skin extraction; capabilities is the stable gate for all of them.
    expect(capabilities.runtime.mdpaBackend).toBe('rust-wasm');
    // mesh 5.42.0 (roadmap item 80): additionalSettings is keyed by solver
    // document name, and problemtype_describe is where the valid names come
    // from. A patch that overrides a path Generate already writes is reported
    // back by case_validate as an override, never merged silently.
    const described = await call('problemtype_describe', { problemtype: 'convectionDiffusion' });
    expect(described.solverDocuments).toContain('ProjectParameters.json');
    const patchState = {
      ...described.defaultState,
      additionalSettings: { 'ProjectParameters.json': '{"solver_settings":{"echo_level":2}}' },
    };
    const validated = await call('case_validate', { meshPath: source, state: patchState, quality: false });
    expect(validated.overrides).toEqual(
      expect.arrayContaining([{ document: 'ProjectParameters.json', path: 'solver_settings.echo_level', action: 'set' }])
    );
    const malformed = await call('case_validate', {
      meshPath: source,
      state: { ...described.defaultState, additionalSettings: { 'ProjectParameters.json': '{"solver_settings":' } },
      quality: false,
    });
    expect(malformed.ok).toBe(false);
    expect(malformed.findings).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'additional-settings-invalid' })])
    );
    const tableFile = path.join(dir, 'force.csv');
    fs.writeFileSync(tableFile, 'Time [s],Force [N]\n0,1\n1,NA\n2,3\n');
    const table = await call('plot_table_read', { path: tableFile });
    expect(table.rows).toEqual([[0, 1], [1, null], [2, 3]]);
    const dataset = await call('plot_dataset', { recipe: { version: 1, sources: [{ id: 'table', type: 'table', path: tableFile }], series: [{ id: 'force', source: 'table', name: 'Force', x: 'c0', y: 'c1' }], presentation: { family: 'line', title: 'Force history' } }, outputPath: path.join(dir, 'plot.csv'), limit: 2 });
    expect(dataset.fullCount).toBe(3);
    expect(dataset.series[0].totalPoints).toBe(3);
    expect(dataset.series[0].points).toHaveLength(2);
    expect(dataset.series[0].points[1].y).toBe(null);
    expect(dataset.series[0].yColumn.unit).toBe('N');
    expect(fs.readFileSync(path.join(dir, 'plot.csv'), 'utf8')).toContain('derived,2,3');
    expect(fs.existsSync(path.join(dir, 'plot.csv.kratosplot.json'))).toBe(true);
    const selection = await call('mesh_select', { path: source, seed: { kind: 'property', propertyId: 2 } });
    expect(selection.elementIds).toEqual([2]);
    expect(selection.conditionIds).toEqual([]);
    const probeArgs = { points: [[0.1, 0.1, 0], [0.9, 0.9, 0]], variable: 'T', samples: 5 };
    const assertProbe = (probe: { covered: number; rows: Array<{ position: number[]; values: number[] }> }) => {
      expect(probe.covered).toBe(5);
      for (const row of probe.rows) expect(row.values[0]).toBeCloseTo(row.position[0] + 2 * row.position[1], 5);
    };
    assertProbe(await call('mesh_probe', { path: source, ...probeArgs }));
    const converted = path.join(dir, 'square.vtu');
    await call('mesh_convert', { path: source, outputPath: converted });
    assertProbe(await call('mesh_probe', { path: converted, ...probeArgs }));
    const edited = path.join(dir, 'edited.mdpa');
    const transformed = await call('mesh_transform', { path: source, outputPath: edited, provenance: 'sidecar', verify: true, ops: [
      { op: 'setProperty', propertyId: 1, name: 'DENSITY', value: 2700 },
      { op: 'createSubModelPartFromSelection', name: 'Kept', parentPath: '', elements: [1] },
      { op: 'deleteEntities', elements: [2] },
    ] });
    expect(transformed.report.provenance.embedded).toBe(true);
    expect(transformed.report.unexpected).toEqual([]);
    // The sidecar captures the write; verify:true adds read-back evidence to
    // the returned report after publication, without rewriting that record.
    const sidecar = JSON.parse(fs.readFileSync(edited + '.kratosexport.json', 'utf8'));
    expect(sidecar.provenance).toEqual(transformed.report.provenance);
    expect(sidecar.operations).toEqual(transformed.report.operations);
    expect(sidecar.categories).toEqual(transformed.report.categories.map(({ verified: _verified, ...category }: { verified?: boolean }) => category));
    expect(transformed.report.categories.every((c: { verified?: boolean }) => c.verified === true)).toBe(true);
    const text = fs.readFileSync(edited, 'utf8');
    expect(text).toMatch(/DENSITY\s+2700/);
    expect(text).toMatch(/Begin SubModelPart Kept/);
    expect(text).toMatch(/1\s+1\s+1\s+2\s+3/);
    expect(text).not.toMatch(/2\s+2\s+1\s+3\s+4/);
    expect((await call('mesh_select', { path: edited, seed: { kind: 'part', path: 'Kept' } })).elementIds).toEqual([1]);
    assertProbe(await call('mesh_probe', { path: edited, ...probeArgs }));
    expect(fs.readFileSync(source, 'utf8')).toBe(fixture);
    // mesh 5.46.0–6.0.0 through the staged server: adaptive remeshing to the
    // fixture's T field (MMG worker tree), the modal-mass report over a
    // one-tet 3D result (unnormalised shape → reason, no invented mass), and
    // the harmonic peak table over a REAL/IMAG pair.
    const adaptedPath = path.join(dir, 'adapted.mdpa');
    const adapted = await call('mesh_adapt', { path: source, outputPath: adaptedPath, variable: 'T', hMin: 0.05, hMax: 0.5 });
    expect(fs.existsSync(adaptedPath)).toBe(true);
    expect(adapted.elementCounts.after).toBeGreaterThan(adapted.elementCounts.before);
    const modesPath = path.join(dir, 'modes.mdpa');
    fs.writeFileSync(modesPath, `Begin Properties 1
DENSITY 1000
End Properties
Begin Nodes
1 0 0 0
2 1 0 0
3 0 1 0
4 0 0 1
End Nodes
Begin Elements Element3D4N
1 1 1 2 3 4
End Elements
Begin NodalData DISPLACEMENT_REAL
1 0 (1,0,0)
2 0 (1,0,0)
3 0 (1,0,0)
4 0 (1,0,0)
End NodalData
Begin NodalData DISPLACEMENT_IMAG
1 0 (0,1,0)
2 0 (0,1,0)
3 0 (0,1,0)
4 0 (0,1,0)
End NodalData
`);
    const modesCsv = path.join(dir, 'modes.csv');
    const modes = await call('case_modes', { path: modesPath, variable: 'DISPLACEMENT_REAL', outputPath: modesCsv });
    expect(modes.modes).toHaveLength(1);
    expect(modes.totalMass).toBeCloseTo(1000 / 6, 3);
    expect(modes.modes[0].normalised).toBe(false);
    expect(modes.modes[0].reason).toMatch(/not 1/);
    expect(fs.existsSync(modesCsv)).toBe(true);
    const freqCsv = path.join(dir, 'peaks.csv');
    const peaks = await call('mesh_frequency_response', { path: modesPath, outputPath: freqCsv });
    expect(peaks.tables).toHaveLength(1);
    expect(peaks.tables[0].rows).toHaveLength(1);
    expect(peaks.tables[0].rows[0].displacementPeak).toBeGreaterThan(0);
    expect(fs.existsSync(freqCsv)).toBe(true);
    // Python problemtypes through the staged Pyodide tree (roadmap item
    // 37h): the MCP catalog scan executes a workspace .py file with the
    // runtime staged beside out/mcpServer.js. A missing tree would surface
    // as an entry error, not a thrown call.
    const pyDir = path.join(dir, 'pyproblemtypes');
    fs.mkdirSync(pyDir, { recursive: true });
    fs.writeFileSync(path.join(pyDir, 'tiny.py'), `
from kratos_problemtype import define_problemtype, section, field

def solver_settings(values, ctx):
    return {
        "solver_type": "transient",
        "model_part_name": ctx["model_part_name"],
        "domain_size": ctx["domain_size"],
        "model_import_settings": {"input_type": "mdpa", "input_filename": ctx["mdpa_stem"]},
        "material_import_settings": {"materials_filename": ctx["materials_file_name"]},
    }

define_problemtype(
    id="tinyPy",
    name="Tiny Py",
    analysis_stage="KratosMultiphysics.ConvectionDiffusionApplication.convection_diffusion_analysis",
    model_part_name="ThermalModelPart",
    materials_file_name="ThermalMaterials.json",
    domain_sizes=[2, 3],
    sections=[section("problem", "Problem data",
                      field("timeStep", "dt", "number", default=0.5))],
    conditions=[],
    output={"nodal_defaults": ["TEMPERATURE"]},
    solver_settings=solver_settings,
)
`);
    const catalog = await call('problemtype_list', { workspaceDirs: [pyDir] });
    expect(catalog.problemtypes).toContainEqual(expect.objectContaining({ id: "thermoMechanical", family: "coupled" }));
    const tiny = catalog.problemtypes.find((p: { id?: string }) => p.id === 'tinyPy');
    expect(tiny, JSON.stringify(catalog.problemtypes.filter((p: { error?: string }) => p.error))).toBeDefined();
    expect(tiny.source).toBe('py');
    expect(tiny.error ?? null).toBeNull();
  } finally {
    await client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);

it.skipIf(!fs.existsSync(server))('bundled streamline worker traces, streams progress and retains partial cancellation', async () => {
  const workerPath = path.join(root, 'out/streamlineWorker.js');
  expect(fs.existsSync(workerPath)).toBe(true);
  const model = parseMdpa(fixture + `Begin NodalData V\n1 0 (1,0,0)\n2 0 (1,0,0)\n3 0 (1,0,0)\n4 0 (1,0,0)\nEnd NodalData\n`);
  for (const cancel of [false, true]) {
    const worker = new Worker(workerPath);
    const progress: number[] = [];
    try {
      const response = new Promise<StreamlineWorkResponse>((resolve, reject) => {
        worker.on('error', reject);
        worker.on('exit', code => reject(new Error(`Streamline worker exited before replying: ${code}`)));
        worker.on('message', (message: StreamlineWorkResponse) => {
          if (message.type === 'progress') {
            progress.push(message.done);
            if (cancel && message.done === 1) worker.postMessage({ type: 'cancel' });
          } else resolve(message);
        });
      });
      const count = cancel ? 2000 : 4;
      worker.postMessage({ type: 'trace', model, params: { variable: 'V', seeds: { kind: 'line', from: [0.1, 0.1, 0], to: [0.1, 0.9, 0], count }, stepFraction: cancel ? 0.001 : 0.25, maxSeeds: 5000 } });
      const message = await response;
      expect(message.type, JSON.stringify(message)).toBe('done');
      if (message.type !== 'done') throw new Error('Trace failed');
      expect(message.result.cancelled).toBe(cancel);
      expect(progress.length).toBeGreaterThan(0);
      expect(message.result.lines.length).toBeGreaterThan(0);
      expect(message.result.lines[0].points).toBeInstanceOf(Float64Array);
      if (cancel) expect(message.result.lines.length).toBeLessThan(count);
      else { expect(message.result.lines).toHaveLength(count); expect(progress[progress.length - 1]).toBe(count); }
    } finally { await worker.terminate(); }
  }
}, 60_000);


it.skipIf(!fs.existsSync(path.join(root, 'out/derivedWorker.js')))('bundled derived worker slices a real model off the host thread', async () => {
  const model = parseMdpa(fixture);
  const worker = new Worker(path.join(root, 'out/derivedWorker.js'));
  try {
    const response = new Promise<DerivedWorkResponse>((resolve, reject) => {
      worker.on('error', reject);
      worker.on('exit', code => reject(new Error(`Derived worker exited before replying: ${code}`)));
      worker.on('message', (message: DerivedWorkResponse) => {
        if (message.type !== 'progress') resolve(message);
      });
    });
    worker.postMessage({ kind: 'derive', model, spec: { kind: 'slice', origin: [0.5, 0.5, 0], normal: [1, 0, 0] } });
    const message = await response;
    expect(message.type, JSON.stringify(message)).toBe('done');
    if (message.type !== 'done') throw new Error('Derived worker did not finish');
    expect(message.output.kind).toBe('derive');
    if (message.output.kind !== 'derive') throw new Error('Wrong derived output');
    expect(message.output.result.summary).toContain('Slice through');
    expect(message.output.result.model.nodeCount).toBeGreaterThan(0);
    expect(message.output.result.model.blocks.reduce((n, block) => n + block.count, 0)).toBeGreaterThan(0);
  } finally { await worker.terminate(); }
}, 60_000);

it.skipIf(!fs.existsSync(path.join(root, 'out/mmgWorker.js')))('bundled MMG worker loads its WASM and refines real geometry', async () => {
  const model = parseMdpa(fixture);
  const worker = new Worker(path.join(root, 'out/mmgWorker.js'));
  try {
    const response = new Promise<MmgWorkResponse>((resolve, reject) => {
      worker.on('error', reject);
      worker.on('exit', code => reject(new Error(`MMG exited before replying: ${code}`)));
      worker.on('message', (message: MmgWorkResponse) => {
        if (message.type !== 'progress') resolve(message);
      });
    });
    worker.postMessage({ op: 'remesh', model, params: { mode: 'factor', factor: 0.3 } });
    const message = await response;
    expect(message.type, JSON.stringify(message)).toBe('done');
    if (message.type !== 'done') throw new Error('MMG did not finish');
    expect(message.result.model.nodeCount).toBeGreaterThan(model.nodeCount);
    expect(message.result.model.bounds.min).toEqual(model.bounds.min);
    expect(message.result.model.bounds.max).toEqual(model.bounds.max);
  } finally { await worker.terminate(); }
}, 60_000);
