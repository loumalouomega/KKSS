// Opt-in: a Kratos cantilever against CalculiX (ccx) on a different, hexahedral mesh.
import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';
import type { Json } from '../app/main/services/workflows/contracts';

const run = promisify(execFile);
const ccx = process.env.KKSS_TIER4_CCX;

/** The same box, load (weight) and support in CalculiX: incompatible-mode hexahedra, held on the x = x0 face. */
function deck(min: number[], max: number[], cells: number[]): string {
  const [nx, ny, nz] = cells as [number, number, number];
  const at = (axis: number, i: number) => min[axis]! + (max[axis]! - min[axis]!) * i / cells[axis]!;
  const id = (i: number, j: number, k: number) => 1 + i + (nx + 1) * (j + (ny + 1) * k);
  const nodes: string[] = [], elements: string[] = [], held: number[] = [];
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    nodes.push(`${id(i, j, k)}, ${at(0, i)}, ${at(1, j)}, ${at(2, k)}`);
    if (i === 0) held.push(id(i, j, k));
  }
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    elements.push([elements.length + 1, id(i, j, k), id(i + 1, j, k), id(i + 1, j + 1, k), id(i, j + 1, k),
      id(i, j, k + 1), id(i + 1, j, k + 1), id(i + 1, j + 1, k + 1), id(i, j + 1, k + 1)].join(', '));
  }
  return ['*NODE, NSET=ALL', ...nodes, '*ELEMENT, TYPE=C3D8I, ELSET=SOLID', ...elements, '*NSET, NSET=HELD', ...held.map(String),
    '*MATERIAL, NAME=STEEL', '*ELASTIC', '210000000000, 0.3', '*DENSITY', '7850', '*SOLID SECTION, ELSET=SOLID, MATERIAL=STEEL',
    '*STEP', '*STATIC', '*BOUNDARY', 'HELD, 1, 3', '*DLOAD', 'SOLID, GRAV, 9.81, 0, 0, -1', '*NODE FILE', 'U', '*END STEP', ''].join('\n');
}

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1' || !ccx)('Tier 4 comparison with CalculiX', () => {
  it('records how a Kratos cantilever differs from CalculiX, and refuses what cannot be compared', async () => {
    const { root, invoke, studyOf, cantilever, solve, lastResult, close } = await liveProject('reference');
    try {
      const { study, state } = await cantilever({ conditionId: 'selfWeight', values: { modulus: 9.81, direction: [0, 0, -1] } }, 0.6);
      // The helper loads a face; a body's own weight belongs on the whole solid.
      state.assignments = state.assignments.map(a => a.conditionId === 'selfWeight' ? { ...a, smpPath: 'Solid' } : a);
      await invoke('study_set_settings', { studyId: study.id, caseSettings: state as unknown as Json });
      const runId = await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: true }) as Planned);
      // The box of the solved mesh.
      const vtk = await fs.readFile(path.resolve(root, await lastResult(study.id, runId)), 'latin1');
      const count = Number(/^POINTS (\d+)/m.exec(vtk)![1]);
      const numbers = vtk.slice(vtk.indexOf('\n', vtk.indexOf('\nPOINTS ') + 1) + 1).trim().split(/\s+/).slice(0, 3 * count).map(Number);
      const axis = (i: number) => numbers.filter((_, k) => k % 3 === i);
      const min = [0, 1, 2].map(i => Math.min(...axis(i))), max = [0, 1, 2].map(i => Math.max(...axis(i)));
      await fs.writeFile(path.join(root, 'beam.inp'), deck(min, max, [36, 8, 10]));
      await run(ccx!, ['beam'], { cwd: root });
      const args = { studyId: study.id, runId, referencePath: 'beam.frd', field: 'DISPLACEMENT', referenceField: 'DISP', unit: 'm', referenceUnit: 'm' };
      const reply = await invoke('run_compare_reference', args) as { summary: string; comparison: { peak: number; referencePeak: number; maxDifference: number; uncovered: number; compared: number } };
      console.info(reply.summary);
      const { comparison } = reply;
      expect(comparison.uncovered).toBe(0);
      const difference = (reply.comparison as unknown as { differenceFile: string }).differenceFile;
      expect(await fs.readFile(path.resolve(root, difference), 'latin1')).toContain('DISPLACEMENT_ABS');
      expect(Math.abs(comparison.peak / comparison.referencePeak - 1)).toBeLessThan(0.05);
      expect((await studyOf(study.id)).runs.find(r => r.id === runId)!.references).toHaveLength(1);
      expect(JSON.stringify((await invoke('run_review', { studyId: study.id, runId })))).toContain('does not say which result is right');
      await expect(invoke('run_compare_reference', { ...args, referenceUnit: 'mm' })).rejects.toThrow(/Convert one of them/);
      await expect(invoke('run_compare_reference', { ...args, referenceField: 'NT' })).rejects.toThrow(/no nodal field/);
      await fs.writeFile(path.join(root, 'short.inp'), deck(min, [min[0]! + (max[0]! - min[0]!) / 2, max[1]!, max[2]!], [18, 8, 10]));
      await run(ccx!, ['short'], { cwd: root });
      await expect(invoke('run_compare_reference', { ...args, referencePath: 'short.frd' })).rejects.toThrow(/do not overlap/);
    } finally {
      await close();
    }
  }, 600_000);
});
