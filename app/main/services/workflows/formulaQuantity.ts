/**
 * A formula over a run's result fields with its units checked: a field or
 * constant takes part in the check only when its unit is stated, values are
 * converted to SI, and adding different kinds is refused. A saved formula is
 * evaluated again on a later run of the study.
 */
import * as fs from "node:fs/promises";
import { valueMaps } from "../../../../mesh-host/src/parser/fieldCalc";
import { parseSizeExpr, type ExprNode } from "../../../../mesh-host/src/parser/sizeExpr";
import { parseVtk } from "../../../../mesh-host/src/parser/vtkLegacyParser";
import type { MdpaModel } from "../../../../mesh-host/src/parser/types";
import { isTemperature, normalizeUnit, UNITS } from "../../../shared/units";
import type { AppTool } from "../chat/appTools";
import type { SavedFormula, Study } from "./contracts";
import { resolveReference, type ProjectStore } from "./project";

/** Powers of metre, kilogram, second and kelvin. */
type Dimension = [number, number, number, number];
const DIMENSION: Record<string, Dimension> = {
  dimensionless: [0, 0, 0, 0], length: [1, 0, 0, 0], area: [2, 0, 0, 0], volume: [3, 0, 0, 0], mass: [0, 1, 0, 0], time: [0, 0, 1, 0],
  velocity: [1, 0, -1, 0], force: [1, 1, -2, 0], pressure: [-1, 1, -2, 0], density: [-3, 1, 0, 0], energy: [2, 1, -2, 0], power: [2, 1, -3, 0], temperature: [0, 0, 0, 1],
};
const SI: Record<string, string> = { dimensionless: "1", length: "m", area: "m^2", volume: "m^3", mass: "kg", time: "s", velocity: "m/s", force: "N", pressure: "Pa", density: "kg/m^3", energy: "J", power: "W", temperature: "K" };

function describe(d: Dimension): string {
  const known = Object.keys(DIMENSION).find(name => DIMENSION[name]!.every((v, i) => Math.abs(v - d[i]!) < 1e-9));
  if (known) return SI[known]!;
  return ["m", "kg", "s", "K"].map((u, i) => d[i] ? d[i] === 1 ? u : `${u}^${d[i]}` : "").filter(Boolean).join("*") || "1";
}

export function unitOf(text: string): { factor: number; dimension: Dimension } {
  const unit = normalizeUnit(text);
  if (isTemperature(unit)) {
    if (unit !== "K") throw new Error(`Give temperatures in K: ${text} has an offset that a formula cannot carry.`);
    return { factor: 1, dimension: DIMENSION.temperature! };
  }
  if (!Object.prototype.hasOwnProperty.call(UNITS, unit)) throw new Error(`Unknown unit "${text}".`);
  return { factor: UNITS[unit]!.factor, dimension: DIMENSION[UNITS[unit]!.dimension]! };
}

/** The dimension of an expression, or null when some part of it has no stated unit. */
function check(node: ExprNode, of: (name: string) => Dimension | null): Dimension | null {
  const none: Dimension = [0, 0, 0, 0];
  const same = (a: Dimension | null, b: Dimension | null, what: string) => {
    if (a && b && a.some((v, i) => Math.abs(v - b[i]!) > 1e-9)) throw new Error(`Incompatible units: cannot ${what} ${describe(a)} and ${describe(b)}.`);
    return a && b ? a : null;
  };
  const plain = (d: Dimension | null, what: string) => { if (d && d.some(v => Math.abs(v) > 1e-9)) throw new Error(`${what} needs a number without units, not ${describe(d)}.`); return d; };
  const zero = (n: ExprNode) => n.t === "num" && n.v === 0;
  const power = (base: ExprNode, exponent: ExprNode): Dimension | null => {
    plain(check(exponent, of), "An exponent");
    const d = check(base, of);
    if (!d || d.every(v => v === 0)) return d;
    const sign = exponent.t === "unary" && exponent.op === "-" ? -1 : 1, n = exponent.t === "unary" ? exponent.e : exponent;
    if (n.t !== "num") throw new Error("A quantity with units can only be raised to a number.");
    return d.map(v => v * sign * n.v) as Dimension;
  };
  switch (node.t) {
    case "num": case "const": return none;
    case "var": return of(node.name);
    case "unary": return node.op === "!" ? (check(node.e, of), none) : check(node.e, of);
    case "binary": {
      if (node.op === "^") return power(node.l, node.r);
      const l = check(node.l, of), r = check(node.r, of);
      if (node.op === "&&" || node.op === "||") return none;
      if (node.op === "*" || node.op === "/") return l && r ? l.map((v, i) => v + (node.op === "*" ? 1 : -1) * r[i]!) as Dimension : null;
      // Zero fits any unit.
      const both = zero(node.l) ? r : zero(node.r) ? l : same(l, r, node.op === "+" ? "add" : node.op === "-" ? "subtract" : node.op === "%" ? "divide with remainder" : "compare");
      return ["+", "-", "%"].includes(node.op) ? both : none;
    }
    case "call": {
      if (node.name === "pow") return power(node.args[0]!, node.args[1]!);
      const args = node.args.map(a => check(a, of));
      if (node.name === "sqrt") return args[0] ? args[0].map(v => v / 2) as Dimension : null;
      if (["abs", "floor", "ceil", "round"].includes(node.name)) return args[0]!;
      if (["min", "max", "clamp"].includes(node.name)) return args.reduce((a, b, i) => zero(node.args[i]!) ? a : zero(node.args[0]!) && i === 1 ? b : same(a, b, "compare"));
      args.forEach(a => plain(a, node.name));
      return none;
    }
  }
}

