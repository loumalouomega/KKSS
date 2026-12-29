/**
 * What a load put on a mesh region would act on: the region's conditions (with
 * those of its sub-regions), coloured on a copy of the model's outer faces.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { extractSkinModel } from "../../../../mesh-host/src/parser/extractSkin";
import { parseMdpa } from "../../../../mesh-host/src/parser/mdpaParser";
import { writeVtkLegacyTs } from "../../../../mesh-host/src/parser/writers/vtkLegacyWriter";
import type { MdpaModel, SubModelPart } from "../../../../mesh-host/src/parser/types";
import { writeFileAtomic } from "../atomicWrite";
import type { AppTool } from "../chat/appTools";
import { framingCamera } from "./sensorMarks";
import { resolveReference, type ProjectStore } from "./project";

const NAME = "LOAD_FACES";

function findPart(parts: readonly SubModelPart[], wanted: string): SubModelPart | undefined {
  for (const part of parts) {
    if (part.path === wanted || part.name === wanted) return part;
    const child = findPart(part.children, wanted);
    if (child) return child;
  }
  return undefined;
}

const collect = (part: SubModelPart, key: "conditionIds" | "nodeIds" | "elementIds"): number[] => [...part[key], ...part.children.flatMap(c => collect(c, key))];
const cellKey = (nodes: ArrayLike<number>) => Array.from(nodes).sort((a, b) => a - b).join(",");

/** The model to show and how many of the region's conditions it lights; no model when it has none. */
export function highlightModel(model: MdpaModel, region: string): { model?: MdpaModel; conditions: number; lit: number; note: string } {
  const part = findPart(model.subModelParts, region);
  if (!part) throw new Error(`The mesh has no region "${region}".`);
  const conditions = new Set(collect(part, "conditionIds"));
  if (!conditions.size) {
    const nodes = new Set(collect(part, "nodeIds")).size, elements = new Set(collect(part, "elementIds")).size;
    return { conditions: 0, lit: 0, note: `"${region}" has no conditions${elements ? `, only ${elements} elements` : `, only ${nodes} nodes`}, so a face or line load on it would act on nothing and nothing is highlighted.${nodes && !elements ? " A point load or a support on nodes still works." : ""}` };
  }
  const wanted = new Set<string>();
  for (const block of model.blocks) {
    if (block.kind !== "Conditions") continue;
    for (let c = 0; c < block.count; c++) if (conditions.has(block.entityIds[c]!)) wanted.add(cellKey(block.connectivity.subarray(c * block.stride, (c + 1) * block.stride)));
  }
  // A solid is drawn by its outer faces; a flat or line model by its own cells.
  const skin = extractSkinModel({ ...model, blocks: model.blocks.filter(b => b.kind === "Elements") }).model;
  const surface = skin.blocks.length ? skin.blocks : model.blocks.filter(b => b.kind === "Elements");
  const blocks: MdpaModel["blocks"] = [], ids: number[] = [], values: number[] = [], lit = new Set<string>();
  let next = 1;
  const add = (block: MdpaModel["blocks"][number], keep: (key: string) => number | undefined) => {
    const connectivity: number[] = [], entityIds: number[] = [];
    for (let c = 0; c < block.count; c++) {
      const nodes = block.connectivity.subarray(c * block.stride, (c + 1) * block.stride);
      const value = keep(cellKey(nodes));
      if (value === undefined) continue;
      connectivity.push(...nodes);
      entityIds.push(next);
      ids.push(next++);
      values.push(value);
    }
    if (entityIds.length) blocks.push({ ...block, kind: "Elements", count: entityIds.length, entityIds: Int32Array.from(entityIds), connectivity: Int32Array.from(connectivity) });
  };
  for (const block of surface) add(block, key => { if (wanted.has(key)) { lit.add(key); return 1; } return 0; });
  // Conditions that are no outer face of an element (edges of a 2D model, inner faces) are added on their own.
  for (const block of model.blocks) if (block.kind === "Conditions") add(block, key => wanted.has(key) && !lit.has(key) ? (lit.add(key), 1) : undefined);
  // Only the nodes those cells use; the inner ones would show as stray points.
  const used = new Set(blocks.flatMap(b => Array.from(b.connectivity)));
  const kept = Array.from(model.nodeIds.subarray(0, model.nodeCount), (id, i) => i).filter(i => used.has(model.nodeIds[i]!));
  return {
    model: { ...model, nodeCount: kept.length, nodeIds: Int32Array.from(kept, i => model.nodeIds[i]!), coords: Float32Array.from(kept.flatMap(i => Array.from(model.coords.subarray(3 * i, 3 * i + 3)))), blocks, subModelParts: [], fields: [{ kind: "Elemental", variable: NAME, components: 1, ids: Int32Array.from(ids), values: Float64Array.from(values) }] },
    conditions: conditions.size, lit: lit.size,
    note: `A load on "${region}" would act on ${lit.size} face${lit.size === 1 ? "" : "s or lines"} (${conditions.size} conditions), coloured in the mesh view.`,
  };
}

