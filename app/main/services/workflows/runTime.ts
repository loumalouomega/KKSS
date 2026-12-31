/**
 * Run-time estimate from finished runs on this computer.
 *
 * Pure: `service.ts` supplies the project's runs, a key for this computer and
 * the element count of the mesh about to be solved. Runs count as comparable
 * only when they succeeded on this computer with the same problemtype,
 * solver mode, analysis type and thread count, and recorded an element count and a
 * duration. Time per time step is fitted as a power of the element count; with
 * fewer than three comparable runs there is no estimate.
 */
import { loadStepsRequested } from "../../../../mesh-host/src/problemtype/loadSteps";
import type { Json, Run } from "./contracts";

interface Sample { n: number; perStep: number }
interface SizeCheck {
  elements: number;
  runs: number;
  medianSecondsPerStep: number;
  lowSecondsPerStep: number;
  highSecondsPerStep: number;
  outcome: "within" | "slower" | "faster";
}

export type RunTimeEstimate =
  | { available: true; seconds: number; lowSeconds: number; highSeconds: number; runs: number; extrapolated: boolean; sizeCheck?: SizeCheck; otherComputerRuns: number }
  | { available: false; reason: string; runs: number; otherComputerRuns: number };

export const MIN_RUNS = 3;
/** The range is never narrower than this factor each way: three points cannot show the machine's noise. */
const MIN_SPREAD = 1.25;

const record = (v: Json | undefined): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Problemtype, analysis type and number of time steps of a case state. */
export function runShape(settings: Json): { problemtype: string; analysis: string; steps: number } {
  const state = record(settings) ? settings : {};
  const values = record(state.values) ? state.values : {};
  const problem = record(values.problem) ? values.problem : {};
  const problemtype = typeof state.problemtypeId === "string" ? state.problemtypeId : "";
  const solver = String(problem.solverType ?? "").toLowerCase();
  const mode = String(problem.analysisType ?? "").toLowerCase();
  const analysis = solver && mode && solver !== mode ? `${solver}/${mode}` : solver || mode;
  const start = Number(problem.startTime ?? 0), end = Number(problem.endTime), dt = Number(problem.timeStep);
  const steady = /static|stationar|eigen|buckling/.test(analysis);
  const ramp = problemtype === "structural" ? loadStepsRequested(problem) : 0;
  const steps = ramp || (!steady && Number.isFinite(end) && dt > 0 && end > start ? Math.ceil((end - start) / dt) : 1);
  return { problemtype, analysis, steps };
}

export function estimateRunTime(runs: readonly Run[], machine: string, settings: Json, elements: number | undefined, threads: number): RunTimeEstimate {
  const target = runShape(settings);
  const samples: Sample[] = [];
  let otherComputerRuns = 0;
  for (const run of runs) {
    if (run.state !== "succeeded" || run.startedAt === undefined || run.finishedAt === undefined || !run.meshElements || run.meshElements < 0 || !Number.isSafeInteger(run.meshElements)) continue;
    const shape = runShape(run.settings);
    if (shape.problemtype !== target.problemtype || shape.analysis !== target.analysis) continue;
    if (run.resources?.requestedThreads !== threads || run.restartedFrom) continue;
    if (run.machine !== machine) { otherComputerRuns++; continue; }
    const seconds = (run.finishedAt - run.startedAt) / 1000;
    const perStep = seconds / shape.steps;
    if (Number.isFinite(perStep) && perStep > 0) samples.push({ n: run.meshElements, perStep });
  }
  const base = { runs: samples.length, otherComputerRuns };
  if (!elements || elements < 0 || !Number.isSafeInteger(elements)) return { available: false, reason: "the mesh element count is unknown", ...base };
  if (samples.length < MIN_RUNS) return { available: false, reason: `not enough runs (${samples.length} of ${MIN_RUNS} comparable runs on this computer)`, ...base };
  // Sort within each size as well for reproducible medians.
  samples.sort((a, b) => a.n - b.n || a.perStep - b.perStep);
  const smallest = samples[0]!.n, largest = samples[samples.length - 1]!.n;
  const fit = fitPerStep(samples, elements);
  if (!fit) return { available: false, reason: "the comparable runs all used meshes of one size, unlike this one", ...base };
  const seconds = fit.center * target.steps;
  let lowSeconds = fit.low * target.steps, highSeconds = fit.high * target.steps;
  const sizeCheck = elements > largest ? checkLargest(samples, largest) : undefined;
  if (sizeCheck) {
    // Only widen the side that missed, by the observed miss factor.
    const actual = sizeCheck.medianSecondsPerStep;
    if (sizeCheck.outcome === "slower") highSeconds *= actual / sizeCheck.highSecondsPerStep;
    if (sizeCheck.outcome === "faster") lowSeconds *= actual / sizeCheck.lowSecondsPerStep;
  }
  if (![seconds, lowSeconds, highSeconds].every(v => Number.isFinite(v) && v > 0))
    return { available: false, reason: "the projected time range is too wide", ...base };
  return { available: true, seconds, lowSeconds, highSeconds, extrapolated: elements > largest * 2 || elements < smallest / 2,
    ...(sizeCheck ? { sizeCheck } : {}), ...base };
}

