/**
 * A structural vibration that starts from a static result: the new study's mesh
 * carries the static displacements as NodalData, which the solver reads as the
 * starting state. The mesh is the same one, so no value is interpolated.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { parseMdpa } from "../../../../mesh-host/src/parser/mdpaParser";
import { parseVtk } from "../../../../mesh-host/src/parser/vtkLegacyParser";
import { writeFileAtomic } from "../atomicWrite";
import type { Study } from "./contracts";
import { fileRevision, reference, resolveReference } from "./project";

/** The mesh text with DISPLACEMENT_X/Y/Z NodalData appended, taken node by node from a result on the same mesh. */
export function startingMesh(meshText: string, resultText: string): string {
  const mesh = parseMdpa(meshText), result = parseVtk(resultText);
  if (/^\s*Begin NodalData DISPLACEMENT/m.test(meshText)) throw new Error("The study mesh already carries starting displacements.");
  const field = result.fields.find(f => f.variable === "DISPLACEMENT" && f.kind === "Nodal");
  if (!field || field.components !== 3) throw new Error("The result has no DISPLACEMENT field. Add it to the output of this study and solve again.");
  if (result.fields.some(f => f.variable === "ROTATION")) throw new Error("Rotations of beams and shells are not carried over, so this is only offered for solids.");
  if (result.nodeCount !== mesh.nodeCount) throw new Error("The result is not on the study mesh, so nothing is copied.");
  // The solver writes nodes in mesh order, at their original or their displaced positions.
  const at = new Map(Array.from(result.nodeIds, (id, i) => [id, i]));
  const span = Math.hypot(...[0, 1, 2].map(i => mesh.bounds.max[i]! - mesh.bounds.min[i]!)) || 1;
  const rows = new Float64Array(3 * mesh.nodeCount).fill(Number.NaN);
  field.ids.forEach((id, row) => rows.set(field.values.subarray(3 * row, 3 * row + 3), 3 * at.get(id)!));
  const matches = (moved: number) => {
    for (let n = 0; n < mesh.nodeCount; n++) for (let a = 0; a < 3; a++) if (!(Math.abs(result.coords[3 * n + a]! - mesh.coords[3 * n + a]! - moved * rows[3 * n + a]!) <= 1e-5 * span)) return false;
    return true;
  };
  if (!matches(0) && !matches(1)) throw new Error("The result's nodes do not match the study mesh, so nothing is copied.");
  const blocks = ["X", "Y", "Z"].map((axis, a) => `Begin NodalData DISPLACEMENT_${axis}\n${Array.from({ length: mesh.nodeCount }, (_, n) => `${mesh.nodeIds[n]} 0 ${rows[3 * n + a]}`).join("\n")}\nEnd NodalData\n`);
  return `${meshText.trimEnd()}\n${blocks.join("")}`;
}

/** Writes the starting mesh and points the new study at it. */
export async function attachStartingMesh(root: string, study: Study, resultFile: string): Promise<void> {
  if (!study.mesh || path.extname(study.mesh.path).toLowerCase() !== ".mdpa") throw new Error("The study needs an MDPA mesh.");
  const text = startingMesh(await fs.readFile(resolveReference(root, study.mesh), "utf8"), await fs.readFile(resultFile, "utf8"));
  const file = path.join(root, ".kkss", "sources", `${study.id}-start.mdpa`);
  await writeFileAtomic(file, text);
  const revision = await fileRevision(file);
  study.mesh = reference(root, file, revision);
  if (study.caseMeshRevision) study.caseMeshRevision = revision;
}
