/**
 * Why did a solve stop? A pure diagnosis of one terminal run from its recorded
 * receipt and convergence evidence, plus a *proposed* retry as a visible
 * settings diff. Nothing is solved, written or enqueued: a retry is only ever
 * previewed (an ordinary `app__queue_plan_preview` with `continueFrom` or an
 * edited study follows, with the usual approvals) and the original run is
 * never touched. Cancellation, guard stops and divergence are kept apart;
 * missing evidence reads `unknown`, never a guess.
 */
import type { Run } from './contracts';
import { loadShare, loadShareNote, rampChanges } from './loadRamp';

export type StopCause = 'succeeded' | 'cancelled' | 'guard' | 'diverged' | 'stagnated' | 'failed-without-monitor' | 'uncertain' | 'running' | 'unknown';
export interface SettingChange { path: string; from: unknown; to: unknown; reason: string }
export interface SolverDiagnosis {
  version: 1; runId: string; state: Run['state']; cause: StopCause; summary: string;
  evidence: string[];
  lastAccepted?: { step: number; time?: number; residual?: number };
  firstFailed?: { step: number; time?: number; residual?: number; criterion?: string };
  /** Per-step monitor samples against the planned settings; the monitor records one sample per solve step, not per Newton iteration. */
  correlation: { plannedTimeStep?: number; maxIteration?: number; iterationsAtFailure?: number; hitIterationCap?: boolean;
    cutbacks: { step: number; from: number; to: number }[]; smallestTimeStep?: number; note: string };
  residualTrend: 'decreasing' | 'increasing' | 'flat' | 'oscillating' | 'unavailable';
  restart: { labels: number[]; latest?: number };
  retry: { suggested: boolean; changes: SettingChange[]; continueFrom?: { runId: string; label: number }; note: string };
}

const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function trend(values: number[]): SolverDiagnosis['residualTrend'] {
  const v = values.filter(Number.isFinite);
  if (v.length < 3) return 'unavailable';
  let up = 0, down = 0, flips = 0, prev = 0;
  for (let i = 1; i < v.length; i++) {
    const d = Math.sign(v[i] - v[i - 1]);
    if (d > 0) up++; else if (d < 0) down++;
    if (d !== 0 && prev !== 0 && d !== prev) flips++;
    if (d !== 0) prev = d;
  }
  if (flips >= Math.max(2, (v.length - 1) / 3)) return 'oscillating';
  if (v[v.length - 1] > v[0] * 2 && up > down) return 'increasing';
  if (v[v.length - 1] < v[0] && down >= up) return 'decreasing';
  return Math.abs(v[v.length - 1] - v[0]) <= 1e-9 * Math.max(1, Math.abs(v[0])) ? 'flat' : 'unavailable';
}

/** A run with the evidence to diagnose it by: the freshly read monitor file when it has one, else what was saved on the run. */
export const withEvidence = (run: Run, read: NonNullable<Run['evidence']>): Run =>
  ({ ...run, evidence: read.convergence.samples.length || !run.evidence ? read : run.evidence });

