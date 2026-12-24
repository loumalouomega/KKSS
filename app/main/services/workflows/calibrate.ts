/**
 * Finds the values of a few case settings that make the solve match
 * measurements (bounded Levenberg-Marquardt). Pure: running one guess is
 * injected. Some measurements are held back and only used to check the result,
 * and values the measurements cannot tell apart are reported, not guessed.
 */
import { symmetricEigen } from "./calibrationValidation";
import type { Json } from "./contracts";

export interface Parameter { path: string; min: number; max: number; start?: number }
export interface Measurement { x: number; y: number; z: number; field: string; component?: "x" | "y" | "z" | "magnitude"; value: number; holdout?: boolean }
export interface Guess { values: number[]; error: number }
export interface Compared extends Measurement { predicted: number; errorPercent: number | null }

export interface CalibrationOutcome {
  status: "fitted" | "not-identifiable" | "not converged" | "failed" | "stopped";
  reason?: string;
  runs: number;
  /** The best values seen, with the root-mean-square error relative to the size of the measurements. */
  best?: { values: Record<string, number>; error: number };
  atBound: string[];
  history: Guess[];
  fitted: Compared[];
  heldBack: Compared[];
}

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

function holder(settings: Json, path: string): { at: Record<string, unknown>; key: string } {
  const keys = path.split(".");
  let at: unknown = settings;
  for (const key of keys.slice(0, -1)) at = record(at) && Object.hasOwn(at, key) ? at[key] : undefined;
  const key = keys.at(-1)!;
  if (!record(at) || !Object.hasOwn(at, key) || typeof at[key] !== "number") throw new Error(`"${path}" is not a number in the case settings.`);
  return { at, key };
}

export function withValues(settings: Json, parameters: readonly Parameter[], values: readonly number[]): Json {
  const copy = structuredClone(settings);
  parameters.forEach((p, i) => { const { at, key } = holder(copy, p.path); at[key] = values[i]!; });
  return copy;
}

export function checkProblem(settings: Json, parameters: readonly Parameter[], measurements: readonly Measurement[]): void {
  if (parameters.length < 1 || parameters.length > 6) throw new Error("Give between one and six values to find.");
  if (new Set(parameters.map(p => p.path)).size !== parameters.length) throw new Error("A value is listed twice.");
  for (const p of parameters) {
    holder(settings, p.path);
    if (!(Number.isFinite(p.min) && Number.isFinite(p.max) && p.min < p.max)) throw new Error(`"${p.path}" needs a minimum below its maximum.`);
  }
  if (!measurements.every(m => [m.x, m.y, m.z, m.value].every(Number.isFinite) && m.field)) throw new Error("Every measurement needs a position, a field and a value.");
  if (!measurements.some(m => m.holdout)) throw new Error("Hold back at least one measurement, so the result can be checked.");
  if (measurements.filter(m => !m.holdout).length < parameters.length) throw new Error("Fit at least as many measurements as there are values to find.");
}

/** Lines of `x,y,z,field,component,value,fit|check`; component may be empty for a scalar. */
export function parseMeasurements(text: string): Measurement[] {
  return text.split(/\r?\n/).map(line => line.trim()).filter(line => line && !/^x\s*,/i.test(line)).map((line, index) => {
    const [x, y, z, field, component, value, use] = line.split(",").map(v => v.trim());
    if (value === undefined || (component && !["x", "y", "z", "magnitude"].includes(component)) || (use && use !== "fit" && use !== "check"))
      throw new Error(`Measurement line ${index + 1} is not "x,y,z,field,component,value,fit or check".`);
    return { x: Number(x), y: Number(y), z: Number(z), field: field!, ...(component ? { component: component as Measurement["component"] } : {}), value: value ? Number(value) : NaN, ...(use === "check" ? { holdout: true } : {}) };
  });
}

/** Lines of `path,min,max` with an optional start value. */
export function parseParameters(text: string): Parameter[] {
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map((line, index) => {
    const [path, min, max, start] = line.split(",").map(v => v.trim());
    if (!path || !min || !max) throw new Error(`Value line ${index + 1} is not "setting,minimum,maximum".`);
    return { path, min: Number(min), max: Number(max), ...(start ? { start: Number(start) } : {}) };
  });
}

