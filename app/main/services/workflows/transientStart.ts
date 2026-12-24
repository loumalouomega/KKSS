/**
 * A transient heat case that starts from a solved steady one: the same loads
 * and supports, with the initial temperature of every part read from the
 * steady result file. Pure.
 */
import type { Json } from "./contracts";

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function transientFromSteady(caseSettings: Json, resultFile: string, timeStep: number, endTime: number): Json {
  if (!record(caseSettings) || caseSettings.problemtypeId !== "convectionDiffusion") throw new Error("Starting from a steady result is only offered for heat (convection-diffusion) cases so far.");
  const settings = structuredClone(caseSettings) as Record<string, unknown>;
  const values = record(settings.values) ? settings.values : {};
  const problem = record(values.problem) ? values.problem : {};
  if (problem.solverType !== "stationary") throw new Error("The study to start from must be a stationary one.");
  if (!(timeStep > 0) || !(endTime >= timeStep)) throw new Error("Give a positive time step and an end time of at least one step.");
  settings.values = { ...values, problem: { ...problem, solverType: "transient", startTime: 0, timeStep, endTime } };
  const assignments = (Array.isArray(settings.assignments) ? settings.assignments : []).filter(record);
  const parts = assignments.filter(a => a.conditionId === "parts").map(a => String(a.smpPath));
  if (!parts.length) throw new Error("The case names no part to give an initial temperature.");
  settings.assignments = [
    ...assignments.filter(a => a.conditionId !== "initialTemperature"),
    ...parts.map(smpPath => ({ conditionId: "initialTemperature", smpPath, values: { value: { fieldSource: { file: resultFile, field: "TEMPERATURE", match: "same" } } } })),
  ];
  return settings as Json;
}