/** The framing camera, swung round to the side the highlighted faces are on. */
export function facingCamera(model: MdpaModel) {
  const camera = framingCamera(model);
  const at = new Map(Array.from(model.nodeIds, (id, i) => [id, i]));
  const sum = [0, 0, 0];
  let count = 0, first = 0;
  for (const block of model.blocks) {
    for (let c = 0; c < block.count; c++) {
      if (model.fields[0]!.values[first + c] !== 1) continue;
      for (let k = 0; k < block.stride; k++) for (let a = 0; a < 3; a++) sum[a]! += model.coords[3 * at.get(block.connectivity[c * block.stride + k]!)! + a]!;
      count += block.stride;
    }
    first += block.count;
  }
  const centre = [0, 1, 2].map(a => (model.bounds.min[a]! + model.bounds.max[a]!) / 2);
  const towards = [0, 1, 2].map(a => count ? sum[a]! / count - centre[a]! : 0);
  const length = Math.hypot(...towards);
  if (length < 1e-9 * camera.parallelScale) return camera;
  // Mostly head-on, tilted so that the shape still reads in depth.
  const direction = towards.map((v, a) => v / length + [0.45, 0.55, 0.7][a]!);
  const scale = Math.hypot(...camera.position.map((v, a) => v - camera.focalPoint[a]!)) / (Math.hypot(...direction) || 1);
  const right = [direction[2]!, 0, -direction[0]!].map(v => v / (Math.hypot(direction[2]!, direction[0]!) || 1));
  const focalPoint = centre.map((v, a) => v + 0.55 * camera.parallelScale * right[a]!);
  return { ...camera, focalPoint, position: focalPoint.map((v, a) => v + scale * direction[a]!) };
}

export async function highlightLoad(store: ProjectStore, open: (file: string) => Promise<void>, args: Record<string, unknown>) {
  const study = (await store.read())?.studies.find(s => s.id === args.studyId);
  if (!study) throw new Error("Study not found.");
  if (!study.mesh || path.extname(study.mesh.path).toLowerCase() !== ".mdpa") throw new Error("The study needs an MDPA mesh.");
  const region = String(args.region ?? "").trim();
  const out = highlightModel(parseMdpa(await fs.readFile(resolveReference(store.root, study.mesh), "utf8")), region);
  if (out.model) {
    const file = path.join(store.root, ".kkss", "highlight", `${region.replace(/[^\w-]+/g, "_")}.vtk`);
    await writeFileAtomic(file, writeVtkLegacyTs(out.model));
    await writeFileAtomic(file.replace(/\.vtk$/, ".kratosview.json"), JSON.stringify({ version: 1, layers: [], view: { bookmarks: [], fieldPanel: true, panes: [{ field: { selectedKey: `Elemental:${NAME}`, modes: ["contour"], rangeOverride: [0, 1] }, camera: facingCamera(out.model) }] } }, null, 2));
    await open(file);
    return { highlight: true, region, conditions: out.conditions, lit: out.lit, opened: file, summary: out.note };
  }
  return { highlight: true, region, conditions: 0, lit: 0, summary: out.note };
}

export function loadHighlightTools(store: () => ProjectStore, open: (file: string) => Promise<void>): AppTool[] {
  return [{
    name: "app__study_highlight_load",
    description: "Show what a load put on a mesh region of a study would act on: the region's conditions, with those of its sub-regions, coloured on a copy of the mesh opened in Post-Processing. A region with only nodes or elements highlights nothing and says why. Changes nothing in the study.",
    inputSchema: { type: "object", additionalProperties: false, required: ["studyId", "region"], properties: { studyId: { type: "string" }, region: { type: "string" } } },
    invoke: args => highlightLoad(store(), open, args),
  }];
}