/** Solve a small symmetric system by Gaussian elimination. */
function solve(a: number[][], b: number[]): number[] {
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < b.length; c++) {
    let pivot = c;
    for (let r = c + 1; r < b.length; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[pivot]![c]!)) pivot = r;
    [m[c], m[pivot]] = [m[pivot]!, m[c]!];
    for (let r = c + 1; r < b.length; r++) {
      const f = m[r]![c]! / (m[c]![c]! || 1e-300);
      for (let k = c; k <= b.length; k++) m[r]![k] = m[r]![k]! - f * m[c]![k]!;
    }
  }
  const out = b.map(() => 0);
  for (let r = b.length - 1; r >= 0; r--) out[r] = (m[r]![b.length]! - out.reduce((sum, v, k) => sum + (k > r ? m[r]![k]! * v : 0), 0)) / (m[r]![r]! || 1e-300);
  return out;
}

/** Why the measurements cannot separate the values, or undefined when they can. */
function confusion(jacobian: number[][], parameters: readonly Parameter[]): string | undefined {
  const columns = parameters.map((_, j) => jacobian.map(row => row[j]!));
  const norms = columns.map(c => Math.hypot(...c));
  const silent = parameters.filter((_, j) => norms[j]! < 1e-3).map(p => p.path);
  if (silent.length) return `The measurements do not change with ${silent.join(", ")}.`;
  const correlation = columns.map((a, i) => columns.map((b, j) => a.reduce((s, v, k) => s + v * b[k]!, 0) / (norms[i]! * norms[j]!)));
  const { values, vectors } = symmetricEigen(correlation);
  if (values.at(-1)! > 1e-3) return undefined;
  const mixed = parameters.filter((_, j) => Math.abs(vectors.at(-1)![j]!) > 0.2).map(p => p.path);
  return `The measurements cannot tell ${mixed.join(" and ")} apart: changing one can be undone by changing another.`;
}

