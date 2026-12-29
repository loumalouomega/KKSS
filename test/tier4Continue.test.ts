// Opt-in live acceptance for continuing a run through the guided workflow:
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
import { defaultCaseState } from '../mesh-host/src/problemtype/api';
import { structural } from '../mesh-host/src/problemtype/builtins/structural';

const repository = path.resolve(__dirname, '..');
const cache = path.join(repository, 'node_modules', '.cache', 'kkss-tier4');
const python = process.env.KKSS_TIER4_PYTHON ?? path.join(cache, 'runtime', 'bin', 'python');
const cadRoot = path.join(repository, 'out', 'cad-runtime');
const TERMINAL = ['succeeded', 'failed', 'cancelled', 'held', 'blocked', 'uncertain'];

type ToolResult = { isError?: boolean; structuredContent?: unknown; content?: Array<{ type?: string; text?: string }> };

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 continue a run from its restart files', () => {
  it('solves with restart saving, continues from a middle label and reaches the same displacement', async () => {
    await fs.mkdir(path.join(cache, 'acceptance'), { recursive: true });
    const root = await fs.mkdtemp(path.join(cache, 'acceptance', 'continue-'));
    const cad = new Client({ name: 'tier4-continue-cad', version: '1.0.0' });
    const mesh = new Client({ name: 'tier4-continue-mesh', version: '1.0.0' });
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
    /** Enqueues a preview, starts it and waits for every task of its run. */
    const solve = async (preview: { previewId: string; runId: string }): Promise<Task[]> => {
      await invoke('queue_enqueue', { previewId: preview.previewId });
      await invoke('queue_resume', { planRevision: planRevision((await service.store().read())!.queue.tasks) });
      const end = Date.now() + 240_000;
      for (;;) {
        await internals.queue.tick();
        await internals.persistTerminalQueueRuns(service.store());
        const tasks = (await service.store().read())!.queue.tasks.filter(t => t.runId === preview.runId);
        if (tasks.every(t => TERMINAL.includes(t.state))) return tasks;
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
      state.restart = { save: { frequency: 1, controlType: 'step', keep: 20 } };
      const study = await invoke('study_create', { name: 'Restartable cantilever', source: geometry }) as Study;
      await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: 0.8, sizeMax: 0.8 }, caseSettings: state as unknown as Json });
      const first = await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as { previewId: string; runId: string };
      const firstTasks = await solve(first);
      expect(firstTasks.map(t => t.state), JSON.stringify(firstTasks)).toEqual(['succeeded', 'succeeded', 'succeeded']);
      const snapshot = await service.snapshot() as { continueable?: Record<string, { labels: number[] }> };
      expect(snapshot.continueable?.[first.runId]?.labels).toContain(3);

      const next = await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true, continueFrom: { runId: first.runId, label: 3 } }) as { previewId: string; runId: string; studyId: string };
      const nextTasks = await solve(next);
      expect(nextTasks.map(t => t.state), JSON.stringify(nextTasks)).toEqual(['succeeded', 'succeeded']);
      const project = (await service.store().read())!;
      const continued = project.studies.find(s => s.id === next.studyId)!.runs.find(r => r.id === next.runId)!;
      expect(continued.restartedFrom).toEqual({ runId: first.runId, label: 3 });

      const displacement = async (studyId: string, runId: string) => {
        const run = (await service.store().read())!.studies.find(s => s.id === studyId)!.runs.find(r => r.id === runId)!;
        const result = run.artifacts.find(a => a.role === 'result')!;
        const last = path.join(root, run.directory, 'solve', 'vtk_output', 'Structure_0_10.vtk');
        const measured = await invoke('run_quantity_evaluate', { studyId, runId, resultPath: await fs.stat(last).then(() => last, () => path.resolve(root, result.reference.path)), field: 'DISPLACEMENT', kind: 'Nodal', component: 'magnitude', region: 'global', reduction: 'max', unit: 'm' }) as { quantity: { value: number } };
        return measured.quantity.value;
      };
      const original = await displacement(study.id, first.runId);
      const resumed = await displacement(next.studyId, next.runId);
      console.info(`Uninterrupted ${original} m, continued from label 3 ${resumed} m.`);
      expect(original).toBeGreaterThan(0);
      expect(Math.abs(resumed - original) / original).toBeLessThanOrEqual(0.01);

      // Planning the continued study again still starts from the restart, and says so.
      const again = await invoke('queue_plan_preview', { studyId: next.studyId, reuseMesh: true }) as { tasks: Task[] };
      expect(again.tasks.find(t => t.kind === 'solve')!.args.restartedFrom).toEqual({ runId: first.runId, label: 3 });
    } finally {
      clearInterval(internals.queueTimer);
      await cad.close();
      await mesh.close();
    }
  }, 600_000);
});
