/** Elements of a VTK or STL mesh, so the shape check can read meshes that are not MDPA. */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { parseStl } from '../../../../mesh-host/src/parser/stlParser';
import { parseVtk, parseVtkLegacyBinary } from '../../../../mesh-host/src/parser/vtkLegacyParser';
import { parseVtkXml } from '../../../../mesh-host/src/parser/vtkXmlParser';
import type { MdpaModel } from '../../../../mesh-host/src/parser/types';
import type { MdpaGeometry } from './preflight';

export const SHAPE_EXTENSIONS = ['.vtk', '.vtu', '.stl'];
const MAX_BYTES = 32 * 1024 * 1024;

type Element = MdpaGeometry['elements'][number];
/** VTK cell types: linear first, then the quadratic form sharing its corners. */
const VOLUME: Record<number, Omit<Element, 'id' | 'nodes'>> = {
  10: { tet: true }, 24: { tet: true, quadratic: true, corners: 4, edgeNodes: 6 },
  12: { shape: 'hex', corners: 8 }, 25: { shape: 'hex', corners: 8, edgeNodes: 12 }, 29: { shape: 'hex', corners: 8, edgeNodes: 12 },
  13: { shape: 'wedge', corners: 6 }, 26: { shape: 'wedge', corners: 6, edgeNodes: 9 },
  14: { shape: 'pyramid', corners: 5 }, 27: { shape: 'pyramid', corners: 5, edgeNodes: 8 },
};
const SURFACE: Record<number, Omit<Element, 'id' | 'nodes'>> = {
  5: { shape: 'face', corners: 3 }, 22: { shape: 'face', corners: 3, edgeNodes: 3 },
  9: { shape: 'face', corners: 4 }, 23: { shape: 'face', corners: 4, edgeNodes: 4 }, 28: { shape: 'face', corners: 4, edgeNodes: 4 },
};

export function shapeGeometryOf(model: MdpaModel): MdpaGeometry {
  const nodes: MdpaGeometry['nodes'] = new Map();
  model.nodeIds.forEach((id, i) => nodes.set(id, [model.coords[3 * i]!, model.coords[3 * i + 1]!, model.coords[3 * i + 2]!]));
  // Surface cells beside solid ones are boundary faces, not shell elements.
  const solid = model.blocks.some(b => b.vtkCellType !== undefined && b.vtkCellType in VOLUME);
  const table = solid ? VOLUME : SURFACE;
  const elements: Element[] = [];
  for (const block of model.blocks) {
    const shape = block.vtkCellType === undefined ? undefined : table[block.vtkCellType];
    if (!shape) continue;
    for (let i = 0; i < block.count; i++)
      elements.push({ id: block.entityIds[i]!, nodes: Array.from(block.connectivity.subarray(i * block.stride, (i + 1) * block.stride)), ...shape });
  }
  return { nodes, elements, conditions: [], regions: new Map() };
}

export async function readShapeGeometry(file: string): Promise<MdpaGeometry> {
  if ((await fs.stat(file)).size > MAX_BYTES) throw new Error(`it is larger than ${MAX_BYTES / 1024 / 1024} MB`);
  const data = await fs.readFile(file);
  const extension = path.extname(file).toLowerCase();
  const model = extension === '.stl' ? parseStl(data)
    : extension === '.vtu' ? parseVtkXml(data)
    : /^BINARY\s*$/m.test(data.subarray(0, 1024).toString('latin1')) ? parseVtkLegacyBinary(data) : parseVtk(data.toString('utf8'));
  const geometry = shapeGeometryOf(model);
  if (!geometry.elements.length) throw new Error('it holds no solid or surface elements');
  return geometry;
}