/** `predict` returns one number per measurement for a set of parameter values, or throws when the run fails. */
export async function calibrate(
  settings: Json, parameters: readonly Parameter[], measurements: readonly Measurement[],
  predict: (values: number[], run: number) => Promise<number[]>,
  options: { maxRuns: number; tolerance?: number; stopped?: () => boolean },
): Promise<CalibrationOutcome> {
  checkProblem(settings, parameters, measurements);
  const tolerance = options.tolerance ?? 0.002;
  // A positive quantity is searched by its logarithm, so a stiffness and a load behave alike.
  const logs = parameters.map(p => p.min > 0);
  const inner = (v: number, i: number) => logs[i] ? Math.log(v) : v / (parameters[i]!.max - parameters[i]!.min);
  const outer = (x: number, i: number) => logs[i] ? Math.exp(x) : x * (parameters[i]!.max - parameters[i]!.min);
  const low = parameters.map((p, i) => inner(p.min, i)), high = parameters.map((p, i) => inner(p.max, i));
  const clip = (x: number[]) => x.map((v, i) => Math.min(high[i]!, Math.max(low[i]!, v)));
  // Each measurement is judged against the size of its field, so a small value near zero does not dominate.
  const scale = measurements.map(m => Math.max(...measurements.filter(o => o.field === m.field).map(o => Math.abs(o.value))) || 1);
  const used = measurements.map((_, k) => k).filter(k => !measurements[k]!.holdout);

  const history: Guess[] = [];
  let best: { x: number[]; values: number[]; predicted: number[]; residual: number[]; error: number } | undefined;
  class Ended extends Error { constructor(readonly status: CalibrationOutcome["status"], message: string) { super(message); } }
  const evaluate = async (x: number[]) => {
    if (options.stopped?.()) throw new Ended("stopped", "Stopped on request.");
    if (history.length >= options.maxRuns) throw new Ended("not converged", `The limit of ${options.maxRuns} runs was reached.`);
    const values = x.map(outer);
    let predicted: number[];
    try { predicted = await predict(values, history.length + 1); }
    catch (error) { throw new Ended("failed", `A run failed, so the search stopped: ${error instanceof Error ? error.message : String(error)}`); }
    const residual = used.map(k => (predicted[k]! - measurements[k]!.value) / scale[k]!);
    const error = Math.sqrt(residual.reduce((s, r) => s + r * r, 0) / residual.length);
    history.push({ values, error });
    const point = { x, values, predicted, residual, error };
    if (!best || error < best.error) best = point;
    return point;
  };

  const finish = (status: CalibrationOutcome["status"], reason?: string): CalibrationOutcome => {
    const compare = (holdout: boolean): Compared[] => !best ? [] : measurements.flatMap((m, k) => !!m.holdout === holdout
      ? [{ ...m, predicted: best!.predicted[k]!, errorPercent: m.value ? 100 * (best!.predicted[k]! - m.value) / Math.abs(m.value) : null }] : []);
    return {
      status, ...(reason ? { reason } : {}), runs: history.length, history,
      ...(best ? { best: { values: Object.fromEntries(parameters.map((p, i) => [p.path, best!.values[i]!])), error: best.error } } : {}),
      atBound: best ? parameters.filter((_, i) => best!.x[i]! <= low[i]! + 1e-9 || best!.x[i]! >= high[i]! - 1e-9).map(p => p.path) : [],
      fitted: compare(false), heldBack: compare(true),
    };
  };

  try {
    let current = await evaluate(clip(parameters.map((p, i) => {
      const { at, key } = holder(settings, p.path);
      return inner(Math.min(p.max, Math.max(p.min, p.start ?? at[key] as number)), i);
    })));
    let damping = 1e-3, jacobian: number[][] | undefined, checked = false;
    for (;;) {
      if (current.error <= tolerance && checked) return finish("fitted");
      if (!jacobian) {
        const columns: number[][] = [];
        for (let j = 0; j < parameters.length; j++) {
          const step = current.x[j]! + 0.05 <= high[j]! ? 0.05 : -0.05;
          const moved = await evaluate(current.x.map((v, i) => i === j ? v + step : v));
          columns.push(moved.residual.map((r, k) => (r - current.residual[k]!) / step));
        }
        jacobian = current.residual.map((_, k) => columns.map(c => c[k]!));
        const mixed = confusion(jacobian, parameters);
        if (mixed) return finish("not-identifiable", `${mixed} Add a measurement that depends on them differently, or fix one of them.`);
        checked = true;
        if (current.error <= tolerance) return finish("fitted");
      }
      const normal = parameters.map((_, i) => parameters.map((_, j) => jacobian!.reduce((s, row) => s + row[i]! * row[j]!, 0) * (i === j ? 1 + damping : 1)));
      const gradient = parameters.map((_, i) => -jacobian!.reduce((s, row, k) => s + row[i]! * current.residual[k]!, 0));
      const next = clip(solve(normal, gradient).map((d, i) => current.x[i]! + d));
      if (next.every((v, i) => Math.abs(v - current.x[i]!) < 1e-5)) return finish("not converged", "No further change improves the match; the measurements may not fit this model or a limit is in the way.");
      const trial = await evaluate(next);
      if (trial.error < current.error) {
        // Keep the slopes while they still predict well; measure them again when progress slows.
        if (trial.error > 0.2 * current.error) jacobian = undefined;
        current = trial;
        damping /= 10;
      } else { damping = Math.max(1, damping * 10); jacobian = undefined; }
    }
  } catch (error) {
    if (error instanceof Ended) return finish(error.status, error.message);
    throw error;
  }
}

export function describeCalibration(o: CalibrationOutcome): string {
  const percent = (v: number) => `${(100 * v).toPrecision(2)} %`;
  const lines = [o.status === "fitted" ? `Values found in ${o.runs} runs.` : `${o.reason ?? o.status} (${o.runs} runs)`];
  if (o.best) lines.push(`${o.status === "fitted" ? "Values" : "Best values so far, not a confirmed answer"}: ${Object.entries(o.best.values).map(([k, v]) => `${k} = ${v.toPrecision(5)}`).join(", ")}`, `Error on the fitted measurements: ${percent(o.best.error)}.`);
  if (o.heldBack.length) lines.push("Held-back measurements:", ...o.heldBack.map(m => `· ${m.field} ${m.component ?? ""} at ${m.x}, ${m.y}, ${m.z}: measured ${m.value.toPrecision(4)}, predicted ${m.predicted.toPrecision(4)}${m.errorPercent === null ? "" : ` (${m.errorPercent.toPrecision(2)} %)`}`));
  if (o.atBound.length) lines.push(`At a limit: ${o.atBound.join(", ")}. The true value may lie outside it.`);
  lines.push("The study was not changed.");
  return lines.join("\n");
}
