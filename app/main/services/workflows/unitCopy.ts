/**
 * A check with a known answer: the same structural case restated in
 * millimetres, newtons, tonnes and seconds (stress in MPa) must give the same
 * physics. Displacements read 1000 times larger, stresses a million times
 * smaller, reactions unchanged.
 *
 * Pure. Only values whose units are known are converted; anything else is
 * refused by name, because a value left behind would be a silent factor.
 */
import type { Json, Quantity } from "./contracts";
import type { EffectReport, EffectRow } from "./knownEffect";

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** 12 digits, so 2.1e11 × 1e-6 reads 210000 and not 209999.99999999997. */
const times = (value: number, factor: number): number => Number((value * factor).toPrecision(15));

/** kg/m³ → t/mm³, Pa → MPa, m → mm. */
const MATERIAL: Record<string, number> = {
  DENSITY: 1e-12, YOUNG_MODULUS: 1e-6, POISSON_RATIO: 1, YIELD_STRESS: 1e-6,
  THICKNESS: 1e3, CROSS_AREA: 1e6, I22: 1e12, I33: 1e12, TORSIONAL_INERTIA: 1e12, TRUSS_PRESTRESS_PK2: 1e-6,
};

/** The factor for a load's modulus; a total force stays in newtons. */
function loadFactor(id: string, total: boolean): number | undefined {
  if (id === "pointLoad") return 1;
  if (id === "pointMoment" || id === "selfWeight") return 1e3;
  if (id === "lineLoad") return total ? 1 : 1e-3;
  if (id === "surfaceLoad") return total ? 1 : 1e-6;
  return undefined;
}

export function millimetreSettings(caseSettings: Json): { settings: Json; changes: string[] } {
  if (!record(caseSettings) || caseSettings.problemtypeId !== "structural") throw new Error("Restating in millimetres is only defined here for structural cases.");
  const settings = structuredClone(caseSettings) as Record<string, unknown>;
  const changes: string[] = [];
  const convert = (where: string, holder: Record<string, unknown>, key: string, factor: number) => {
    const before = holder[key];
    if (before === undefined || before === null) return;
    const scale = (v: unknown): number | null => {
      if (v === null) return null;
      if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${where}: ${key} is not a plain number, so it cannot be converted.`);
      return times(v, factor);
    };
    const after = Array.isArray(before) ? before.map(scale) : scale(before);
    holder[key] = after;
    if (factor !== 1) changes.push(`${where}: ${key} ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  };

  const problem = record(settings.values) && record(settings.values.problem) ? settings.values.problem : {};
  const solver = problem.solverType ?? "static";
  if (solver !== "static") throw new Error(`Restating a ${String(solver)} analysis in millimetres is not checked here.`);
  convert("solver", problem, "displacementAbsTol", 1e3);

  for (const material of (Array.isArray(settings.materials) ? settings.materials : []).filter(record)) {
    const values = record(material.values) ? material.values : {};
    for (const key of Object.keys(values)) {
      const factor = MATERIAL[key];
      if (factor === undefined) throw new Error(`Material on ${String(material.smpPath)}: the unit of ${key} is not known.`);
      convert(`material on ${String(material.smpPath)}`, values, key, factor);
    }
  }
  for (const a of (Array.isArray(settings.assignments) ? settings.assignments : []).filter(record)) {
    const id = String(a.conditionId), where = `${id} on ${String(a.smpPath)}`, values = record(a.values) ? a.values : {};
    if (id === "parts") continue;
    if (id === "displacement") convert(where, values, "value", 1e3);
    else if (id === "surfacePressure") convert(where, values, "value", 1e-6);
    else {
      const factor = loadFactor(id, values.loadMode === "total");
      if (factor === undefined) throw new Error(`${where}: it is not known how this converts.`);
      if (id === "selfWeight" && values.modulus === undefined) values.modulus = 9.81;
      convert(where, values, "modulus", factor);
    }
  }
  return { settings: settings as Json, changes };
}

/** Every node coordinate × 1000. Blocks that carry values are refused. */
export function millimetreMdpa(text: string): string {
  const lines = text.split("\n");
  let block = "", nodes = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    const begin = /^Begin\s+(\S+)/.exec(line);
    if (begin) {
      if (/Data$|^Table$/.test(begin[1]!)) throw new Error(`The mesh holds a ${begin[1]} block, whose values would also need converting.`);
      block = begin[1]!;
      continue;
    }
    if (/^End\b/.test(line)) { block = ""; continue; }
    if (!line || line.startsWith("//")) continue;
    if (block === "Properties") throw new Error("The mesh holds property values, which would also need converting.");
    if (block !== "Nodes") continue;
    const [id, ...xyz] = line.split(/\s+/);
    if (xyz.length !== 3 || !xyz.every(v => Number.isFinite(Number(v)))) throw new Error(`Unreadable node line ${i + 1}.`);
    lines[i] = `${id} ${xyz.map(v => times(Number(v), 1e3)).join(" ")}`;
    nodes++;
  }
  if (!nodes) throw new Error("The mesh has no nodes to convert.");
  return lines.join("\n");
}

/** How each field reads in the restated case. */
const READS: Record<string, number> = { DISPLACEMENT: 1e3, ROTATION: 1, REACTION: 1, REACTION_MOMENT: 1e3, VON_MISES_STRESS: 1e-6, RECOVERED_STRESS: 1e-6 };
const key = (q: Quantity) => [q.field, q.kind, q.component, q.region, q.reduction, q.time].join("|");

export function compareMillimetres(original: readonly Quantity[], restated: readonly Quantity[], tolerance = 1e-3): EffectReport {
  const after = new Map(restated.map(q => [key(q), q]));
  const largest = new Map<string, number>();
  for (const q of original) largest.set(q.field, Math.max(largest.get(q.field) ?? 0, Math.abs(q.value ?? 0)));
  const rows = original.map((q): EffectRow => {
    const quantity = `${q.reduction} ${q.field} ${q.component} on ${q.region} (t=${q.time}${q.unit ? `, ${q.unit}` : ""})`;
    const other = after.get(key(q)), factor = READS[q.field];
    const row = { quantity, original: q.value, doubled: other?.value ?? null };
    if (factor === undefined) return { ...row, status: "not-judged", detail: `How ${q.field} converts is not checked.` };
    if (!other) return { ...row, status: "not-judged", detail: "Save the same quantity on the restated run." };
    if (q.value === null || other.value === null) return { ...row, status: "not-judged", detail: "A value is missing." };
    const expected = q.value * factor;
    const pass = Math.abs(other.value - expected) <= tolerance * Math.max(Math.abs(expected), 1e-6 * factor * largest.get(q.field)!) + 1e-15;
    return { ...row, status: pass ? "consistent" : "inconsistent", detail: `expected ${expected}, got ${other.value}` };
  });
  const judged = rows.filter(r => r.status !== "not-judged");
  return {
    status: judged.some(r => r.status === "inconsistent") ? "inconsistent" : judged.length ? "consistent" : "not-assessed",
    rows, tolerance,
    note: "Consistent means the case gives the same physics in millimetres, not that either solve is correct. `doubled` holds the restated run's value.",
  };
}
