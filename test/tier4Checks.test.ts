// Opt-in live acceptance for the known-answer checks and the field rebuild:
// real CAD and mesh MCP servers, real Kratos. Same switches as
// tier4Acceptance.test.ts (KKSS_RUN_TIER4_ACCEPTANCE=1, KKSS_TIER4_PYTHON).
import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Json, Study, Task } from '../app/main/services/workflows/contracts';
import { WorkflowService } from '../app/main/services/workflows/service';
import { planRevision } from '../app/main/services/workflows/queue';
import { defaultCaseState } from '../mesh/src/problemtype/api';
import { structural } from '../mesh/src/problemtype/builtins/structural';

const repository = path.resolve(__dirname, '..');
const cache = path.join(repository, 'node_modules', '.cache', 'kkss-tier4');
const python = process.env.KKSS_TIER4_PYTHON ?? path.join(cache, 'runtime', 'bin', 'python');
const cadRoot = path.join(repository, 'out', 'cad-runtime');
const TERMINAL = ['succeeded', 'failed', 'cancelled', 'held', 'blocked', 'uncertain'];

type ToolResult = { isError?: boolean; structuredContent?: unknown; content?: Array<{ type?: string; text?: string }> };
type Planned = { previewId: string; runId: string };

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 checks with a known answer', () => {
  it('agrees with a turned and a mirrored copy, and rebuilds a left-out run from sensor readings', async () => {
    await fs.mkdir(path.join(cache, 'acceptance'), { recursive: true });
    const root = await fs.mkdtemp(path.join(cache, 'acceptance', 'checks-'));
    const cad = new Client({ name: 'tier4-checks-cad', version: '1.0.0' });
    const mesh = new Client({ name: 'tier4-checks-mesh', version: '1.0.0' });
    await cad.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(cadRoot, 'dist', 'mcp-server.js')], env: { ...process.env, CAD_PREVIEW_ROOT: cadRoot } as Record<string, string>, stderr: 'pipe' }));
    await mesh.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(repository, 'mesh', 'dist', 'mcpServer.js')], stderr: 'pipe' }));
    const rawCall = async (name: string, args: Record<string, unknown>): Promise<ToolResult> => {
      const [server, tool] = name.split('__');
      return await (server === 'cad' ? cad : mesh).callTool({ name: tool, arguments: args }) as ToolResult;
    };
    const cadCall = async (name: string, args: Record<string, unknown>) => {
      const result = await rawCall('cad__' + name, args);
      if (result.isError) throw new Error(name + ': ' + JSON.stringify(result.content));
    };
    const service = new WorkflowService({
      root: () => root, activeMesh: () => undefined,
      runtime: { discover: async () => ({ command: python, args: [] }) },
      environment: () => ({ python, env: { ...process.env, OMP_NUM_THREADS: '2' }, bundledPython: python, extraEnv: { OMP_NUM_THREADS: '2' } }),
      open: async () => undefined, changed: () => undefined, callMcpTool: rawCall, toolReady: () => true,
    });
    const invoke = async (name: string, args: Record<string, unknown>) => service.tools().find(t => t.name === 'app__' + name)!.invoke(args);
    const internals = service as unknown as { queueTimer?: ReturnType<typeof setInterval>; queue: { tick(): Promise<void> }; persistTerminalQueueRuns(store: unknown): Promise<void> };
    const studyOf = async (id: string) => (await service.store().read())!.studies.find(s => s.id === id)!;
    /** Enqueues a preview, starts it and waits for every task of its run. */
    const solve = async (preview: Planned) => {
      await invoke('queue_enqueue', { previewId: preview.previewId });
      await invoke('queue_resume', { planRevision: planRevision((await service.store().read())!.queue.tasks) });
      const end = Date.now() + 240_000;
      for (;;) {
        await internals.queue.tick();
        await internals.persistTerminalQueueRuns(service.store());
        const tasks: Task[] = (await service.store().read())!.queue.tasks.filter(t => t.runId === preview.runId);
        if (tasks.every(t => TERMINAL.includes(t.state))) {
          expect(tasks.map(t => t.state), JSON.stringify(tasks.map(t => t.error))).toEqual(tasks.map(() => 'succeeded'));
          return preview.runId;
        }
        if (Date.now() > end) throw new Error('Queue timed out: ' + JSON.stringify(tasks));
        await new Promise(resolve => setTimeout(resolve, 600));
      }
    };
    const lastResult = async (studyId: string, runId: string) => {
      const run = (await studyOf(studyId)).runs.find(r => r.id === runId)!;
      return run.artifacts.filter(a => a.role === 'result' && a.reference.path.endsWith('.vtk')).map(a => a.reference.path)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).at(-1)!;
    };
    /** Saves the same quantities on a run, so two runs can be compared. */
    const measure = async (studyId: string, runId: string) => {
      const resultPath = path.resolve(root, await lastResult(studyId, runId));
      for (const [component, reduction] of [['magnitude', 'max'], ['z', 'maxAbs'], ['x', 'max'], ['x', 'min'], ['y', 'max'], ['y', 'min']]) {
        await invoke('run_quantity_evaluate', { studyId, runId, resultPath, field: 'DISPLACEMENT', kind: 'Nodal', component, region: 'global', reduction, unit: 'm' });
      }
    };
    try {
      const geometry = path.join(root, 'cantilever.stp');
      await fs.copyFile(path.join(repository, 'cad', 'examples', 'STP', 'block.stp'), geometry);
      await cadCall('apply_edit_ops', { path: geometry, ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 1, 1] }] });
      await cadCall('set_part', { path: geometry, name: 'Solid', volumes: ['solid-0'] });
      await cadCall('set_part', { path: geometry, name: 'Support', surfaces: ['face-3'] });
      await cadCall('set_part', { path: geometry, name: 'Load', surfaces: ['face-1'] });
      const state = defaultCaseState(structural.decl);
      state.assignments = [
        { conditionId: 'parts', smpPath: 'Solid', values: {} },
        { conditionId: 'displacement', smpPath: 'Support', values: { value: [0, 0, 0], constrained: true } },
        { conditionId: 'surfacePressure', smpPath: 'Load', values: { value: 100_000 } },
      ];
      state.materials = [{ smpPath: 'Solid', lawId: 'linear_elastic_3d', values: { DENSITY: 7850, YOUNG_MODULUS: 210_000_000_000, POISSON_RATIO: 0.3 } }];
      const study = await invoke('study_create', { name: 'Checked cantilever', source: geometry }) as Study;
      await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: 0.8, sizeMax: 0.8 }, caseSettings: state as unknown as Json });
      const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as Planned);
      await measure(study.id, runId);

      for (const transform of ['turn', 'mirror']) {
        const copy = await invoke('study_turned_copy', { studyId: study.id, transform }) as { studyId: string };
        const copyRun = await solve(await invoke('queue_plan_preview', { studyId: copy.studyId, reuseMesh: true }) as Planned);
        await measure(copy.studyId, copyRun);
        const check = await invoke('run_turned_check', { studyId: copy.studyId, runId: copyRun });
        console.info(transform, JSON.stringify(check));
        expect(JSON.stringify(check)).not.toContain('inconsistent');
      }

      const pressures = [50_000, 100_000, 200_000, 400_000];
      const sweep = await invoke('queue_parameter_sweep_preview', { studyId: study.id, reuseMesh: true, parameterPath: 'assignments.2.values.value', values: pressures }) as { previewId: string; variants: Array<{ id: string; runId: string }> };
      await invoke('queue_enqueue', { previewId: sweep.previewId });
      await invoke('queue_resume', { planRevision: planRevision((await service.store().read())!.queue.tasks) });
      const end = Date.now() + 240_000;
      for (;;) {
        await internals.queue.tick();
        await internals.persistTerminalQueueRuns(service.store());
        const tasks = (await service.store().read())!.queue.tasks.filter(t => sweep.variants.some(v => v.runId === t.runId));
        if (tasks.every(t => TERMINAL.includes(t.state))) { expect(tasks.every(t => t.state === 'succeeded'), JSON.stringify(tasks.map(t => t.error))).toBe(true); break; }
        if (Date.now() > end) throw new Error('Sweep timed out');
        await new Promise(resolve => setTimeout(resolve, 600));
      }
      const runs = sweep.variants.map(v => ({ studyId: v.id, runId: v.runId }));
      // Leave the 200 kPa run out, read it at the suggested sensors, rebuild it.
      const training = [runs[0]!, runs[1]!, runs[3]!];
      const placed = await invoke('sensor_placement', { runs: training, field: 'DISPLACEMENT', count: 3 }) as { sensors: { nodeIndex: number }[] };
      const held = await fs.readFile(path.resolve(root, await lastResult(runs[2]!.studyId, runs[2]!.runId)), 'utf8');
      const truth = magnitudes(held, 'DISPLACEMENT');
      const sensors = placed.sensors.map(s => ({ nodeIndex: s.nodeIndex, value: truth[s.nodeIndex - 1]! }));
      const out = path.join(root, 'estimate.vtk');
      const estimate = await invoke('run_field_rebuild', { runs: training, field: 'DISPLACEMENT', sensors, outputPath: out, apply: true });
      console.info('rebuild', JSON.stringify(estimate));
      const rebuilt = scalars(await fs.readFile(out, 'utf8'), 'DISPLACEMENT_MAGNITUDE_ESTIMATE');
      const largest = Math.max(...truth);
      const worst = Math.max(...truth.map((v, i) => Math.abs(v - rebuilt[i]!))) / largest;
      console.info(`Sensors ${placed.sensors.length}; worst error of the rebuilt field ${(worst * 100).toExponential(2)} % of the largest displacement.`);
      // Runs that differ only in load size are one pattern, not one per run.
      expect(estimate).toMatchObject({ patterns: 1 });
      expect(worst).toBeLessThan(0.02);
    } finally {
      clearInterval(internals.queueTimer);
      await cad.close();
      await mesh.close();
      if (process.env.KEEP_TIER4_ACCEPTANCE !== '1') await fs.rm(root, { recursive: true, force: true });
    }
  }, 900_000);
});

/** Numbers following a header line, up to the next keyword. */
function block(text: string, header: RegExp): number[] {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex(line => header.test(line));
  if (at < 0) throw new Error(`No ${header} in the result file.`);
  const numbers: number[] = [];
  for (let i = at + 1; i < lines.length; i++) {
    if (/^LOOKUP_TABLE/.test(lines[i]!)) continue;
    const row = lines[i]!.trim().split(/\s+/).map(Number);
    if (!lines[i]!.trim() || row.some(v => !Number.isFinite(v))) break;
    numbers.push(...row);
  }
  return numbers;
}
const scalars = (text: string, name: string) => block(text, new RegExp(`^${name} 1 `));
function magnitudes(text: string, name: string): number[] {
  const flat = block(text, new RegExp(`^(VECTORS ${name}\\b|${name} 3 )`));
  return Array.from({ length: flat.length / 3 }, (_, i) => Math.hypot(flat[3 * i]!, flat[3 * i + 1]!, flat[3 * i + 2]!));
}
