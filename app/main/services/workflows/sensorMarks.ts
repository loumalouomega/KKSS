/** Shows suggested sensors on the mesh: a copy of it with a marker at each point and a SENSOR field holding its rank. */
import * as path from "node:path";
import { writeVtkLegacyTs } from "../../../../mesh-host/src/parser/writers/vtkLegacyWriter";
import type { MdpaModel } from "../../../../mesh-host/src/parser/types";
import { writeFileAtomic } from "../atomicWrite";
import type { Project } from "./contracts";

/** The succeeded runs of a study and of the variants made from it, or from its parent. */
export function groupRuns(project: Project, studyId: string): { studyId: string; runId: string }[] {
  const study = project.studies.find(s => s.id === studyId);
  if (!study) throw new Error("Study not found.");
  const parent = study.parentId ?? study.id;
  return project.studies.filter(s => s.id === parent || s.parentId === parent)
    .flatMap(s => s.runs.filter(r => r.state === "succeeded").map(r => ({ studyId: s.id, runId: r.id })));
}

/** Half the width of a marker, as a share of the model's size. */
const MARKER = 0.025;
const FACES = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]];
/** The same octahedron as four tetrahedra: a solid mesh hides its volume beside surface cells. */
const TETS = [[0, 2, 5, 4], [2, 1, 5, 4], [1, 3, 5, 4], [3, 0, 5, 4]];
const SOLID = new Set([10, 12, 13, 14, 24, 25, 26, 27, 29]);

export function markedModel(model: MdpaModel, nodes: readonly number[]): MdpaModel {
  const size = MARKER * (Math.hypot(...[0, 1, 2].map(i => model.bounds.max[i]! - model.bounds.min[i]!)) || 1);
  const base = model.nodeIds.reduce((a, b) => Math.max(a, b), 0);
  const element = model.blocks.reduce((a, b) => b.entityIds.reduce((x, y) => Math.max(x, y), a), 0);
  const solid = model.blocks.some(b => b.vtkCellType !== undefined && SOLID.has(b.vtkCellType));
  const shape = solid ? TETS : FACES;
  const ids = [...model.nodeIds], coords = [...model.coords], rank = new Array<number>(model.nodeCount).fill(0), connectivity: number[] = [];
  nodes.forEach((node, k) => {
    rank[node] = k + 1;
    const first = base + 1 + 6 * k;
    for (const [axis, side] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]] as const) {
      ids.push(base + 1 + ids.length - model.nodeCount);
      for (let i = 0; i < 3; i++) coords.push(model.coords[3 * node + i]! + (i === axis ? side * size : 0));
      rank.push(k + 1);
    }
    for (const face of shape) connectivity.push(...face.map(v => first + v));
  });
  const count = shape.length * nodes.length;
  return {
    ...model, nodeCount: ids.length, nodeIds: Int32Array.from(ids), coords: Float32Array.from(coords), subModelParts: [],
    blocks: [...model.blocks, { kind: "Elements", name: "SensorMarker", vtkCellType: solid ? 10 : 5, count, stride: shape[0]!.length, entityIds: Int32Array.from({ length: count }, (_, i) => element + 1 + i), connectivity: Int32Array.from(connectivity) }],
    fields: [{ kind: "Nodal", variable: "SENSOR", components: 1, ids: Int32Array.from(ids), values: Float64Array.from(rank) }],
  };
}

/** A camera that shows the whole model and leaves room for the Field panel on the right. */
export function framingCamera(model: Pick<MdpaModel, "bounds">) {
  const { min, max } = model.bounds;
  const centre = [0, 1, 2].map(i => (min[i]! + max[i]!) / 2);
  const radius = Math.hypot(...[0, 1, 2].map(i => max[i]! - min[i]!)) / 2 || 1;
  // Aimed a little to the right of the model, which is where the panel sits.
  const focalPoint = centre.map((c, i) => c + 0.55 * radius * [0.825, 0, -0.565][i]!);
  return { position: focalPoint.map((c, i) => c + radius * [2.6, 2.2, 3.8][i]!), focalPoint, viewUp: [0, 1, 0], parallelScale: radius };
}

export async function writeSensorMarks(root: string, model: MdpaModel, nodes: readonly number[], field: string): Promise<string> {
  const file = path.join(root, ".kkss", "sensors", `${field.replace(/[^\w-]+/g, "_")}-sensors.vtk`);
  await writeFileAtomic(file, writeVtkLegacyTs(markedModel(model, nodes)));
  // Opens coloured by rank; the viewer's own view file, so it fits the camera itself.
  await writeFileAtomic(file.replace(/\.vtk$/, ".kratosview.json"), JSON.stringify({ version: 1, layers: [], view: { bookmarks: [], fieldPanel: true, panes: [{ field: { selectedKey: "Nodal:SENSOR", modes: ["contour"] }, camera: framingCamera(model) }] } }, null, 2));
  return file;
}
