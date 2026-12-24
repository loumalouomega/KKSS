import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { readPreflightMesh } from '../app/main/services/workflows/preflightMesh';
import { runPreflight, shapeFindings } from '../app/main/services/workflows/preflight';

const POINTS = '0 0 0\n1 0 0\n0 1 0\n0 0 1';
const vtk = (cell: string) => `# vtk DataFile Version 3.0\nt\nASCII\nDATASET UNSTRUCTURED_GRID\nPOINTS 4 float\n${POINTS}\nCELLS 1 5\n4 ${cell}\nCELL_TYPES 1\n10\n`;

async function checked(name: string, text: string) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'shape-'));
  const file = path.join(directory, name);
  await fs.writeFile(file, text);
  const mesh = await readPreflightMesh(file);
  await fs.rm(directory, { recursive: true });
  return { mesh, report: runPreflight({ caseSettings: {}, ...mesh }) };
}

describe('shape check of meshes that are not MDPA', () => {
  it('flags an inside-out tetrahedron in a VTK mesh and stays incomplete', async () => {
    const good = await checked('a.vtk', vtk('0 1 2 3'));
    expect(good.report.findings.filter(f => f.check === 'mesh-shape' && /inside out/.test(f.message))).toEqual([]);
    const bad = await checked('a.vtk', vtk('0 2 1 3'));
    expect(bad.report.findings.map(f => f.message)).toContain('1 of 1 tetrahedra are inside out (negative volume).');
    expect(bad.report.status).toBe('incomplete');
    expect(bad.report.incomplete.find(i => i.check === 'mesh')?.reason).toContain('a.vtk is not an MDPA mesh');
    expect(shapeFindings(bad.mesh.shapeGeometry!, false).broken).toHaveLength(1);
  });

  it('flags a badly skewed STL triangle', async () => {
    const facet = 'facet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0.5 0.01 0\nendloop\nendfacet\n';
    const { report } = await checked('s.stl', `solid s\n${facet}endsolid s\n`);
    expect(report.findings.map(f => f.message).join(' ')).toMatch(/badly skewed/);
  });

  it('names a file it cannot check', async () => {
    const { report } = await checked('broken.vtu', 'not xml');
    expect(report.status).toBe('incomplete');
    expect(report.incomplete.find(i => i.check === 'mesh')?.reason).toContain('Cannot check broken.vtu');
    expect((await checked('m.msh', 'x')).report.incomplete[0]?.reason).toContain('m.msh');
  });
});
