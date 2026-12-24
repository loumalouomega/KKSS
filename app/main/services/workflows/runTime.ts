/**
 * Run-time estimate from finished runs on this computer.
 *
 * Pure: `service.ts` supplies the project's runs, a key for this computer and
 * the element count of the mesh about to be solved. Runs count as comparable
 * only when they succeeded on this computer with the same problemtype,
 * analysis type and thread count, and recorded an element count and a
 * duration. Time per time step is fitted as a power of the element count; with
 * fewer than three comparable runs there is no estimate.
 */
import type { Json, Run } from "./contracts";

export type RunTimeEstimate =
  | { available: true; seconds: number; lowSeconds: number; highSeconds: number; runs: number; extrapolated: boolean; otherComputerRuns: number }
  | { available: false; reason: string; runs: number; otherComputerRuns: number };

export const MIN_RUNS = 3;
/** The range is never narrower than this factor each way: three points cannot show the machine's noise. */
const MIN_SPREAD = 1.25;

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Problemtype, analysis type and number of time steps of a case state. */
export function runShape(settings: Json): { problemtype: string; analysis: string; steps: number } {
  const state = record(settings) ? settings : {};
  const values = record(state.values) ? state.values : {};
  const problem = record(values.problem) ? values.problem : {};
  const problemtype = typeof state.problemtypeId === "string" ? state.problemtypeId : "";
  const analysis = String(problem.solverType ?? problem.analysisType ?? "").toLowerCase();
  const start = Number(problem.startTime ?? 0), end = Number(problem.endTime), dt = Number(problem.timeStep);
  const steady = /static|stationar|eigen/.test(analysis);
  const steps = !steady && Number.isFinite(end) && dt > 0 && end > start ? Math.ceil((end - start) / dt) : 1;
  return { problemtype, analysis, steps };
}

export function estimateRunTime(runs: readonly Run[], machine: string, settings: Json, elements: number | undefined, threads: number): RunTimeEstimate {
  const target = runShape(settings);
  const samples: { n: number; perStep: number }[] = [];
  let otherComputerRuns = 0;
  for (const run of runs) {
    if (run.state !== "succeeded" || run.startedAt === undefined || run.finishedAt === undefined || !run.meshElements) continue;
    const shape = runShape(run.settings);
    if (shape.problemtype !== target.problemtype || shape.analysis !== target.analysis) continue;
    if (run.resources?.requestedThreads !== threads || run.restartedFrom) continue;
    if (run.machine !== machine) { otherComputerRuns++; continue; }
    const seconds = (run.finishedAt - run.startedAt) / 1000;
    if (seconds > 0) samples.push({ n: run.meshElements, perStep: seconds / shape.steps });
  }
  const base = { runs: samples.length, otherComputerRuns };
  if (!elements) return { available: false, reason: "the mesh element count is unknown", ...base };
  if (samples.length < MIN_RUNS) return { available: false, reason: `not enough runs (${samples.length} of ${MIN_RUNS} comparable runs on this computer)`, ...base };
  const x = samples.map(s => Math.log(s.n)), y = samples.map(s => Math.log(s.perStep));
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const mx = mean(x), my = mean(y);
  const sxx = x.reduce((a, v) => a + (v - mx) ** 2, 0);
  const sizes = samples.map(s => s.n), smallest = Math.min(...sizes), largest = Math.max(...sizes);
  // Meshes of nearly one size cannot show how time grows with size.
  const flat = largest / smallest < 1.2;
  if (flat && (elements > largest * 1.2 || elements < smallest / 1.2)) return { available: false, reason: "the comparable runs all used meshes of one size, unlike this one", ...base };
  const slope = flat ? 0 : Math.max(0, x.reduce((a, v, i) => a + (v - mx) * (y[i]! - my), 0) / sxx);
  const residuals = y.map((v, i) => v - my - slope * (x[i]! - mx));
  const sd = Math.sqrt(residuals.reduce((a, v) => a + v * v, 0) / Math.max(1, samples.length - 2));
  const dx = Math.log(elements) - mx;
  const spread = Math.max(MIN_SPREAD, Math.exp(2 * sd * Math.sqrt(1 + 1 / samples.length + (sxx > 0 && !flat ? dx * dx / sxx : 0))));
  const seconds = Math.exp(my + slope * dx) * target.steps;
  // Solvers often slow down faster than one fitted slope as meshes grow, so
  // above the largest run the upper end follows the steepest step seen so far.
  let highSeconds = seconds * spread;
  if (!flat && elements > largest) {
    const bySize = [...samples].sort((a, b) => a.n - b.n);
    const top = bySize[bySize.length - 1]!;
    const steepest = Math.max(slope, ...bySize.slice(1).map((s, i) => s.n / bySize[i]!.n < 1.2 ? 0 : Math.log(s.perStep / bySize[i]!.perStep) / Math.log(s.n / bySize[i]!.n)));
    highSeconds = Math.max(highSeconds, top.perStep * (elements / top.n) ** steepest * target.steps * spread);
  }
  return { available: true, seconds, lowSeconds: seconds / spread, highSeconds, extrapolated: elements > largest * 2 || elements < smallest / 2, ...base };
}

const duration = (s: number): string => s < 90 ? `${s < 10 ? s.toFixed(1) : Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;

/** A few words for one sweep row, empty when there is no estimate. */
export const rowTime = (estimate: RunTimeEstimate): string => estimate.available ? `about ${duration(estimate.seconds)}` : "";

/** The sweep's total, or why there is none. */
export function sweepTimeLine(rows: readonly RunTimeEstimate[]): string {
  const missing = rows.find(r => !r.available);
  if (missing && !missing.available) return `Solve time: no estimate for every row, ${missing.reason}.`;
  const total = rows.reduce((sum, r) => sum + (r.available ? r.seconds : 0), 0);
  return `Solve time: about ${duration(total)} for all ${rows.length} rows one after another, from earlier runs on this computer.`;
}

/** The plan preview's line. */
export function runTimeLine(estimate: RunTimeEstimate): string {
  const other = estimate.otherComputerRuns ? ` ${estimate.otherComputerRuns} run(s) from another computer are not counted.` : "";
  if (!estimate.available) return `Solve time: no estimate, ${estimate.reason}.${other}`;
  return `Solve time: about ${duration(estimate.seconds)} (likely ${duration(estimate.lowSeconds)} to ${duration(estimate.highSeconds)}), from ${estimate.runs} runs on this computer.${estimate.extrapolated ? " This mesh is far from their sizes, so treat it as rough: it may take longer than that." : ""}${other}`;
}
