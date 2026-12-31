import { defaultCaseState } from '../../mesh-host/src/problemtype/api';
import { structural } from '../../mesh-host/src/problemtype/builtins/structural';

/** A unit cube of linear tetrahedra, n to a side, held at the bottom and with a loadable top. */
export function blockMdpa(n: number): string {
  const id = (i: number, j: number, k: number) => 1 + i + (n + 1) * (j + (n + 1) * k);
  const nodes: string[] = [], tets: number[][] = [], bottom: number[] = [], top: number[] = [], faces: number[][] = [];
  for (let k = 0; k <= n; k++) for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    nodes.push(`${id(i, j, k)} ${i / n} ${j / n} ${k / n}`);
    if (k === 0) bottom.push(id(i, j, k));
    if (k === n) top.push(id(i, j, k));
  }
  // Six tetrahedra around each cell's long diagonal.
  const steps = [[0, 1, 2], [1, 2, 0], [2, 0, 1], [0, 2, 1], [2, 1, 0], [1, 0, 2]];
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    steps.forEach((order, s) => {
      const at = [i, j, k], tet = [id(i, j, k)];
      for (const axis of order) { at[axis]!++; tet.push(id(at[0]!, at[1]!, at[2]!)); }
      if (s > 2) [tet[1], tet[2]] = [tet[2]!, tet[1]!];
      tets.push(tet);
    });
    if (k === n - 1) faces.push([id(i, j, n), id(i + 1, j, n), id(i + 1, j + 1, n)], [id(i, j, n), id(i + 1, j + 1, n), id(i, j + 1, n)]);
  }
  const range = (count: number) => Array.from({ length: count }, (_, i) => i + 1);
  const part = (name: string, points: number[], elements: number[], conditions: number[]) =>
    `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${points.join('\n')}\nEnd SubModelPartNodes\nBegin SubModelPartElements\n${elements.join('\n')}\nEnd SubModelPartElements\nBegin SubModelPartConditions\n${conditions.join('\n')}\nEnd SubModelPartConditions\nEnd SubModelPart\n`;
  return `Begin Properties 1\nEnd Properties\nBegin Nodes\n${nodes.join('\n')}\nEnd Nodes\n`
    + `Begin Elements Element3D4N\n${tets.map((t, i) => `${i + 1} 1 ${t.join(' ')}`).join('\n')}\nEnd Elements\n`
    + `Begin Conditions SurfaceCondition3D3N\n${faces.map((t, i) => `${i + 1} 1 ${t.join(' ')}`).join('\n')}\nEnd Conditions\n`
    + part('Block', range(nodes.length), range(tets.length), []) + part('Bottom', bottom, [], [])
    + part('Top', top, [], range(faces.length)) + part('Corner', [id(0, 0, 0)], [], []) + part('Side', [id(n, 0, 0)], [], []);
}

/** Pulled at the top with `tension`; the sides move freely. */
export function blockCase(tension: number) {
  const state = defaultCaseState(structural.decl);
  // One load step is enough for a linear case.
  Object.assign(state.values.problem!, { timeStep: 1, endTime: 1 });
  state.assignments = [
    { conditionId: 'parts', smpPath: 'Block', values: {} },
    { conditionId: 'displacement', smpPath: 'Bottom', values: { value: [null, null, 0], constrained: true } as never },
    { conditionId: 'displacement', smpPath: 'Corner', values: { value: [0, 0, null], constrained: true } as never },
    { conditionId: 'displacement', smpPath: 'Side', values: { value: [null, 0, null], constrained: true } as never },
    { conditionId: 'surfacePressure', smpPath: 'Top', values: { value: -tension } as never },
  ];
  state.materials = [{ smpPath: 'Block', lawId: 'linear_elastic_3d', values: { DENSITY: 7850, YOUNG_MODULUS: 210e9, POISSON_RATIO: 0.3 } }];
  return state;
}