export interface FormulaResult {
  formula: string;
  /** "checked": every quantity has a unit and they agree. "unchecked": named ones have none. */
  units: "checked" | "unchecked";
  unit?: string;
  missingUnits: string[];
  count: number;
  skipped: number;
  min?: { value: number; node: number; position: number[] };
  max?: { value: number; node: number; position: number[] };
}

/** Evaluates a formula at the nodes of a result, converting stated units to SI. */
export function evaluateFormula(model: MdpaModel, formula: string, units: Record<string, string> = {}, constants: Record<string, string> = {}): FormulaResult {
  const fields = valueMaps(model.fields.filter(f => f.kind === "Nodal"));
  const stated = new Map(Object.entries(units).map(([name, unit]) => [name.toLowerCase(), unitOf(unit)]));
  for (const name of stated.keys()) if (!fields.has(name) && !["x", "y", "z"].includes(name) && ![...fields.keys()].some(k => k.startsWith(`${name}_`))) throw new Error(`The result has no field "${name}".`);
  const fixed = new Map(Object.entries(constants).map(([name, text]) => {
    const match = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*(.*)$/.exec(String(text));
    if (!match) throw new Error(`Constant "${name}" needs a number and a unit, such as "250 MPa".`);
    const unit = unitOf(match[2] || "1");
    if (fields.has(name.toLowerCase())) throw new Error(`"${name}" is already a field of the result.`);
    return [name.toLowerCase(), { value: Number(match[1]) * unit.factor, dimension: unit.dimension }] as const;
  }));
  const names = ["x", "y", "z", ...fields.keys(), ...fixed.keys()];
  const compiled = parseSizeExpr(formula, names);
  // A vector's unit can be stated once, under the vector's own name.
  const statedFor = (name: string) => stated.get(name) ?? stated.get(name.replace(/_[xyz]$/, ""));
  const missing = new Set<string>();
  const dimension = check(compiled.program, name => {
    const unit = fixed.get(name)?.dimension ?? statedFor(name)?.dimension ?? null;
    if (!unit) missing.add(name);
    return unit;
  });
  const out: FormulaResult = { formula, units: dimension ? "checked" : "unchecked", ...(dimension ? { unit: describe(dimension) } : {}), missingUnits: [...missing], count: 0, skipped: 0 };
  for (let n = 0; n < model.nodeCount; n++) {
    const id = model.nodeIds[n]!, position = Array.from(model.coords.subarray(3 * n, 3 * n + 3));
    const scope: Record<string, number> = {};
    for (const name of compiled.variablesUsed) {
      const raw = fixed.get(name)?.value ?? fields.get(name)?.get(id) ?? position["xyz".indexOf(name)];
      scope[name] = fixed.has(name) ? raw! : (raw ?? Number.NaN) * (statedFor(name)?.factor ?? 1);
    }
    const value = compiled.evaluate(scope);
    if (!Number.isFinite(value)) { out.skipped++; continue; }
    out.count++;
    if (!out.min || value < out.min.value) out.min = { value, node: id, position };
    if (!out.max || value > out.max.value) out.max = { value, node: id, position };
  }
  return out;
}

async function latestResult(store: ProjectStore, study: Study, runId?: unknown) {
  const runs = study.runs.filter(r => r.state === "succeeded" && (!runId || r.id === runId));
  for (const run of runs.reverse()) {
    const result = run.artifacts.filter(a => a.role === "result" && a.reference.path.endsWith(".vtk"))
      .sort((a, b) => a.reference.path.localeCompare(b.reference.path, undefined, { numeric: true })).at(-1);
    if (result) return { run, file: result.reference.path, model: parseVtk(await fs.readFile(resolveReference(store.root, result.reference), "utf8")) };
  }
  throw new Error("No succeeded run with a VTK result.");
}

