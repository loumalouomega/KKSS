// Opt-in: a topology result is cut, and both the solid part and the cut shape are
// solved with the same support and load. The densities are written here (a
// channel inside a cantilever), so the outcome does not depend on an optimiser.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import { studiesFromCut } from '../app/main/services/workflows/optimisedCut';
import { parseMdpa } from '../mesh-host/src/parser/mdpaParser';
import { parseVtk } from '../mesh-host/src/parser/vtkLegacyParser';
import { writeMeshFile } from '../mesh-host/src/parser/writers/meshWriter';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 optimised shape check', () => {
  it('solves the solid part and the cut shape, and refuses a cut through the support', async () => {
    const { root, service, invoke, solve, studyOf, lastResult, cantilever, close } = await liveProject('cut');
    try {
      const { study, runId, state } = await cantilever({ conditionId: 'surfacePressure', values: { value: 100_000 } });
      const solved = await studyOf(study.id);
      const model = parseMdpa(await fs.readFile(path.resolve(root, solved.mesh!.path), 'utf8'));
      const at = new Map(Array.from(model.nodeIds, (id, i) => [id, i]));
      const { min, max } = model.bounds;
      const share = (v: number, a: number) => (v - min[a]!) / (max[a]! - min[a]!);
      /** A topology run folder over the same case, with `empty` elements at density 0.01. */
      const topologyRun = async (id: string, empty: (x: number, y: number, z: number) => boolean) => {
        const folder = path.join(root, '.kkss', 'runs', id, 'input');
        await fs.mkdir(path.join(folder, 'Optimization_Results'), { recursive: true });
        await fs.copyFile(path.resolve(root, solved.mesh!.path), path.join(folder, 'bracket.mdpa'));
        await fs.writeFile(path.join(folder, 'bracket.kratoscase.json'), JSON.stringify(state));
        await fs.writeFile(path.join(folder, 'optimization_parameters.json'), JSON.stringify({ processes: { optimization_data_processes: { output: [{ type: 'optimization_problem_vtu_output_process', settings: { output_path: 'Optimization_Results' } }] } } }));
        const ids: number[] = [], values: number[] = [];
        for (const b of model.blocks.filter(b => b.kind === 'Elements')) {
          for (let c = 0; c < b.count; c++) {
            const centre = [0, 1, 2].map(a => { let s = 0; for (let k = 0; k < b.stride; k++) s += model.coords[3 * at.get(b.connectivity[c * b.stride + k]!)! + a]!; return share(s / b.stride, a); });
            ids.push(b.entityIds[c]!); values.push(empty(centre[0]!, centre[1]!, centre[2]!) ? 0.01 : 1);
          }
        }
        const frame = { ...model, fields: [{ kind: 'Elemental' as const, variable: 'DENSITY', components: 1, ids: Int32Array.from(ids), values: Float64Array.from(values) }] };
        await fs.writeFile(path.join(folder, 'Optimization_Results', 'Structure_0_1.vtu'), writeMeshFile(frame, '.vtu'));
        await service.store().update(p => {
          const s = p.studies.find(s => s.id === study.id)!;
          s.runs.push({ id, studyId: s.id, sourceRevision: s.source.revision, meshRevision: s.mesh!.revision, directory: `.kkss/runs/${id}`,
            settings: { ...(state as object), problemtypeId: 'optimization' } as never, state: 'succeeded', artifacts: [] });
        });
      };
      // Emptying everything near one end takes the support or the load with it.
      await topologyRun('eaten', x => x < 0.2);
      const before = (await service.store().read())!.studies.length;
      await expect(studiesFromCut(service.store(), study.id, 'eaten', 0.5)).rejects.toThrow(/cuts through|separate pieces/);
      expect((await service.store().read())!.studies).toHaveLength(before);

      await topologyRun('channel', (x, y, z) => x > 0.2 && x < 0.8 && y > 0.25 && y < 0.75 && z > 0.25 && z < 0.75);
      const made = await studiesFromCut(service.store(), study.id, 'channel', 0.5) as { solidStudyId: string; cutStudyId: string; volumeKeptPercent: number };
      const tip: number[] = [];
      for (const id of [made.solidStudyId, made.cutStudyId]) {
        const run = await solve(await invoke('queue_plan_preview', { studyId: id, reuseMesh: true }) as Planned);
        const u = parseVtk(await fs.readFile(path.resolve(root, await lastResult(id, run)), 'utf8')).fields.find(f => f.variable === 'DISPLACEMENT')!.values;
        let largest = 0;
        for (let i = 0; i < u.length; i += 3) largest = Math.max(largest, Math.hypot(u[i]!, u[i + 1]!, u[i + 2]!));
        tip.push(largest);
      }
      console.info('volume kept', made.volumeKeptPercent, 'largest displacement', tip, 'solid study equals source run', runId);
      expect(made.volumeKeptPercent).toBeGreaterThan(50);
      expect(made.volumeKeptPercent).toBeLessThan(100);
      // Less material under the same load cannot be stiffer.
      expect(tip[1]!).toBeGreaterThan(tip[0]!);
    } finally {
      await close();
    }
  }, 900_000);
});
