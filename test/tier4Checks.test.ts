// Opt-in live acceptance for the known-answer checks and the field rebuild.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { liveProject, type Planned } from './helpers/liveProject';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 checks with a known answer', () => {
  it('agrees with a turned and a mirrored copy, and rebuilds a left-out run from sensor readings', async () => {
    const { root, invoke, solve, lastResult, measure, cantilever, close } = await liveProject('checks');
    try {
      const { study, runId } = await cantilever({ conditionId: 'surfacePressure', values: { value: 100_000 } });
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
      await solve(sweep);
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
      await close();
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