// Samples in a size group are sorted by seconds per step. End is exclusive.
function medianTime(samples: Sample[], start: number, end: number) {
  const mid = Math.floor((start + end) / 2);
  return (end - start) % 2 ? samples[mid]!.perStep : (samples[mid - 1]!.perStep + samples[mid]!.perStep) / 2;
}

/** Hold out every repeat at the largest size to avoid training on the answer. */
function checkLargest(samples: Sample[], largest: number): SizeCheck | undefined {
  const split = samples.findIndex(s => s.n === largest);
  if (split < MIN_RUNS) return;
  const fit = fitPerStep(samples.slice(0, split), largest);
  if (!fit || !Number.isFinite(fit.high) || !(fit.low > 0)) return;
  const runs = samples.length - split;
  const median = medianTime(samples, split, samples.length);
  return { elements: largest, runs, medianSecondsPerStep: median, lowSecondsPerStep: fit.low, highSecondsPerStep: fit.high,
    outcome: median > fit.high ? "slower" : median < fit.low ? "faster" : "within" };
}

function fitPerStep(samples: Sample[], elements: number) {
  const x = samples.map(s => Math.log(s.n)), y = samples.map(s => Math.log(s.perStep));
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const mx = mean(x), my = mean(y);
  const sxx = x.reduce((a, v) => a + (v - mx) ** 2, 0);
  const smallest = samples[0]!.n, largest = samples[samples.length - 1]!.n;
  // Meshes of nearly one size cannot show how time grows with size.
  const flat = largest / smallest < 1.2;
  if (flat && (elements > largest * 1.2 || elements < smallest / 1.2)) return;
  const slope = flat ? 0 : Math.max(0, x.reduce((a, v, i) => a + (v - mx) * (y[i]! - my), 0) / sxx);
  const residuals = y.map((v, i) => v - my - slope * (x[i]! - mx));
  const sd = Math.sqrt(residuals.reduce((a, v) => a + v * v, 0) / Math.max(1, samples.length - 2));
  const dx = Math.log(elements) - mx;
  const spread = Math.max(MIN_SPREAD, Math.exp(2 * sd * Math.sqrt(1 + 1 / samples.length + (sxx > 0 && !flat ? dx * dx / sxx : 0))));
  const center = Math.exp(my + slope * dx);
  // Compare median times at distinct mesh sizes so repeated solves do
  // not create a spurious slope or select an arbitrary final run.
  let high = center * spread;
  if (!flat && elements > largest) {
    let previous: Sample | undefined, steepest = slope;
    for (let i = 0; i < samples.length;) {
      const n = samples[i]!.n;
      let end = i + 1;
      while (end < samples.length && samples[end]!.n === n) end++;
      const perStep = medianTime(samples, i, end);
      if (previous && n / previous.n >= 1.2)
        steepest = Math.max(steepest, Math.log(perStep / previous.perStep) / Math.log(n / previous.n));
      previous = { n, perStep };
      i = end;
    }
    high = Math.max(high, previous!.perStep * (elements / largest) ** steepest * spread);
  }
  return { center, low: center / spread, high };
}

const duration = (s: number): string => s < 90 ? `${s < 10 ? s.toFixed(1) : Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;

/** A few words for one sweep row, empty when there is no estimate. */
export const rowTime = (estimate: RunTimeEstimate): string => estimate.available ? `about ${duration(estimate.seconds)}` : "";

/** The sweep's total, or why there is none. */
export function sweepTimeLine(rows: readonly RunTimeEstimate[]): string {
  const missing = rows.find(r => !r.available);
  if (missing && !missing.available) return `Solve time: no estimate for every row, ${missing.reason}.`;
  const total = rows.reduce((sum, r) => sum + (r.available ? r.seconds : 0), 0);
  const missed = rows.filter(r => r.available && r.sizeCheck && r.sizeCheck.outcome !== "within").length;
  const warning = missed ? ` Treat ${missed} ${missed === 1 ? "row" : "rows"} as rough. The largest tested mesh fell outside the predicted range.` : "";
  return `Solve time: about ${duration(total)} for all ${rows.length} rows one after another, from earlier runs on this computer.${warning}`;
}

/** The plan preview's line. */
export function runTimeLine(estimate: RunTimeEstimate): string {
  const other = estimate.otherComputerRuns ? ` ${estimate.otherComputerRuns} run(s) from another computer are not counted.` : "";
  if (!estimate.available) return `Solve time: no estimate, ${estimate.reason}.${other}`;
  const check = estimate.sizeCheck;
  const warning = check && check.outcome !== "within"
    ? ` The ${check.elements}-element mesh ran ${check.outcome} than predicted from smaller meshes. The range has been widened.`
    : "";
  return `Solve time: about ${duration(estimate.seconds)} (likely ${duration(estimate.lowSeconds)} to ${duration(estimate.highSeconds)}), from ${estimate.runs} runs on this computer.${warning}${estimate.extrapolated ? " This mesh is far from their sizes, so treat it as rough: it may take longer than that." : ""}${other}`;
}
