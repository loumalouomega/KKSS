/**
 * Two runs side by side under one colour range: a copy of each run's result at
 * one step, holding one field converted to one unit, with the same pinned range.
 * A step or unit that does not match is refused, never filled with zero.
 */
import * as path from "node:path";
import { groupVtkFiles, fileFor } from "../../../../mesh-host/src/parser/vtkFileGroup";
import { writeVtkLegacyTs } from "../../../../mesh-host/src/parser/writers/vtkLegacyWriter";
import { parseVtkFile } from "../../../../mesh-host/src/parser/vtkLegacyParser";
import type { MdpaModel } from "../../../../mesh-host/src/parser/types";
import type { Evidence } from "./contracts";
import { UNITS } from "../../../shared/units";
import { writeFileAtomic } from "../atomicWrite";
import type { AppTool } from "../chat/appTools";
import { framingCamera } from "./sensorMarks";
import { loadShare, loadShareNote } from "./loadRamp";
import { fileRevision, resolveReference, type ProjectStore } from "./project";

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The result file of each step of the main model part. */
export function stepFiles(files: readonly string[]): Map<string, string> {
  const byName = new Map(files.map(f => [path.basename(f), f]));
  const groups = groupVtkFiles([...byName.keys()]).sort((a, b) => a.rootPrefix.length - b.rootPrefix.length);
  const group = groups[0];
  if (!group) return new Map(files.length === 1 ? [["", files[0]!]] : []);
  return new Map(group.steps.flatMap(step => {
    const name = fileFor(group, group.rootPrefix, group.ranks[0]!, step);
    return name ? [[step, byName.get(name)!] as [string, string]] : [];
  }));
}

/** The step each run is read at: the user's pair, one shared label, or the last one when both runs saved the same steps. */
export function matchSteps(a: readonly string[], b: readonly string[], wanted?: readonly string[]): [string, string] {
  const list = (s: readonly string[]) => s.join(", ") || "none";
  if (wanted?.length) {
    const pair: [string, string] = [wanted[0]!, wanted[wanted.length - 1]!];
    for (const [i, have] of [a, b].entries()) if (!have.includes(pair[i]!)) throw new Error(`Run ${i + 1} has no step ${pair[i]}. It saved: ${list(have)}.`);
    return pair;
  }
  if (a.join() !== b.join()) throw new Error(`The runs saved different steps, so say which to compare. Run 1: ${list(a)}. Run 2: ${list(b)}.`);
  const last = a.at(-1);
  if (last === undefined) throw new Error("The runs saved no result step.");
  return [last, last];
}

/** Factor from the unit a run stores its values in to the one shown. */
export function unitFactor(from: string, to: string): number {
  const a = UNITS[from], b = UNITS[to];
  if (!a || !b) throw new Error(`Unknown unit "${a ? to : from}". Known units: ${Object.keys(UNITS).join(", ")}.`);
  if (a.dimension !== b.dimension) throw new Error(`${from} is a ${a.dimension} and ${to} is a ${b.dimension}; they cannot be compared.`);
  return a.factor / b.factor;
}

/** One value per node, converted; a node without a value refuses the comparison. */
export function fieldValues(model: MdpaModel, field: string, component: string, factor: number): Float64Array {
  const data = model.fields.find(f => f.variable === field && f.kind === "Nodal");
  if (!data) throw new Error(`There is no nodal ${field}. Available: ${model.fields.filter(f => f.kind === "Nodal").map(f => f.variable).join(", ") || "none"}.`);
  const axis = ["x", "y", "z"].indexOf(component);
  if (component !== "magnitude" && axis < 0) throw new Error("component must be x, y, z or magnitude.");
  if (axis >= data.components) throw new Error(`${field} has no ${component} component.`);
  const values = new Float64Array(model.nodeCount).fill(Number.NaN);
  const at = new Map(Array.from(model.nodeIds, (id, i) => [id, i]));
  data.ids.forEach((id, row) => {
    const v = data.values.subarray(row * data.components, (row + 1) * data.components);
    values[at.get(id)!] = factor * (data.components === 1 ? v[0]! : axis >= 0 ? v[axis]! : Math.hypot(...v));
  });
  const missing = values.reduce((n, v) => n + (Number.isFinite(v) ? 0 : 1), 0);
  if (missing) throw new Error(`${field} has no value at ${missing} of ${model.nodeCount} nodes; they are not filled in.`);
  return values;
}

/** The recorded monitor samples of a run: they live in its monitor file, not in the project. */
export type ConvergenceOf = (studyId: string, runId: string) => Promise<Evidence["convergence"]["samples"]>;

export interface CompareDeps {
  openPair?(left: string, right: string): Promise<void>;
}

