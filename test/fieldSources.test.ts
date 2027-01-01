import { describe, expect, it } from 'vitest';
import * as path from 'node:path';
import { sourcePath, withFullSourcePaths } from '../app/main/services/workflows/fieldSources';

describe('a condition that reads an earlier result', () => {
  it('names the file from the case folder of a run, and is readable from any other folder', () => {
    const root = path.resolve('/projects/beam'), file = path.join(root, '.kkss', 'runs', 'r1', 'solve', 'vtk_output', 'a.vtk');
    expect(sourcePath(root, file)).toBe('../../r1/solve/vtk_output/a.vtk');
    const settings = { assignments: [{ conditionId: 'displacement', values: { value: { fieldSource: { file: sourcePath(root, file), field: 'DISPLACEMENT' } }, constrained: true } }], file: '../../kept' };
    const full = withFullSourcePaths(root, settings);
    expect(full.assignments[0]!.values.value.fieldSource).toEqual({ file, field: 'DISPLACEMENT' });
    expect(full.file).toBe('../../kept');
    expect(settings.assignments[0]!.values.value.fieldSource.file).toBe('../../r1/solve/vtk_output/a.vtk');
    expect(withFullSourcePaths(root, full)).toEqual(full);
  });
});