const num = (v: number) => Number(v.toPrecision(5));
const at = (p: number[]) => `(${p.map(num).join(", ")})`;
/** The result as sentences. */
export function formulaSentence(name: string, r: FormulaResult | { formula: string; error: string }): string {
  const label = name ? `${name} = ${r.formula}` : r.formula;
  if ("error" in r) return `${label}: ${r.error}`;
  if (!r.min) return `${label}: no node gave a finite value.`;
  const unit = r.unit && r.unit !== "1" ? ` ${r.unit}` : "";
  return `${label}: smallest ${num(r.min.value)}${unit} at node ${r.min.node} ${at(r.min.position)}, largest ${num(r.max!.value)}${unit} at node ${r.max!.node} ${at(r.max!.position)}. `
    + (r.units === "checked" ? "Units checked." : `Units NOT checked: no unit given for ${r.missingUnits.join(", ")}.`)
    + (r.skipped ? ` ${r.skipped} nodes had no finite value.` : "");
}

const record = (value: unknown): Record<string, string> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, string> : {};

export function formulaTools(store: () => ProjectStore): AppTool[] {
  const study = async (id: unknown) => {
    const found = (await store().read())?.studies.find(s => s.id === id);
    if (!found) throw new Error("Study not found.");
    return found;
  };
  const definition = { formula: { type: "string" }, units: { type: "object", additionalProperties: { type: "string" }, description: "Unit of each result field used, e.g. {\"VON_MISES_STRESS\": \"Pa\"}" }, constants: { type: "object", additionalProperties: { type: "string" }, description: "Named values with a unit, e.g. {\"yield\": \"250 MPa\"}" } };
  return [{
    name: "app__result_formula",
    description: "Check the units of a formula over a run's nodal result fields and evaluate it (values in SI, with where the smallest and largest sit), without writing anything. Without formula, evaluates the study's saved formulas on its latest run. Vector components are NAME_x, NAME_y, NAME_z. Units are only checked for quantities whose unit is stated; the rest are reported as unchecked.",
    inputSchema: { type: "object", additionalProperties: false, required: ["studyId"], properties: { studyId: { type: "string" }, runId: { type: "string" }, ...definition } },
    async invoke(args) {
      const found = await study(args.studyId), { run, file, model } = await latestResult(store(), found, args.runId);
      const list = typeof args.formula === "string" && args.formula.trim()
        ? [{ name: "", formula: args.formula, units: record(args.units), constants: record(args.constants) }]
        : found.formulas ?? [];
      if (!list.length) throw new Error("The study has no saved formula; give one.");
      const results = list.map(f => {
        try { return { name: f.name, ...evaluateFormula(model, f.formula, f.units, f.constants) }; }
        catch (error) { return { name: f.name, formula: f.formula, error: error instanceof Error ? error.message : String(error) }; }
      });
      return { formulaCheck: true, studyId: found.id, runId: run.id, result: file, results, summary: results.map(r => formulaSentence(r.name, r)).join("\n") };
    },
  }, {
    name: "app__study_formula_save",
    description: "Save a named formula on a study after it evaluates on the study's latest run, so app__result_formula can evaluate it again on later runs. Refused for incompatible units or a missing field. An empty formula removes the name.",
    inputSchema: { type: "object", additionalProperties: false, required: ["studyId", "name"], properties: { studyId: { type: "string" }, name: { type: "string" }, ...definition } },
    async invoke(args) {
      const name = String(args.name ?? "").trim();
      if (!name || name.length > 80) throw new Error("Give the formula a name of up to 80 characters.");
      const found = await study(args.studyId);
      const saved: SavedFormula = { name, formula: String(args.formula ?? "").trim(), units: record(args.units), constants: record(args.constants) };
      const evaluated = saved.formula ? evaluateFormula((await latestResult(store(), found)).model, saved.formula, saved.units, saved.constants) : undefined;
      await store().update(project => {
        const target = project.studies.find(s => s.id === found.id);
        if (!target) throw new Error("Study not found.");
        const rest = (target.formulas ?? []).filter(f => f.name !== name);
        if (saved.formula && rest.length >= 20) throw new Error("A study keeps at most 20 formulas.");
        target.formulas = saved.formula ? [...rest, saved] : rest;
      });
      return { formulaCheck: true, studyId: found.id, saved: saved.formula ? name : undefined, removed: saved.formula ? undefined : name, ...(evaluated ? { results: [{ name, ...evaluated }] } : {}),
        summary: evaluated ? `Saved. ${formulaSentence(name, evaluated)}` : `Removed "${name}".` };
    },
  }];
}
