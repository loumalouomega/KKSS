/**
 * A transient run that starts from a finished one on the same mesh: the same
 * loads and supports, with the initial field of every part read from its result
 * file. Heat starts from a stationary run's temperatures; flow, which is always
 * solved in time, from the velocity and pressure at the end of a run. Pure.
 */
import type { Json } from "./contracts";

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const STARTS: Record<string, { conditionId: string; field: string }[]> = {
  convectionDiffusion: [{ conditionId: "initialTemperature", field: "TEMPERATURE" }],
  fluid: [{ conditionId: "initialVelocity", field: "VELOCITY" }, { conditionId: "initialPressure", field: "PRESSURE" }],
};

/** The result fields a case of this kind starts from. */
export function startFields(caseSettings: Json): string[] {
  const starts = record(caseSettings) ? STARTS[String(caseSettings.problemtypeId)] : undefined;
  if (!starts) throw new Error("Starting from a result is only offered for heat (convection-diffusion) and flow (fluid) cases so far.");
  return starts.map(s => s.field);
}

export function transientFromSteady(caseSettings: Json, resultFile: string, timeStep: number, endTime: number): Json {
  startFields(caseSettings);
  const settings = structuredClone(caseSettings) as Record<string, unknown>;
  const heat = settings.problemtypeId === "convectionDiffusion";
  const values = record(settings.values) ? settings.values : {};
  const problem = record(values.problem) ? values.problem : {};
  if (heat && problem.solverType !== "stationary") throw new Error("The study to start from must be a stationary one.");
  if (!(timeStep > 0) || !(endTime >= timeStep)) throw new Error("Give a positive time step and an end time of at least one step.");
  settings.values = { ...values, problem: { ...problem, ...(heat ? { solverType: "transient" } : {}), startTime: 0, timeStep, endTime } };
  const assignments = (Array.isArray(settings.assignments) ? settings.assignments : []).filter(record);
  const parts = assignments.filter(a => a.conditionId === "parts").map(a => String(a.smpPath));
  if (!parts.length) throw new Error("The case names no part to give an initial value.");
  const starts = STARTS[String(settings.problemtypeId)]!;
  settings.assignments = [
    ...assignments.filter(a => !starts.some(s => s.conditionId === a.conditionId)),
    ...starts.flatMap(({ conditionId, field }) => parts.map(smpPath => ({ conditionId, smpPath, values: { value: { fieldSource: { file: resultFile, field, match: "same" } } } }))),
  ];
  return settings as Json;
}