export function diagnoseRun(run: Run, restartLabels: number[] = []): SolverDiagnosis {
  const samples = run.evidence?.convergence.samples ?? [];
  const monitor = run.evidence?.convergence.state ?? 'unavailable';
  const failed = samples.find(s => s.converged === false);
  const accepted = [...samples].filter(s => s.converged === true && (!failed || s.iteration < failed.iteration)).pop();
  const guard = run.receipt?.guard;
  const evidence: string[] = [];
  const residuals = samples.map(s => s.residual).filter((r): r is number => typeof r === 'number');
  const residualTrend = trend(residuals);
  let cause: StopCause;
  let summary: string;
  // An exit without error does not mean the steps converged; the monitor's verdict decides that.
  if (run.state === 'succeeded' && !failed && monitor !== 'diverged') { cause = 'succeeded'; summary = 'The run ended with exit success; numerical convergence is judged by the monitor, not the exit code.'; }
  else if (run.state === 'running' || run.state === 'waiting' || run.state === 'dispatching') { cause = 'running'; summary = `The run is ${run.state}; nothing to diagnose yet.`; }
  else if (run.state === 'uncertain') { cause = 'uncertain'; summary = 'The launch outcome is uncertain (the runner could not confirm what happened); it is never retried automatically.'; }
  else if (guard) { cause = 'guard'; summary = `A run guard stopped the run (${guard.kind}): ${guard.detail}`; evidence.push(`receipt.guard = ${guard.kind}`); }
  else if (run.state === 'cancelled') { cause = 'cancelled'; summary = 'The run was cancelled by the user or a cooperative stop; that is not a numerical failure.'; evidence.push('state = cancelled, no guard recorded'); }
  else if (failed || monitor === 'diverged') { cause = 'diverged'; summary = `The nonlinear solve did not converge at step ${failed?.iteration ?? 'unknown'}${failed?.criterion ? ` (criterion ${failed.criterion})` : ''}.`; evidence.push('convergence monitor reports converged=false'); }
  else if (samples.length >= 3 && residualTrend === 'flat') { cause = 'stagnated'; summary = 'The residual stopped changing before the run failed.'; }
  else if (run.state === 'failed' || run.state === 'blocked') { cause = 'failed-without-monitor'; summary = 'The run failed but no convergence record explains it; check the solver log.'; evidence.push(`monitor = ${monitor}`); }
  else { cause = 'unknown'; summary = 'Not enough evidence to say why the run stopped.'; }
  if (samples.length) evidence.push(`${samples.length} monitor sample(s), residual trend ${residualTrend}`);
  const labels = [...restartLabels].sort((a, b) => a - b);
  const latest = labels.length ? labels[labels.length - 1] : undefined;

  const problem = obj(run.settings) && obj(run.settings.values) && obj(run.settings.values.problem) ? run.settings.values.problem : undefined;
  const changes: SettingChange[] = [];
  const times = samples.filter(x => typeof x.time === 'number');
  const cutbacks: SolverDiagnosis['correlation']['cutbacks'] = [];
  let smallest: number | undefined;
  for (let i = 1; i < times.length; i++) {
    const dt = times[i].time! - times[i - 1].time!;
    if (dt > 0) smallest = smallest === undefined ? dt : Math.min(smallest, dt);
    if (i >= 2) { const prev = times[i - 1].time! - times[i - 2].time!; if (prev > 0 && dt > 0 && dt < prev * 0.99) cutbacks.push({ step: times[i].iteration, from: prev, to: dt }); }
  }
  const plannedDt = problem && typeof problem.timeStep === 'number' ? problem.timeStep : undefined;
  const cap = problem && typeof problem.maxIteration === 'number' ? problem.maxIteration : undefined;
  const itAtFail = failed?.nonlinearIteration;
  const hitCap = cap !== undefined && itAtFail !== undefined ? itAtFail >= cap : undefined;
  if (hitCap) evidence.push(`failed step used ${itAtFail} of ${cap} allowed nonlinear iterations`);
  if (cutbacks.length) evidence.push(`${cutbacks.length} time-step cutback(s) before the stop`);
  const correlation: SolverDiagnosis['correlation'] = {
    ...(plannedDt !== undefined ? { plannedTimeStep: plannedDt } : {}), ...(cap !== undefined ? { maxIteration: cap } : {}),
    ...(itAtFail !== undefined ? { iterationsAtFailure: itAtFail } : {}), ...(hitCap !== undefined ? { hitIterationCap: hitCap } : {}),
    cutbacks, ...(smallest !== undefined ? { smallestTimeStep: smallest } : {}),
    note: 'Derived from per-step monitor samples; per-iteration residuals are not recorded, so Newton-level stagnation or oscillation inside a step cannot be told apart.',
  };
  const ramp = cause === 'diverged' ? rampChanges(run.settings) : undefined;
  const share = loadShare(run.settings, samples);
  if (share !== undefined) { summary = `${summary} ${loadShareNote(share)}`; evidence.push(`converged load share = ${share}`); }
  if (ramp?.refused) evidence.push(ramp.refused);
  if (ramp && !ramp.refused) changes.push(...ramp.changes);
  else if (cause === 'diverged' && problem) {
    if (typeof problem.timeStep === 'number' && problem.timeStep > 0) changes.push({ path: 'values.problem.timeStep', from: problem.timeStep, to: problem.timeStep / 2, reason: 'Halve the step so each increment is smaller.' });
    if (typeof problem.maxIteration === 'number' && problem.maxIteration > 0 && hitCap !== false) changes.push({ path: 'values.problem.maxIteration', from: problem.maxIteration, to: Math.min(100, problem.maxIteration * 2), reason: 'Allow more Newton iterations per step.' });
    if (problem.lineSearch === false) changes.push({ path: 'values.problem.lineSearch', from: false, to: true, reason: 'Damp the Newton update.' });
  }
  const retryable = cause === 'diverged' || cause === 'guard' || cause === 'stagnated';
  const continueFrom = retryable && latest !== undefined ? { runId: run.id, label: latest } : undefined;
  return {
    version: 1, runId: run.id, state: run.state, cause, summary, evidence,
    ...(accepted ? { lastAccepted: { step: accepted.iteration, ...(accepted.time !== undefined ? { time: accepted.time } : {}), ...(accepted.residual !== undefined ? { residual: accepted.residual } : {}) } } : {}),
    ...(failed ? { firstFailed: { step: failed.iteration, ...(failed.time !== undefined ? { time: failed.time } : {}), ...(failed.residual !== undefined ? { residual: failed.residual } : {}), ...(typeof failed.criterion === 'string' ? { criterion: failed.criterion } : {}) } } : {}),
    correlation, residualTrend, restart: { labels, ...(latest !== undefined ? { latest } : {}) },
    retry: {
      suggested: retryable, changes, ...(continueFrom ? { continueFrom } : {}),
      note: retryable
        ? 'Proposal only. Apply these changes to a duplicate or the study case settings (reviewed and approved) and preview a new run' + (continueFrom ? ', or continue from the latest restart with app__queue_plan_preview continueFrom' : '') + '. The original run and its evidence stay unchanged.'
        : 'No retry is proposed for this cause.',
    },
  };
}