export async function compareScale(store: ProjectStore, deps: CompareDeps, args: Record<string, unknown>, convergenceOf?: ConvergenceOf) {
  const project = await store.read();
  if (!project) throw new Error("No project studies.");
  const runs = Array.isArray(args.runs) ? args.runs.filter(object) : [];
  if (runs.length !== 2) throw new Error("Choose exactly two runs.");
  const field = String(args.field ?? ""), component = String(args.component ?? "magnitude").toLowerCase();
  const unit = args.unit ? String(args.unit) : undefined;
  if (runs.some(r => !!r.unit !== !!unit)) throw new Error("Give the unit to show and the unit each run stores, or no units at all.");
  const sides = await Promise.all(runs.map(async w => {
    const study = project.studies.find(s => s.id === w.studyId), run = study?.runs.find(r => r.id === w.runId);
    if (!study || !run || run.state !== "succeeded") throw new Error("Choose succeeded runs only.");
    const share = loadShare(run.settings, await convergenceOf?.(study.id, run.id));
    if (share !== undefined) throw new Error(`Run of ${study.name}: ${loadShareNote(share)}`);
    const artifacts = run.artifacts.filter(a => a.role === "result" && a.ownerId === run.id && a.reference.path.toLowerCase().endsWith(".vtk"));
    return { study, run, artifacts, steps: stepFiles(artifacts.map(a => resolveReference(store.root, a.reference))), stored: w.unit ? String(w.unit) : undefined };
  }));
  const steps = matchSteps([...sides[0]!.steps.keys()], [...sides[1]!.steps.keys()], Array.isArray(args.steps) ? args.steps.map(String) : undefined);
  const name = [field, component === "magnitude" ? "" : component, unit ?? ""].filter(Boolean).join("_").replace(/[^\w-]+/g, "_");
  const read = await Promise.all(sides.map(async (side, i) => {
    const file = side.steps.get(steps[i]!)!;
    const artifact = side.artifacts.find(a => resolveReference(store.root, a.reference) === file)!;
    if (await fileRevision(file) !== artifact.reference.revision) throw new Error(`Refused: ${path.basename(file)} has changed since the run.`);
    const factor = unit ? unitFactor(side.stored!, unit) : 1;
    const model = await parseVtkFile(file);
    return { side, file, factor, model, values: fieldValues(model, field, component, factor) };
  }));
  let min = Infinity, max = -Infinity;
  for (const r of read) for (const v of r.values) { if (v < min) min = v; if (v > max) max = v; }
  if (!(max > min)) max = min + (Math.abs(min) || 1) * 1e-9;
  const written = await Promise.all(read.map(async (r, i) => {
    const out = path.join(store.root, ".kkss", "compare", `${i + 1}-${name}.vtk`);
    const shown: MdpaModel = { ...r.model, fields: [{ kind: "Nodal", variable: name, components: 1, ids: r.model.nodeIds, values: r.values }] };
    await writeFileAtomic(out, writeVtkLegacyTs(shown));
    await writeFileAtomic(out.replace(/\.vtk$/, ".kratosview.json"), JSON.stringify({ version: 1, layers: [], view: { bookmarks: [], fieldPanel: true, panes: [{ field: { selectedKey: `Nodal:${name}`, modes: ["contour"], rangeOverride: [min, max] }, camera: framingCamera(r.model) }] } }, null, 2));
    return out;
  }));
  await deps.openPair?.(written[0]!, written[1]!);
  const rows = read.map((r, i) => {
    let low = Infinity, high = -Infinity;
    for (const v of r.values) { if (v < low) low = v; if (v > high) high = v; }
    return { study: r.side.study.name, runId: r.side.run.id, step: steps[i]!, source: path.basename(r.file), copy: written[i]!, factor: r.factor, storedUnit: r.side.stored, min: low, max: high };
  });
  const show = (v: number) => v.toPrecision(5);
  return {
    comparison: true, field, component, unit, range: [min, max], runs: rows,
    summary: [`${field} ${component}${unit ? ` in ${unit}` : ""}: both views use the range ${show(min)} to ${show(max)}.`,
      ...rows.map((r, i) => `${i === 0 ? "Left" : "Right"}: ${r.study}, ${r.step ? `step ${r.step}` : "its one result"}, ${show(r.min)} to ${show(r.max)}${r.storedUnit ? ` (stored in ${r.storedUnit}, multiplied by ${r.factor})` : ""}.`),
      ...(unit ? [] : ["No units were given, so the stored values are compared as they are."])].join("\n"),
  };
}

export function compareScaleTools(store: () => ProjectStore, deps: CompareDeps, convergenceOf: ConvergenceOf): AppTool[] {
  const str = { type: "string" };
  return [{
    name: "app__run_compare_scale",
    description: "Show one field of two succeeded runs side by side with the same colour range: writes a converted copy of each result under .kkss/compare and opens both in Post-Processing. unit is the unit to show and runs[].unit the unit each run stores (give all or none). steps gives the result step of each run; it is required when the two runs saved different steps. Missing steps, unknown or incompatible units and nodes without a value are refused.",
    inputSchema: { type: "object", additionalProperties: false, required: ["runs", "field"], properties: {
      runs: { type: "array", minItems: 2, maxItems: 2, items: { type: "object", additionalProperties: false, required: ["studyId", "runId"], properties: { studyId: str, runId: str, unit: str } } },
      field: str, component: str, unit: str, steps: { type: "array", items: str },
    } },
    invoke: args => compareScale(store(), deps, args, convergenceOf),
  }];
}
