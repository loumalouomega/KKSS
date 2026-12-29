// Opt-in: the live residual stream of a real, still running solve, and its cancel.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { defaultCaseState } from '../mesh-host/src/problemtype/api';
import { structural } from '../mesh-host/src/problemtype/builtins/structural';
import { planRevision } from '../app/main/services/workflows/queue';
import type { Json, Study } from '../app/main/services/workflows/contracts';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 live run output', () => {
  it('sends residual points while Kratos is solving, and stops on cancel', async () => {
    const { root, service, invoke, studyOf, cadCall, close } = await liveProject('live');
    try {
      const geometry = path.join(root, 'bar.stp');
      await fs.copyFile(path.join(__dirname, '../cad/examples/STP/block.stp'), geometry);
      await cadCall('apply_edit_ops', { path: geometry, ops: [{ op: 'scale', targets: ['solid-0'], center: [0, 0, 0], factors: [6, 0.25, 0.2] }] });
      await cadCall('set_part', { path: geometry, name: 'Solid', volumes: ['solid-0'] });
      await cadCall('set_part', { path: geometry, name: 'Held', surfaces: ['face-3'] });
      const state = defaultCaseState(structural.decl);
      Object.assign(state.values.problem, { solverType: 'dynamic', analysisType: 'non_linear', timeStep: 0.001, endTime: 20 });
      state.assignments = [
        { conditionId: 'parts', smpPath: 'Solid', values: {} },
        { conditionId: 'displacement', smpPath: 'Held', values: { value: [0, 0, 0], constrained: true } },
        { conditionId: 'selfWeight', smpPath: 'Solid', values: { modulus: 9.81, direction: [0, -1, 0] } },
      ] as never;
      state.materials = [{ smpPath: 'Solid', lawId: 'linear_elastic_3d', values: { DENSITY: 7850, YOUNG_MODULUS: 2.1e11, POISSON_RATIO: 0.3 } }];
      const study = await invoke('study_create', { name: 'Live', source: geometry }) as Study;
      await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: 0.5, sizeMax: 0.5 }, caseSettings: state as unknown as Json });
      const preview = await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as Planned;
      await invoke('queue_enqueue', { previewId: preview.previewId });
      await invoke('queue_resume', { planRevision: planRevision((await service.store().read())!.queue.tasks) });
      const internals = service as unknown as { queue: { tick(): Promise<void> }; persistTerminalQueueRuns(store: unknown): Promise<void> };
      const solveTask = async () => (await service.store().read())!.queue.tasks.find(t => t.kind === 'solve')!;
      const counts: number[] = [];
      for (const end = Date.now() + 240_000; counts.length < 3;) {
        await internals.queue.tick();
        const task = await solveTask();
        expect(['waiting', 'dispatching', 'running'], task.error).toContain(task.state);
        if (task.state === 'running') {
          const output = await service.queueTaskOutput(task.id);
          const points = output.history?.length ?? 0;
          if (points > (counts.at(-1) ?? 0)) counts.push(points);
          if (counts.length === 1) expect(output.history![0]).toMatchObject({ iteration: expect.any(Number), residual: expect.any(Number) });
        }
        if (Date.now() > end) throw new Error('No growing history: ' + JSON.stringify(counts) + ' ' + JSON.stringify(await solveTask()));
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      console.info('points seen while running', counts.join(', '));
      await invoke('queue_cancel', { taskId: (await solveTask()).id });
      for (const end = Date.now() + 60_000; ;) {
        await internals.queue.tick();
        await internals.persistTerminalQueueRuns(service.store());
        if ((await solveTask()).state === 'cancelled' && (await studyOf(study.id)).runs.length) break;
        expect(Date.now(), (await solveTask()).state).toBeLessThan(end);
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      expect((await studyOf(study.id)).runs.at(-1)!.state).toBe('cancelled');
      // The stream stays readable, and no longer grows.
      const after = (await service.queueTaskOutput((await solveTask()).id)).history!.length;
      await new Promise(resolve => setTimeout(resolve, 1500));
      expect((await service.queueTaskOutput((await solveTask()).id)).history!.length).toBe(after);
    } finally {
      await close();
    }
  }, 600_000);

  it('reads the saved monitor points the solver wrote during the run', async () => {
    const { root, service, invoke, solve, studyOf, cantilever, close } = await liveProject('monitor');
    try {
      const { study } = await cantilever({ conditionId: 'selfWeight', values: { modulus: 9.81, direction: [0, 0, -1] } });
      const mesh = path.resolve(root, (await studyOf(study.id)).mesh!.path);
      await fs.writeFile(mesh.replace(/\.mdpa$/, '.kratosmonitors.json'), JSON.stringify({ version: 1, monitors: [
        { id: 'sag', name: 'Largest displacement', source: { type: 'region', kind: 'Nodal', variable: 'DISPLACEMENT', operation: 'max' } },
      ] }));
      const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
      const task = (await service.store().read())!.queue.tasks.find(t => t.runId === runId && t.kind === 'solve')!;
      const output = await service.queueTaskOutput(task.id);
      expect(output.monitors, output.note).toBeDefined();
      // A vector's max with no component picked is its largest magnitude.
      const sag = output.monitors!.find(s => s.id === 'sag')!;
      expect(sag.values.at(-1)!).toBeGreaterThan(0);
      console.info('monitor series', JSON.stringify(output.monitors));
    } finally {
      await close();
    }
  }, 600_000);
});
