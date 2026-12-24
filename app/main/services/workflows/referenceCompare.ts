/**
 * How a run differs from a result another program produced for the same
 * problem. The differences come from mesh mode's spatial comparison; this adds
 * the checks that must pass before any number is shown.
 */
import type { Reference } from "./contracts";

export interface ReferenceComparison {
  comparedAt: number; result: Reference; reference: Reference;
  field: string; referenceField: string; unit: string;
  compared: number; uncovered: number;
  maxDifference: number; rmsDifference: number;
  peak: number; referencePeak: number;
  /** The run mesh with the signed, absolute and relative difference fields, project-relative. */
  differenceFile?: string;
}

type Call = (tool: string, args: Record<string, unknown>) => Promise<unknown>;
const record = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Bounding boxes may differ by this share of the run mesh diagonal (curved boundaries meshed differently). */
const BOX_SLACK = 0.01;

export interface CompareInput {
  resultPath: string; referencePath: string; field: string; referenceField: string; unit: string; referenceUnit: string;
  /** Where to write the run mesh carrying the difference fields. */
  outputPath?: string;
}

export async function compareWithReference(call: Call, input: CompareInput): Promise<Omit<ReferenceComparison, "comparedAt" | "result" | "reference">> {
  if (!input.unit.trim() || !input.referenceUnit.trim()) throw new Error("State the unit of both fields; neither file records it.");
  if (input.unit.trim() !== input.referenceUnit.trim()) throw new Error(`The run is in ${input.unit} and the reference in ${input.referenceUnit}. Convert one of them first; nothing was compared.`);
  const describe = async (file: string, field: string, who: string) => {
    const info = await call("mesh__mesh_info", { path: file });
    const fields = record(info) && Array.isArray(info.fields) ? info.fields.filter(record) : [];
    const found = fields.find(f => f.kind === "Nodal" && f.variable === field);
    if (!found) throw new Error(`The ${who} has no nodal field "${field}". It has: ${fields.filter(f => f.kind === "Nodal").map(f => f.variable).join(", ") || "none"}.`);
    const bounds = (info as Record<string, any>).bounds;
    const corner = (end: string): number[] => Array.isArray(bounds?.[end]) ? bounds[end] : ["X", "Y", "Z"].map(axis => Number(bounds?.[`${end}${axis}`]));
    const min = corner("min"), max = corner("max");
    if (![...min, ...max].every(Number.isFinite)) throw new Error(`The extent of the ${who} could not be read.`);
    return { components: Number(found.components), peak: Math.max(Math.abs(Number(found.max?.value ?? 0)), Math.abs(Number(found.min?.value ?? 0))), min, max };
  };
  const run = await describe(input.resultPath, input.field, "run result");
  const other = await describe(input.referencePath, input.referenceField, "reference");
  if (run.components !== other.components) throw new Error(`"${input.field}" has ${run.components} component(s) and "${input.referenceField}" has ${other.components}; they are not the same quantity.`);
  const diagonal = Math.hypot(...run.max.map((v, i) => v - run.min[i]!));
  const apart = Math.max(...[0, 1, 2].flatMap(i => [Math.abs(run.min[i]! - other.min[i]!), Math.abs(run.max[i]! - other.max[i]!)]));
  if (apart > BOX_SLACK * diagonal) {
    const box = (m: { min: number[]; max: number[] }) => `[${m.min.map(v => v.toPrecision(3)).join(", ")}] to [${m.max.map(v => v.toPrecision(3)).join(", ")}]`;
    throw new Error(`The geometries do not overlap: the run mesh spans ${box(run)}, the reference ${box(other)}. Check the units of length and the position.`);
  }
  const reply = await call("mesh__mesh_compare", { pathA: input.resultPath, pathB: input.referencePath, variable: input.field, sourceVariable: input.referenceField, correspondence: "spatial", ...(input.outputPath ? { outputPath: input.outputPath } : {}) });
  const compared = record(reply) && record(reply.fieldComparison) ? reply.fieldComparison : undefined;
  if (!compared || !(Number(compared.compared) > 0)) throw new Error(record(reply) && typeof reply.message === "string" ? reply.message : "Nothing could be compared.");
  return {
    field: input.field, referenceField: input.referenceField, unit: input.unit.trim(),
    compared: Number(compared.compared), uncovered: Number(record(reply) ? reply.uncovered ?? 0 : 0),
    maxDifference: Number(compared.maxAbs), rmsDifference: Number(compared.rms),
    peak: run.peak, referencePeak: other.peak,
    ...(record(reply) && typeof reply.outputPath === "string" ? { differenceFile: reply.outputPath } : {}),
  };
}

/** One line for the run review. A difference is not evidence that either result is right. */
export function describeReference(c: ReferenceComparison): string {
  const percent = c.referencePeak ? ` (${(100 * c.maxDifference / c.referencePeak).toPrecision(2)} % of its peak)` : "";
  return `Compared with ${c.reference.path} (sha256 ${c.reference.revision.slice(0, 12)}): largest ${c.field} ${c.peak.toPrecision(4)} ${c.unit} here and ${c.referencePeak.toPrecision(4)} ${c.unit} there; largest difference at a point ${c.maxDifference.toPrecision(3)} ${c.unit}${percent}, over ${c.compared} points${c.uncovered ? `, ${c.uncovered} not covered` : ""}. A difference does not say which result is right.${c.differenceFile ? ` Difference fields: ${c.differenceFile}.` : ""}`;
}
