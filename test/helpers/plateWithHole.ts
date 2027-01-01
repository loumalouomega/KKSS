import { defaultCaseState } from '../../mesh-host/src/problemtype/api';
import { structural } from '../../mesh-host/src/problemtype/builtins/structural';

/** A quarter of a square plate, 1 thick and 5 half wide, with a hole of radius 1: one layer of hexahedra. */
export function plateMdpa(across = 8, outwards = 8): string {
  const ring = (across + 1) * (outwards + 1), id = (i: number, j: number, k: number) => 1 + i + (across + 1) * j + ring * k;
  const nodes: string[] = [], cells: number[][] = [], faces: number[][] = [], on: Record<string, number[]> = { OnX: [], OnY: [], Bottom: [] };
  for (let k = 0; k <= 1; k++) for (let j = 0; j <= outwards; j++) for (let i = 0; i <= across; i++) {
    const a = (Math.PI / 2) * (i / across), edge = 5 / Math.max(Math.cos(a), Math.sin(a)), r = 1 + (edge - 1) * (j / outwards) ** 1.5, n = id(i, j, k);
    nodes.push(`${n} ${i === across ? 0 : r * Math.cos(a)} ${i === 0 ? 0 : r * Math.sin(a)} ${k}`);
    if (i === 0) on.OnX!.push(n);
    if (i === across) on.OnY!.push(n);
    if (k === 0) on.Bottom!.push(n);
  }
  for (let j = 0; j < outwards; j++) for (let i = 0; i < across; i++) {
    const low = [id(i, j, 0), id(i, j + 1, 0), id(i + 1, j + 1, 0), id(i + 1, j, 0)];
    cells.push([...low, ...low.map(n => n + ring)]);
    if (j === outwards - 1 && i < across / 2) faces.push([low[1]!, low[2]!, low[2]! + ring, low[1]! + ring]);
  }
  const range = (count: number) => Array.from({ length: count }, (_, i) => i + 1);
  const part = (name: string, points: number[], elements: number[], conditions: number[]) =>
    `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${points.join('\n')}\nEnd SubModelPartNodes\nBegin SubModelPartElements\n${elements.join('\n')}\nEnd SubModelPartElements\nBegin SubModelPartConditions\n${conditions.join('\n')}\nEnd SubModelPartConditions\nEnd SubModelPart\n`;
  return `Begin Properties 0\nEnd Properties\nBegin Nodes\n${nodes.join('\n')}\nEnd Nodes\n`
    + `Begin Elements Element3D8N\n${cells.map((c, i) => `${i + 1} 0 ${c.join(' ')}`).join('\n')}\nEnd Elements\n`
    + `Begin Conditions SurfaceCondition3D4N\n${faces.map((f, i) => `${i + 1} 0 ${f.join(' ')}`).join('\n')}\nEnd Conditions\n`
    + part('Plate', range(nodes.length), range(cells.length), []) + Object.entries(on).map(([name, points]) => part(name, points, [], [])).join('')
    + part('Pulled', [...new Set(faces.flat())], [], range(faces.length));
}

/** Pulled along x with 10 MPa on its far edge. */
export function plateCase() {
  const state = defaultCaseState(structural.decl);
  Object.assign(state.values.problem!, { timeStep: 1, endTime: 1 });
  const held = (smpPath: string, value: (number | null)[]) => ({ conditionId: 'displacement', smpPath, values: { value, constrained: true } as never });
  state.assignments = [
    { conditionId: 'parts', smpPath: 'Plate', values: {} },
    held('OnX', [null, 0, null]), held('OnY', [0, null, null]), held('Bottom', [null, null, 0]),
    { conditionId: 'surfacePressure', smpPath: 'Pulled', values: { value: -10e6 } as never },
  ];
  state.materials = [{ smpPath: 'Plate', lawId: 'linear_elastic_3d', values: { DENSITY: 7850, YOUNG_MODULUS: 210e9, POISSON_RATIO: 0.3 } }];
  return state;
}
