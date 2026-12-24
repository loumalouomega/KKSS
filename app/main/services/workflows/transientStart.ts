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

/** A solid's vibration starts from its displacements, which travel in the mesh (transientMesh.ts), not in a condition. */
export const startsInMesh = (caseSettings: Json): boolean => record(caseSettings) && caseSettings.problemtypeId === "structural";

/** The result fields a case of this kind starts from. */
export function startFields(caseSettings: Json): string[] {
  if (startsInMesh(caseSettings)) return ["DISPLACEMENT"];
  const starts = record(caseSettings) ? STARTS[String(caseSettings.problemtypeId)] : undefined;
  if (!starts) throw new Error("Starting from a result is only offered for heat (convection-diffusion), flow (fluid) and solid (structural) cases so far.");
  return starts.map(s => s.field);
}

export function transientFromSteady(caseSettings: Json, resultFile: string, timeStep: number, endTime: number): Json {
  startFields(caseSettings);
  const settings = structuredClone(caseSettings) as Record<string, unknown>;
  const heat = settings.problemtypeId === "convectionDiffusion";
  const values = record(settings.values) ? settings.values : {};
  const problem = record(values.problem) ? values.problem : {};
  if (startsInMesh(caseSettings)) {
    if (problem.solverType !== "static") throw new Error("The study to start from must be a static one.");
    if (/Beam|Shell|Membrane|Truss|Point|Spring/.test(String(problem.elementBase))) throw new Error("Only solids are carried over: beams and shells also have rotations.");
    if (!(timeStep > 0) || !(endTime >= timeStep)) throw new Error("Give a positive time step and an end time of at least one step.");
    // Newmark keeps the amplitude of an undamped swing; Bossak would damp it.
    settings.values = { ...values, problem: { ...problem, solverType: "dynamic", schemeType: "newmark", startTime: 0, timeStep, endTime } };
    return settings as Json;
  }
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

/** Change between the last two saved results above which a flow is said not to have settled. */
export const SETTLED_SHARE = 0.01;

function velocities(vtk: string): number[] | undefined {
  const head = /(^|\n)VELOCITY 3 (\d+)\s+\S+[ \t\r]*\n/.exec(vtk);
  if (!head) return undefined;
  const count = 3 * Number(head[2]);
  const values = vtk.slice(head.index + head[0].length).split(/\s+/, count).map(Number);
  return values.length === count && values.every(Number.isFinite) ? values : undefined;
}

/**
 * The largest velocity change between two ASCII VTK results, as a share of the
 * largest speed; undefined when they cannot be compared node by node.
 */
export function flowChange(before: string, last: string): number | undefined {
  const a = velocities(before), b = velocities(last);
  if (!a || !b || a.length !== b.length) return undefined;
  let change = 0, speed = 0;
  for (let i = 0; i < b.length; i += 3) {
    change = Math.max(change, Math.hypot(b[i]! - a[i]!, b[i + 1]! - a[i + 1]!, b[i + 2]! - a[i + 2]!));
    speed = Math.max(speed, Math.hypot(b[i]!, b[i + 1]!, b[i + 2]!));
  }
  return speed ? change / speed : undefined;
}

export function settledNote(change: number | undefined): string {
  if (change === undefined) return " Whether the flow had settled could not be checked.";
  const share = `${(100 * change).toPrecision(2)} %`;
  return change > SETTLED_SHARE
    ? ` The flow had not settled: the velocity still changed by ${share} between the last two saved results, so this does not start from a steady state.`
    : ` The velocity changed by ${share} between the last two saved results.`;
}
