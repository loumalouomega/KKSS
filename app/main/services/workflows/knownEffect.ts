/**
 * Checks with a known answer: in a linear static case, doubling every load and
 * prescribed movement doubles displacements, reactions and stresses.
 *
 * Pure. A test that does not apply is refused with the reason. A pass means
 * the two solves are consistent with each other, never that either is right:
 * a wrong Young's modulus passes.
 */
import { isDeepStrictEqual } from "node:util";
import type { Json, Quantity } from "./contracts";

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Loads given as a modulus along a direction. */
const MODULUS_LOADS = new Set(["pointLoad", "pointMoment", "imaginaryPointLoad", "lineLoad", "surfaceLoad", "selfWeight"]);
/** Result fields that grow in proportion to the loads. Energies grow as the square. */
const PROPORTIONAL = /^(DISPLACEMENT|ROTATION|REACTION|REACTION_MOMENT|VON_MISES_STRESS|RECOVERED_STRESS|CAUCHY_STRESS\w*|PK2_STRESS\w*|GREEN_LAGRANGE_STRAIN\w*)$/;

export function doubleLoads(caseSettings: Json): { settings: Json; changes: string[] } {
  if (!record(caseSettings)) throw new Error("This study has no case settings.");
  if (caseSettings.problemtypeId !== "structural") throw new Error("Doubling the loads is only defined here for structural cases.");
  const values = record(caseSettings.values) ? caseSettings.values : {};
  const problem = record(values.problem) ? values.problem : {};
  if (problem.solverType !== "static" || problem.analysisType !== "linear") throw new Error("The case must be a linear static analysis: in a non-linear one, doubling the loads need not double anything.");
  const element = String(problem.elementBase ?? "");
  if (element && !/SmallDisplacement|Linear/.test(element)) throw new Error(`Element "${element}" allows large displacements, so the response is not proportional.`);
  const materials = Array.isArray(caseSettings.materials) ? caseSettings.materials : [];
  const nonlinear = materials.find(m => record(m) && !String(m.lawId).startsWith("linear_elastic"));
  if (record(nonlinear)) throw new Error(`Material law "${String(nonlinear.lawId)}" is not linear elastic.`);
  const settings = structuredClone(caseSettings) as Record<string, unknown>;
  const changes: string[] = [];
  const assignments = Array.isArray(settings.assignments) ? settings.assignments.filter(record) : [];
  const twice = (v: unknown, what: string): number => {
    if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${what} is not a plain number, so it cannot be doubled.`);
    return v * 2;
  };
  for (const a of assignments) {
    const id = String(a.conditionId), where = `${id} on ${String(a.smpPath)}`;
    const own = record(a.values) ? a.values : {};
    if (id === "parts") continue;
    if (id === "surfacePressure" || MODULUS_LOADS.has(id)) {
      const key = id === "surfacePressure" ? "value" : "modulus";
      if (own[key] === undefined || own[key] === 0) continue;
      const next = twice(own[key], `${where}: ${key}`);
      changes.push(`${where}: ${key} ${String(own[key])} → ${next}`);
      own[key] = next;
    } else if (id === "displacement") {
      const v = own.value;
      if (!Array.isArray(v) || v.every(x => x === 0 || x === null)) continue;
      const next = v.map(x => x === null ? null : twice(x, `${where}: value`));
      changes.push(`${where}: value ${JSON.stringify(v)} → ${JSON.stringify(next)}`);
      own.value = next;
    } else {
      throw new Error(`${where}: it is not known how this scales with the loads.`);
    }
  }
  if (!changes.length) throw new Error("The case has no load or prescribed movement to double.");
  return { settings: settings as Json, changes };
}

/** Whether `doubled` is exactly the doubled copy of `original`. */
export function isDoubledCopy(original: Json, doubled: Json): boolean {
  try { return isDeepStrictEqual(doubleLoads(original).settings, doubled); }
  catch { return false; }
}

export interface EffectRow {
  quantity: string;
  original: number | null;
  doubled: number | null;
  status: "consistent" | "inconsistent" | "not-judged";
  detail: string;
}
export interface EffectReport { status: "consistent" | "inconsistent" | "not-assessed"; rows: EffectRow[]; tolerance: number; note: string }

const identity = (q: Quantity) => [q.field, q.kind, q.component, q.region, q.reduction, q.unit, q.time].join("|");

export function compareDoubled(original: readonly Quantity[], doubled: readonly Quantity[], tolerance = 1e-3): EffectReport {
  const after = new Map(doubled.map(q => [identity(q), q]));
  const rows = original.map((q): EffectRow => {
    const quantity = `${q.reduction} ${q.field} ${q.component} on ${q.region} (t=${q.time}${q.unit ? `, ${q.unit}` : ""})`;
    const other = after.get(identity(q));
    const row = { quantity, original: q.value, doubled: other?.value ?? null };
    if (!PROPORTIONAL.test(q.field)) return { ...row, status: "not-judged", detail: `${q.field} does not grow in proportion to the loads.` };
    if (!other) return { ...row, status: "not-judged", detail: "Not evaluated on the doubled run." };
    if (q.value === null || other.value === null) return { ...row, status: "not-judged", detail: "A value is missing." };
    const expected = 2 * q.value;
    const error = Math.abs(other.value - expected);
    const pass = expected === 0 ? error <= 1e-12 : error <= tolerance * Math.abs(expected);
    return { ...row, status: pass ? "consistent" : "inconsistent", detail: `expected ${expected}, got ${other.value}` };
  });
  const judged = rows.filter(r => r.status !== "not-judged");
  return {
    status: judged.some(r => r.status === "inconsistent") ? "inconsistent" : judged.length ? "consistent" : "not-assessed",
    rows, tolerance,
    note: "Consistent means the two solves agree with proportionality, not that the result is correct: a wrong stiffness passes this test.",
  };
}
