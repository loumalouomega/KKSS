// Shared setup for the opt-in live tests: real CAD and mesh MCP servers, real
// Kratos. Switches: KKSS_RUN_TIER4_ACCEPTANCE=1, KKSS_TIER4_PYTHON.
import { expect } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Json, Study, Task } from '../../app/main/services/workflows/contracts';
import { WorkflowService } from '../../app/main/services/workflows/service';
import { planRevision } from '../../app/main/services/workflows/queue';
import { defaultCaseState } from '../../mesh-host/src/problemtype/api';
import { structural } from '../../mesh-host/src/problemtype/builtins/structural';

const repository = path.resolve(__dirname, '../..');
const cache = path.join(repository, 'node_modules', '.cache', 'kkss-tier4');
const python = process.env.KKSS_TIER4_PYTHON ?? path.join(cache, 'runtime', 'bin', 'python');
const cadRoot = path.join(repository, 'out', 'cad-runtime');
const TERMINAL = ['succeeded', 'failed', 'cancelled', 'held', 'blocked', 'uncertain'];

export type ToolResult = { isError?: boolean; structuredContent?: unknown; content?: Array<{ type?: string; text?: string }> };
export type Planned = { previewId: string; runId: string };

export async function liveProject(label: string) {
    await fs.mkdir(path.join(cache, 'acceptance'), { recursive: true });
    const root = await fs.mkdtemp(path.join(cache, 'acceptance', `${label}-`));
    const cad = new Client({ name: 'tier4-live-cad', version: '1.0.0' });
    const mesh = new Client({ name: 'tier4-live-mesh', version: '1.0.0' });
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
    const studyOf = async (id: string) => (await service.store().read())!.studies.find(s => s.id === id)!;
    /** Enqueues a preview, starts it and waits for every task of its run. */
    const solve = async (preview: { previewId: string; runId?: string; variants?: Array<{ runId: string }> }) => {
      await invoke('queue_enqueue', { previewId: preview.previewId });
      await invoke('queue_resume', { planRevision: planRevision((await service.store().read())!.queue.tasks) });
      const end = Date.now() + 240_000;
      for (;;) {
        await internals.queue.tick();
        await internals.persistTerminalQueueRuns(service.store());
        const runs = preview.variants?.map(v => v.runId) ?? [preview.runId!];
        const tasks: Task[] = (await service.store().read())!.queue.tasks.filter(t => runs.includes(t.runId));
        if (tasks.every(t => TERMINAL.includes(t.state))) {
          expect(tasks.map(t => t.state), JSON.stringify(tasks.map(t => t.error))).toEqual(tasks.map(() => 'succeeded'));
          return preview.runId!;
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
    /** A meshed, solved cantilever (18 long, held at one end) with one load on its long face-1. */
    const cantilever = async (load: { conditionId: string; values: Record<string, unknown> }, size = 0.8) => {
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
        { conditionId: load.conditionId, smpPath: 'Load', values: load.values as never },
      ];
      state.materials = [{ smpPath: 'Solid', lawId: 'linear_elastic_3d', values: { DENSITY: 7850, YOUNG_MODULUS: 210_000_000_000, POISSON_RATIO: 0.3 } }];
      const study = await invoke('study_create', { name: 'Cantilever', source: geometry }) as Study;
      await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: size, sizeMax: size }, caseSettings: state as unknown as Json });
      const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as Planned);
      return { study, runId, state };
    };
    const close = async () => {
      clearInterval(internals.queueTimer);
      await cad.close();
      await mesh.close();
      if (process.env.KEEP_TIER4_ACCEPTANCE !== '1') await fs.rm(root, { recursive: true, force: true });
    };
    return { root, service, invoke, solve, studyOf, lastResult, measure, cantilever, cadCall, close };
}
