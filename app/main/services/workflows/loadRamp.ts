/**
 * Raising a static load in steps: the settings change a retry proposes when a
 * non-linear structural solve does not converge, and the share of the load a
 * ramped run really reached. Pure.
 */
import type { Evidence } from "./contracts";

type Json = Record<string, unknown>;
const object = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** Load conditions whose value scales the load in proportion, so that `value*t` is a ramp. */
const SCALES: Record<string, string> = { selfWeight: "modulus", pointLoad: "modulus", pointMoment: "modulus", lineLoad: "modulus", surfaceLoad: "modulus", surfacePressure: "value" };
/** Loads that do not grow in proportion to one value. */
const UNSCALED = ["centrifugal", "movingLoad", "baseExcitation", "imaginaryPointLoad"];
const RAMPED = /\*t$/;

export interface RampChange { path: string; from: unknown; to: unknown; reason: string }

const assignments = (settings: unknown): Json[] => object(settings) && Array.isArray(settings.assignments) ? settings.assignments.filter(object) : [];
const problemOf = (settings: unknown): Json | undefined => object(settings) && object(settings.values) && object(settings.values.problem) ? settings.values.problem : undefined;

export function isRamped(settings: unknown): boolean {
  return assignments(settings).some(a => SCALES[String(a.conditionId)] && object(a.values) && RAMPED.test(String(a.values[SCALES[String(a.conditionId)]!])));
}

/**
 * The changes that raise every load (and prescribed movement) from zero in equal
 * steps, or undefined where this is not a static non-linear structural case.
 * `refused` names what cannot be ramped.
 */
export function rampChanges(settings: unknown): { changes: RampChange[]; refused?: string } | undefined {
  const problem = problemOf(settings);
  if (!object(settings) || settings.problemtypeId !== "structural" || !problem || problem.solverType !== "static" || problem.analysisType !== "non_linear") return undefined;
  const changes: RampChange[] = [];
  const list = assignments(settings);
  const blocked = list.find(a => UNSCALED.includes(String(a.conditionId)));
  if (blocked) return { changes: [], refused: `The load "${String(blocked.conditionId)}" cannot be raised in steps.` };
  const already = isRamped(settings);
  const all = (settings.assignments as unknown[]);
  for (const a of list) {
    if (!object(a.values)) continue;
    const at = `assignments.${all.indexOf(a)}.values`, id = String(a.conditionId), key = SCALES[id];
    if (key) {
      const value = a.values[key];
      if (value === 0 || RAMPED.test(String(value))) continue;
      if (typeof value !== "number") return { changes: [], refused: `The load on "${String(a.smpPath)}" is not a plain number, so it is not changed.` };
      changes.push({ path: `${at}.${key}`, from: value, to: `${value}*t`, reason: `Raise the ${id} on ${String(a.smpPath)} from zero to its full value.` });
    } else if ((id === "displacement" || id === "rotation") && Array.isArray(a.values.value) && a.values.value.some(v => typeof v === "number" && v !== 0)) {
      changes.push({ path: `${at}.value`, from: a.values.value, to: a.values.value.map(v => typeof v === "number" && v !== 0 ? `${v}*t` : v), reason: `Raise the prescribed movement on ${String(a.smpPath)} with the loads.` });
    }
  }
  if (!already && !changes.length) return undefined;
  const span = typeof problem.timeStep === "number" && typeof problem.endTime === "number" && already ? Math.round(1 / problem.timeStep) : 0;
  const steps = Math.min(200, already && span > 0 ? span * 2 : 10);
  const set = (name: string, to: unknown, reason: string) => { if (problem[name] !== to && name in problem) changes.push({ path: `values.problem.${name}`, from: problem[name], to, reason }); };
  set("startTime", 0, "The share of the load is the time, from 0 to 1.");
  set("timeStep", 1 / steps, `${steps} equal load steps.`);
  // Half a step short of 1, so that rounding cannot add a step beyond the full load.
  set("endTime", 1 - 0.5 / steps, "Stop at the full load.");
  set("lineSearch", true, "Damp the Newton update.");
  if (typeof problem.maxIteration === "number" && problem.maxIteration < 60) set("maxIteration", 60, "Allow more Newton iterations per step.");
  return { changes };
}

/** The share of the full load up to which every step converged, for a ramped run that did not converge throughout. */
export function loadShare(settings: unknown, samples: Evidence["convergence"]["samples"] = []): number | undefined {
  if (!isRamped(settings)) return undefined;
  const failed = samples.findIndex(s => s.converged === false);
  if (failed < 0) return undefined;
  const time = failed > 0 ? samples[failed - 1]!.time : 0;
  return typeof time === "number" ? Math.max(0, Math.min(1, time)) : undefined;
}

export const loadShareNote = (share: number): string =>
  `Only up to ${Math.round(100 * share)} % of the load converged. The final result is not a full-load solution and must not be compared with one. This can be a real collapse or buckling, not only steps that are too large.`;
