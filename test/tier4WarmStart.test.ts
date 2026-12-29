// Opt-in live acceptance for warm-start sweep rows (roadmap item 8): real
// CAD and mesh MCP servers, real Kratos. Same switches as
// tier4Acceptance.test.ts (KKSS_RUN_TIER4_ACCEPTANCE=1, KKSS_TIER4_PYTHON).
// A two-row time-step sweep over one reused mesh: row 2 must load row 1's
// latest restart files at generation time (no frozen label) and land on the
// same final displacement within tolerance.
import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Json, Study, Task } from '../app/main/services/workflows/contracts';
import { WorkflowService } from '../app/main/services/workflows/service';
import { planRevision } from '../app/main/services/workflows/queue';
import { defaultCaseState } from '../mesh-host/src/problemtype/api';
import { structural } from '../mesh-host/src/problemtype/builtins/structural';

const repository = path.resolve(__dirname, '..');
const cache = path.join(repository, 'node_modules', '.cache', 'kkss-tier4');
const python = process.env.KKSS_TIER4_PYTHON ?? path.join(cache, 'runtime', 'bin', 'python');
const cadRoot = path.join(repository, 'out', 'cad-runtime');
const TERMINAL = ['succeeded', 'failed', 'cancelled', 'held', 'blocked', 'uncertain'];

type ToolResult = { isError?: boolean; structuredContent?: unknown; content?: Array<{ type?: string; text?: string }> };

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 warm-start sweep rows', () => {
  it('chains row 2 through row 1s latest restart files on the reused mesh', async () => {
    await fs.mkdir(path.join(cache, 'acceptance'), { recursive: true });
    const root = await fs.mkdtemp(path.join(cache, 'acceptance', 'warm-'));
    const cad = new Client({ name: 'tier4-warm-cad', version: '1.0.0' });
    const mesh = new Client({ name: 'tier4-warm-mesh', version: '1.0.0' });
    await cad.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(cadRoot, 'dist', 'mcp-server.js')], env: { ...process.env, CAD_PREVIEW_ROOT: cadRoot } as Record<string, string>, stderr: 'pipe' }));
    await mesh.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(repository, 'mesh-host', 'dist', 'mcpServer.js')], stderr: 'pipe' }));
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
    const solveRuns = async (previewId: string, runIds: string[]): Promise<Task[]> => {
      await invoke('queue_enqueue', { previewId });
      await invoke('queue_resume', { planRevision: planRevision((await service.store().read())!.queue.tasks) });
      const end = Date.now() + 420_000;
      for (;;) {
        await internals.queue.tick();
        await internals.persistTerminalQueueRuns(service.store());
        const tasks = (await service.store().read())!.queue.tasks.filter(t => runIds.includes(t.runId));
        if (tasks.length && tasks.every(t => TERMINAL.includes(t.state))) return tasks;
        if (Date.now() > end) throw new Error('Queue timed out: ' + JSON.stringify(tasks));
        await new Promise(resolve => setTimeout(resolve, 600));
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
      Object.assign(state.values.problem, { analysisType: 'non_linear', endTime: 1, timeStep: 0.1 });
      state.assignments = [
        { conditionId: 'parts', smpPath: 'Solid', values: {} },
        { conditionId: 'displacement', smpPath: 'Support', values: { value: [0, 0, 0], constrained: true } },
        { conditionId: 'surfacePressure', smpPath: 'Load', values: { value: 100_000 } },
      ];
      state.materials = [{ smpPath: 'Solid', lawId: 'linear_elastic_3d', values: { DENSITY: 7850, YOUNG_MODULUS: 210_000_000_000, POISSON_RATIO: 0.3 } }];
      const study = await invoke('study_create', { name: 'Warm cantilever', source: geometry }) as Study;
      await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: 0.8, sizeMax: 0.8 }, caseSettings: state as unknown as Json });
      // First solve creates (and attaches) the mesh the warm rows will reuse.
      const seed = await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as { previewId: string; runId: string };
      const seedTasks = await solveRuns(seed.previewId, [seed.runId]);
      expect(seedTasks.map(t => t.state), JSON.stringify(seedTasks)).toEqual(['succeeded', 'succeeded', 'succeeded']);

      const preview = await invoke('queue_parameter_sweep_preview', {
        studyId: study.id, reuseMesh: true, warmStart: true,
        parameterPath: 'values.problem.endTime', values: [1, 2],
      }) as { previewId: string; variants: { id: string; runId: string }[] };
      expect(preview.variants).toHaveLength(2);
      const [row1, row2] = preview.variants;
      const tasks = await solveRuns(preview.previewId, preview.variants.map(v => v.runId));
      expect(tasks.every(t => t.state === 'succeeded'), JSON.stringify(tasks)).toBe(true);
      const gen2 = tasks.find(t => t.kind === 'generate' && t.runId === row2.runId)!;
      const solve1 = tasks.find(t => t.kind === 'solve' && t.runId === row1.runId)!;
      expect(gen2.dependencies).toContain(solve1.id);
      const project = (await service.store().read())!;
      const row2Run = project.studies.find(s => s.id === row2.id)!.runs.find(r => r.id === row2.runId)!;
      expect(row2Run.restartedFrom).toEqual({ runId: row1.runId, label: 'latest' });

      const displacement = async (studyId: string, runId: string) => {
        const run = (await service.store().read())!.studies.find(s => s.id === studyId)!.runs.find(r => r.id === runId)!;
        const results = run.artifacts.filter(a => a.role === 'result');
        expect(results.length, `run ${runId} wrote result frames`).toBeGreaterThan(0);
        const frameOf = (p: string) => Number(/_(\d+)\.vtk$/.exec(p)?.[1] ?? -1);
        const last = results.reduce((a, b) => (frameOf(b.reference.path) > frameOf(a.reference.path) ? b : a));
        const measured = await invoke('run_quantity_evaluate', { studyId, runId, resultPath: path.resolve(root, last.reference.path), field: 'DISPLACEMENT', kind: 'Nodal', component: 'magnitude', region: 'global', reduction: 'max', unit: 'm' }) as { quantity: { value: number } };
        return measured.quantity.value;
      };
      const first = await displacement(row1.id, row1.runId);
      const second = await displacement(row2.id, row2.runId);
      console.info(`Warm row 1 (t<=1) ${first} m, row 2 (continued to t<=2) ${second} m.`);
      expect(first).toBeGreaterThan(0);
      // Row 2 continued from row 1's final state under the same load: its
      // displacement is at least row 1's (same equilibrium, more steps of
      // nonlinear iteration), and its monitor starts after the restart.
      expect(second).toBeGreaterThanOrEqual(first * 0.95);
      const row2Evidence = (await invoke('run_review', { studyId: row2.id, runId: row2.runId }) as { evidence: { convergence: { samples: { time: number }[] } } }).evidence;
      expect(row2Evidence.convergence.samples.length).toBeGreaterThan(0);
      expect(row2Evidence.convergence.samples[0].time).toBeGreaterThan(0.5);
    } finally {
      clearInterval(internals.queueTimer);
      await cad.close();
      await mesh.close();
    }
  }, 900_000);
});
