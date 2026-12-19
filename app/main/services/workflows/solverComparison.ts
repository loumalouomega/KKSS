/**
 * Linear solver comparison bench over one declared constrained system (pure,
 * Electron-free).
 *
 * Compares supplied solve records for direct and iterative solvers and
 * preconditioners on the same matrix size and symmetry/constraint assumptions.
 * It records setup/solve times, iterations, memory, the supplied absolute true
 * residual `||b - A x||`, the derived relative residual (undefined at a zero
 * right-hand side, never divided by zero), and an optional physical observable
 * against a reference. Rankings apply only explicit residual, observable and
 * resource limits; a fast run whose accuracy check fails is reported as failed
 * and never ranked. Singular systems still get per-candidate diagnostics, but
 * ranking is withheld because a small residual alone does not establish a
 * unique solution. Nothing is solved, measured or written here.
 */
import type { AppTool } from "../chat/appTools";

export type SolverSymmetry = "symmetric" | "nonsymmetric";
export type SolverMethod = "direct" | "iterative";
export type CandidateStatus = "ranked" | "failed" | "unranked";

export interface SolverSystem {
  id?: string;
  size: number;
  symmetry: SolverSymmetry;
  constrained?: boolean;
  /** Norm `||b||` of the right-hand side; 0 means a zero right-hand side. */
  rhsNorm: number;
  singular?: boolean;
  physicalObservable?: { name: string; reference: number; unit?: string };
}

export interface SolverCandidate {
  id: string;
  solver: string;
  preconditioner?: string;
  method: SolverMethod;
  matrixSize: number;
  symmetryAssumption: SolverSymmetry;
  constrained?: boolean;
  converged?: boolean;
  setupMs: number;
  solveMs: number;
  iterations?: number;
  memoryBytes?: number;
  /** Absolute true residual norm `||b - A x||` reported for this solve. */
  finalTrueResidual: number;
  singularDetected?: boolean;
  physicalObservable?: { value: number; unit?: string };
}

export interface SolverLimits {
  relativeResidual?: number;
  absoluteResidual?: number;
  maxTotalMs?: number;
  maxMemoryBytes?: number;
  physicalObservableTolerancePercent?: number;
}

export interface SolverComparisonOptions {
  system: SolverSystem;
  candidates: SolverCandidate[];
  limits: SolverLimits;
}

export interface CandidateResult {
  id: string;
  solver: string;
  preconditioner?: string;
  method: SolverMethod;
  matrixSize: number;
  symmetryAssumption: SolverSymmetry;
  constrained: boolean | null;
  converged: boolean;
  setupMs: number;
  solveMs: number;
  totalMs: number;
  iterations: number | null;
  memoryBytes: number | null;
  finalTrueResidual: number;
  relativeResidual: number | null;
  relativeResidualReason?: string;
  checks: {
    assumptions: { ok: boolean; reasons: string[] };
    convergence: { ok: boolean; reason?: string };
    accuracy: {
      assessed: boolean;
      pass: boolean;
      relativeResidual: number | null;
      relativeLimit: number | null;
      absoluteResidual: number;
      absoluteLimit: number | null;
      reasons: string[];
    };
    observable: {
      assessed: boolean;
      pass: boolean;
      value: number | null;
      unit?: string;
      reference: number | null;
      tolerancePercent: number | null;
      relativeErrorPercent: number | null;
      reason?: string;
    };
    resources: {
      time: { limitMs: number | null; pass: boolean; reason?: string };
      memory: { limitBytes: number | null; assessed: boolean; pass: boolean; reason?: string };
    };
  };
  status: CandidateStatus;
  reasons: string[];
  rank: number | null;
}

export interface SolverRankingRow {
  rank: number;
  id: string;
  solver: string;
  preconditioner?: string;
  method: SolverMethod;
  totalMs: number;
  solveMs: number;
  finalTrueResidual: number;
  relativeResidual: number | null;
  iterations: number | null;
  memoryBytes: number | null;
}

export interface SolverComparison {
  version: 1;
  system: {
    id?: string;
    size: number;
    symmetry: SolverSymmetry;
    constrained: boolean | null;
    rhsNorm: number;
    zeroRhs: boolean;
    singular: boolean;
    physicalObservable?: { name: string; reference: number; unit?: string };
  };
  limits: SolverLimits;
  candidates: CandidateResult[];
  ranking: SolverRankingRow[];
  best: string | null;
  rankingWithheldReason?: string;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const positive = (value: unknown): value is number => finite(value) && value > 0;
const positiveInteger = (value: unknown): value is number => finite(value) && Number.isInteger(value) && value > 0;
const nonEmpty = (value: unknown, name: string, max = 160): string => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} must be a non-empty string.`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${name} is limited to ${max} characters.`);
  return text;
};
const fmt = (value: number): string => String(Number(value.toPrecision(6)));

function parseSystem(raw: unknown): SolverSystem {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("system must be an object.");
  const value = raw as Record<string, unknown>;
  if (!positiveInteger(value.size)) throw new Error("system.size must be a positive integer.");
  if (value.symmetry !== "symmetric" && value.symmetry !== "nonsymmetric") throw new Error("system.symmetry must be symmetric or nonsymmetric.");
  if (!nonNegative(value.rhsNorm)) throw new Error("system.rhsNorm must be a non-negative finite number (0 for a zero right-hand side).");
  if (value.constrained !== undefined && typeof value.constrained !== "boolean") throw new Error("system.constrained must be a boolean when given.");
  if (value.singular !== undefined && typeof value.singular !== "boolean") throw new Error("system.singular must be a boolean when given.");
  let physicalObservable: SolverSystem["physicalObservable"];
  if (value.physicalObservable !== undefined) {
    if (!value.physicalObservable || typeof value.physicalObservable !== "object" || Array.isArray(value.physicalObservable)) throw new Error("system.physicalObservable must be an object when given.");
    const obs = value.physicalObservable as Record<string, unknown>;
    const name = nonEmpty(obs.name, "system.physicalObservable.name");
    if (!finite(obs.reference)) throw new Error("system.physicalObservable.reference must be a finite number.");
    const unit = obs.unit === undefined ? undefined : nonEmpty(obs.unit, "system.physicalObservable.unit", 40);
    physicalObservable = { name, reference: obs.reference, ...(unit ? { unit } : {}) };
  }
  const id = value.id === undefined ? undefined : nonEmpty(value.id, "system.id", 120);
  return {
    ...(id ? { id } : {}),
    size: value.size,
    symmetry: value.symmetry,
    ...(value.constrained !== undefined ? { constrained: value.constrained } : {}),
    rhsNorm: value.rhsNorm,
    ...(value.singular !== undefined ? { singular: value.singular } : {}),
    ...(physicalObservable ? { physicalObservable } : {}),
  };
}

function parseLimits(raw: unknown, system: SolverSystem): SolverLimits {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("limits must be an object with explicit accuracy and/or resource limits.");
  const value = raw as Record<string, unknown>;
  if (value.relativeResidual !== undefined && !nonNegative(value.relativeResidual)) throw new Error("limits.relativeResidual must be a non-negative finite number when given.");
  if (value.absoluteResidual !== undefined && !nonNegative(value.absoluteResidual)) throw new Error("limits.absoluteResidual must be a non-negative finite number when given.");
  const relativeResidual = value.relativeResidual as number | undefined;
  const absoluteResidual = value.absoluteResidual as number | undefined;
  if (relativeResidual === undefined && absoluteResidual === undefined) throw new Error("limits needs relativeResidual or absoluteResidual as an explicit accuracy limit.");
  if (value.maxTotalMs !== undefined && !nonNegative(value.maxTotalMs)) throw new Error("limits.maxTotalMs must be a non-negative finite number when given.");
  if (value.maxMemoryBytes !== undefined && !nonNegative(value.maxMemoryBytes)) throw new Error("limits.maxMemoryBytes must be a non-negative finite number when given.");
  if (value.physicalObservableTolerancePercent !== undefined && !nonNegative(value.physicalObservableTolerancePercent)) throw new Error("limits.physicalObservableTolerancePercent must be a non-negative finite number when given.");
  const maxTotalMs = value.maxTotalMs as number | undefined;
  const maxMemoryBytes = value.maxMemoryBytes as number | undefined;
  const physicalObservableTolerancePercent = value.physicalObservableTolerancePercent as number | undefined;
  if (system.physicalObservable && physicalObservableTolerancePercent === undefined) {
    throw new Error("limits.physicalObservableTolerancePercent is required when system.physicalObservable provides a reference value.");
  }
  return {
    ...(relativeResidual !== undefined ? { relativeResidual } : {}),
    ...(absoluteResidual !== undefined ? { absoluteResidual } : {}),
    ...(maxTotalMs !== undefined ? { maxTotalMs } : {}),
    ...(maxMemoryBytes !== undefined ? { maxMemoryBytes } : {}),
    ...(physicalObservableTolerancePercent !== undefined ? { physicalObservableTolerancePercent } : {}),
  };
}

function parseCandidate(raw: unknown, index: number): SolverCandidate {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`candidates[${index}] must be an object.`);
  const value = raw as Record<string, unknown>;
  const id = nonEmpty(value.id, `candidates[${index}].id`, 120);
  const solver = nonEmpty(value.solver, `candidates[${index}].solver`, 160);
  const preconditioner = value.preconditioner === undefined ? undefined : nonEmpty(value.preconditioner, `candidates[${index}].preconditioner`, 160);
  if (value.method !== "direct" && value.method !== "iterative") throw new Error(`candidates[${index}].method must be direct or iterative.`);
  if (!positiveInteger(value.matrixSize)) throw new Error(`candidates[${index}].matrixSize must be a positive integer.`);
  if (value.symmetryAssumption !== "symmetric" && value.symmetryAssumption !== "nonsymmetric") throw new Error(`candidates[${index}].symmetryAssumption must be symmetric or nonsymmetric.`);
  if (value.constrained !== undefined && typeof value.constrained !== "boolean") throw new Error(`candidates[${index}].constrained must be a boolean when given.`);
  if (value.converged !== undefined && typeof value.converged !== "boolean") throw new Error(`candidates[${index}].converged must be a boolean when given.`);
  if (!nonNegative(value.setupMs)) throw new Error(`candidates[${index}].setupMs must be a non-negative finite number.`);
  if (!nonNegative(value.solveMs)) throw new Error(`candidates[${index}].solveMs must be a non-negative finite number.`);
  if (!Number.isFinite(value.setupMs + value.solveMs)) throw new Error(`candidates[${index}] total time setupMs + solveMs must be finite.`);
  if (!nonNegative(value.finalTrueResidual)) throw new Error(`candidates[${index}].finalTrueResidual must be a non-negative finite number.`);
  let iterations: number | undefined;
  if (value.iterations !== undefined) {
    if (!finite(value.iterations) || !Number.isInteger(value.iterations) || value.iterations < 0) throw new Error(`candidates[${index}].iterations must be a non-negative integer when given.`);
    iterations = value.iterations;
  }
  let memoryBytes: number | undefined;
  if (value.memoryBytes !== undefined) {
    if (!nonNegative(value.memoryBytes)) throw new Error(`candidates[${index}].memoryBytes must be a non-negative finite number when given.`);
    memoryBytes = value.memoryBytes;
  }
  if (value.singularDetected !== undefined && typeof value.singularDetected !== "boolean") throw new Error(`candidates[${index}].singularDetected must be a boolean when given.`);
  let physicalObservable: SolverCandidate["physicalObservable"];
  if (value.physicalObservable !== undefined) {
    if (!value.physicalObservable || typeof value.physicalObservable !== "object" || Array.isArray(value.physicalObservable)) throw new Error(`candidates[${index}].physicalObservable must be an object when given.`);
    const obs = value.physicalObservable as Record<string, unknown>;
    if (!finite(obs.value)) throw new Error(`candidates[${index}].physicalObservable.value must be a finite number.`);
    const unit = obs.unit === undefined ? undefined : nonEmpty(obs.unit, `candidates[${index}].physicalObservable.unit`, 40);
    physicalObservable = { value: obs.value, ...(unit ? { unit } : {}) };
  }
  return {
    id, solver, ...(preconditioner ? { preconditioner } : {}),
    method: value.method, matrixSize: value.matrixSize, symmetryAssumption: value.symmetryAssumption,
    ...(value.constrained !== undefined ? { constrained: value.constrained } : {}),
    ...(value.converged !== undefined ? { converged: value.converged } : {}),
    setupMs: value.setupMs, solveMs: value.solveMs,
    ...(iterations !== undefined ? { iterations } : {}),
    ...(memoryBytes !== undefined ? { memoryBytes } : {}),
    finalTrueResidual: value.finalTrueResidual,
    ...(value.singularDetected !== undefined ? { singularDetected: value.singularDetected } : {}),
    ...(physicalObservable ? { physicalObservable } : {}),
  };
}

function parseCandidates(raw: unknown): SolverCandidate[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error("candidates needs at least one solver record.");
  if (raw.length > 100) throw new Error("candidates is limited to 100 records.");
  const seen = new Set<string>();
  const out = raw.map((item, index) => {
    const candidate = parseCandidate(item, index);
    if (seen.has(candidate.id)) throw new Error(`Duplicate candidate id "${candidate.id}".`);
    seen.add(candidate.id);
    return candidate;
  });
  return out;
}

function evaluateCandidate(candidate: SolverCandidate, system: SolverSystem, limits: SolverLimits, findings: string[]): CandidateResult {
  const reasons: string[] = [];
  const assumptionReasons: string[] = [];
  if (candidate.matrixSize !== system.size) assumptionReasons.push(`matrix size ${candidate.matrixSize} differs from declared system size ${system.size}`);
  if (candidate.symmetryAssumption !== system.symmetry) assumptionReasons.push(`symmetry assumption "${candidate.symmetryAssumption}" differs from declared system symmetry "${system.symmetry}"`);
  if (candidate.constrained !== undefined && system.constrained !== undefined && candidate.constrained !== system.constrained) {
    assumptionReasons.push(`constraint assumption ${candidate.constrained} differs from declared system constrained=${system.constrained}`);
  }
  if (assumptionReasons.length) reasons.push(...assumptionReasons);

  const convergenceReason = candidate.converged === false ? "solver reported non-convergence"
    : candidate.singularDetected === true ? "solver reported a singular matrix"
    : undefined;
  if (convergenceReason) reasons.push(convergenceReason);

  const totalMs = candidate.setupMs + candidate.solveMs;
  const zeroRhs = system.rhsNorm === 0;
  let relativeResidual: number | null = null;
  let relativeResidualReason: string | undefined;
  if (zeroRhs) {
    relativeResidualReason = "Zero right-hand side: relative residual is undefined and was not divided by zero.";
  } else {
    const ratio = candidate.finalTrueResidual / system.rhsNorm;
    if (Number.isFinite(ratio)) relativeResidual = ratio;
    else relativeResidualReason = "Relative residual overflowed the finite number range.";
  }

  const accuracyReasons: string[] = [];
  const relativeLimit = limits.relativeResidual ?? null;
  const absoluteLimit = limits.absoluteResidual ?? null;
  let assessedRelative = false;
  let assessedAbsolute = false;
  if (!zeroRhs && relativeLimit !== null && relativeResidual !== null) {
    assessedRelative = true;
    if (relativeResidual > relativeLimit) {
      accuracyReasons.push(`relative residual ${fmt(relativeResidual)} exceeds limit ${fmt(relativeLimit)}`);
    }
  }
  if (absoluteLimit !== null) {
    assessedAbsolute = true;
    if (candidate.finalTrueResidual > absoluteLimit) {
      accuracyReasons.push(`absolute residual ${fmt(candidate.finalTrueResidual)} exceeds limit ${fmt(absoluteLimit)}`);
    }
  }
  const accuracyAssessed = assessedRelative || assessedAbsolute;
  if (!accuracyAssessed) {
    if (zeroRhs) accuracyReasons.push("Zero right-hand side needs an absoluteResidual limit; the supplied relativeResidual limit is not applicable.");
    else accuracyReasons.push("No applicable residual limit was supplied.");
  }
  const accuracyPass = accuracyAssessed && accuracyReasons.length === 0;
  if (accuracyReasons.length) reasons.push(...accuracyReasons);

  const reference = system.physicalObservable;
  let observable: CandidateResult["checks"]["observable"] = {
    assessed: false, pass: true, value: candidate.physicalObservable?.value ?? null,
    ...(candidate.physicalObservable?.unit ? { unit: candidate.physicalObservable.unit } : {}),
    reference: reference?.reference ?? null,
    tolerancePercent: limits.physicalObservableTolerancePercent ?? null,
    relativeErrorPercent: null,
  };
  let observableFailed = false;
  let observableUnranked = false;
  if (reference) {
    const tolerance = limits.physicalObservableTolerancePercent!;
    if (!candidate.physicalObservable) {
      const reason = "physical observable was not reported for this candidate.";
      observable = { ...observable, assessed: true, pass: false, reason };
      reasons.push(reason);
      observableFailed = true;
    } else if (candidate.physicalObservable.unit && reference.unit && candidate.physicalObservable.unit !== reference.unit) {
      const reason = `physical observable unit "${candidate.physicalObservable.unit}" differs from reference unit "${reference.unit}".`;
      observable = { ...observable, assessed: true, pass: false, reason };
      reasons.push(reason);
      observableFailed = true;
    } else if (reference.reference === 0) {
      const reason = "Physical observable reference is zero: percentage tolerance is undefined and was not divided by zero.";
      observable = { ...observable, assessed: false, pass: false, reason };
      reasons.push(reason);
      observableUnranked = true;
    } else {
      const relativeErrorPercent = (Math.abs(candidate.physicalObservable.value - reference.reference) / Math.abs(reference.reference)) * 100;
      const pass = relativeErrorPercent <= tolerance;
      const reason = pass ? undefined : `physical observable relative error ${fmt(relativeErrorPercent)}% exceeds tolerance ${fmt(tolerance)}%`;
      observable = { ...observable, assessed: true, pass, relativeErrorPercent, ...(reason ? { reason } : {}) };
      if (reason) {
        reasons.push(reason);
        observableFailed = true;
      }
    }
  }

  const timeCheck = {
    limitMs: limits.maxTotalMs ?? null,
    pass: limits.maxTotalMs === undefined || totalMs <= limits.maxTotalMs,
    ...(limits.maxTotalMs !== undefined && totalMs > limits.maxTotalMs
      ? { reason: `total time ${fmt(totalMs)} ms exceeds limit ${fmt(limits.maxTotalMs)} ms` } : {}),
  };
  if (timeCheck.reason) reasons.push(timeCheck.reason);

  let memoryAssessed = true;
  let memoryPass = true;
  let memoryReason: string | undefined;
  if (limits.maxMemoryBytes !== undefined) {
    if (candidate.memoryBytes === undefined) {
      memoryAssessed = false;
      memoryPass = false;
      memoryReason = "maxMemoryBytes was supplied but this candidate did not report memoryBytes.";
      reasons.push(memoryReason);
    } else if (candidate.memoryBytes > limits.maxMemoryBytes) {
      memoryPass = false;
      memoryReason = `memory ${candidate.memoryBytes} bytes exceeds limit ${limits.maxMemoryBytes} bytes`;
      reasons.push(memoryReason);
    }
  }
  const memoryCheck = { limitBytes: limits.maxMemoryBytes ?? null, assessed: memoryAssessed, pass: memoryPass, ...(memoryReason ? { reason: memoryReason } : {}) };

  if (candidate.memoryBytes === undefined && limits.maxMemoryBytes === undefined) {
    findings.push(`Candidate ${candidate.id} did not report memoryBytes; memory remains unavailable (null).`);
  }
  if (candidate.method === "iterative" && candidate.iterations === undefined) {
    findings.push(`Iterative candidate ${candidate.id} did not report an iteration count.`);
  }

  const memoryMissing = limits.maxMemoryBytes !== undefined && candidate.memoryBytes === undefined;
  const failed = assumptionReasons.length > 0 || !!convergenceReason
    || (accuracyAssessed && !accuracyPass)
    || observableFailed
    || !timeCheck.pass
    || (limits.maxMemoryBytes !== undefined && candidate.memoryBytes !== undefined && !memoryPass);
  // Missing memory under an explicit limit, an unassessable residual limit or
  // a zero observable reference leaves the candidate unrankable rather than
  // claiming the candidate passed or failed a check it had no data for.
  const missingRequiredMetric = !accuracyAssessed || observableUnranked || memoryMissing;
  let status: CandidateStatus;
  if (failed) status = "failed";
  else if (missingRequiredMetric) status = "unranked";
  else status = "ranked";

  return {
    id: candidate.id,
    solver: candidate.solver,
    ...(candidate.preconditioner ? { preconditioner: candidate.preconditioner } : {}),
    method: candidate.method,
    matrixSize: candidate.matrixSize,
    symmetryAssumption: candidate.symmetryAssumption,
    constrained: candidate.constrained ?? null,
    converged: candidate.converged ?? true,
    setupMs: candidate.setupMs,
    solveMs: candidate.solveMs,
    totalMs,
    iterations: candidate.iterations ?? null,
    memoryBytes: candidate.memoryBytes ?? null,
    finalTrueResidual: candidate.finalTrueResidual,
    relativeResidual,
    ...(relativeResidualReason ? { relativeResidualReason } : {}),
    checks: {
      assumptions: { ok: assumptionReasons.length === 0, reasons: assumptionReasons },
      convergence: { ok: !convergenceReason, ...(convergenceReason ? { reason: convergenceReason } : {}) },
      accuracy: {
        assessed: accuracyAssessed, pass: accuracyPass,
        relativeResidual, relativeLimit,
        absoluteResidual: candidate.finalTrueResidual, absoluteLimit,
        reasons: accuracyReasons,
      },
      observable,
      resources: { time: timeCheck, memory: memoryCheck },
    },
    status,
    reasons: [...new Set(reasons)],
    rank: null,
  };
}

export function compareSolvers(options: SolverComparisonOptions): SolverComparison {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Solver comparison arguments must be an object.");
  const system = parseSystem(options.system);
  const limits = parseLimits(options.limits, system);
  const candidates = parseCandidates(options.candidates);
  const findings: string[] = [];
  const zeroRhs = system.rhsNorm === 0;
  const singular = system.singular === true;
  if (zeroRhs) findings.push("System has a zero right-hand side: relative residuals are undefined; accuracy requires limits.absoluteResidual.");
  if (singular) findings.push(`System ${system.id ?? "(unnamed)"} is declared singular: a small true residual does not establish a unique solution; ranking is withheld.`);
  if (system.symmetry === "nonsymmetric" && candidates.some(candidate => candidate.symmetryAssumption === "symmetric")) {
    findings.push("At least one candidate assumes a symmetric system although system.symmetry is nonsymmetric; it is not ranked.");
  }

  const results = candidates.map(candidate => evaluateCandidate(candidate, system, limits, findings));

  let rankingWithheldReason: string | undefined;
  if (singular) {
    rankingWithheldReason = "Declared singular system: ranking is withheld because a small true residual or matching observable does not establish a unique solution.";
    for (const result of results) {
      if (result.status === "ranked") {
        result.status = "unranked";
        result.reasons = [...new Set([...result.reasons, rankingWithheldReason])];
      }
    }
  }

  const eligible = results.filter(result => result.status === "ranked");
  eligible.sort((a, b) =>
    a.totalMs - b.totalMs
    || a.solveMs - b.solveMs
    || a.finalTrueResidual - b.finalTrueResidual
    || a.id.localeCompare(b.id)
  );
  const ranking: SolverRankingRow[] = eligible.map((result, index) => {
    result.rank = index + 1;
    return {
      rank: index + 1,
      id: result.id,
      solver: result.solver,
      ...(result.preconditioner ? { preconditioner: result.preconditioner } : {}),
      method: result.method,
      totalMs: result.totalMs,
      solveMs: result.solveMs,
      finalTrueResidual: result.finalTrueResidual,
      relativeResidual: result.relativeResidual,
      iterations: result.iterations,
      memoryBytes: result.memoryBytes,
    };
  });

  if (!singular && ranking.length === 0) findings.push("No candidate passed every explicit accuracy, observable and resource check; ranking is empty.");
  if (results.every(result => result.memoryBytes === null) && limits.maxMemoryBytes === undefined) {
    findings.push("No candidate reported memoryBytes; memory stays null rather than zero.");
  }
  if (results.some(result => result.method === "iterative" && result.iterations === null)) {
    const missing = results.filter(result => result.method === "iterative" && result.iterations === null).map(result => result.id);
    findings.push(`Iteration counts are missing for iterative candidate(s): ${missing.join(", ")}.`);
  }

  return {
    version: 1,
    system: {
      ...(system.id ? { id: system.id } : {}),
      size: system.size,
      symmetry: system.symmetry,
      constrained: system.constrained ?? null,
      rhsNorm: system.rhsNorm,
      zeroRhs,
      singular,
      ...(system.physicalObservable ? { physicalObservable: system.physicalObservable } : {}),
    },
    limits,
    candidates: results,
    ranking,
    best: ranking[0]?.id ?? null,
    ...(rankingWithheldReason ? { rankingWithheldReason } : {}),
    findings: [...new Set(findings)],
    formula: "relativeResidual = ||b - A x|| / ||b|| (undefined when ||b|| = 0); totalMs = setupMs + solveMs; physicalObservable relativeErrorPercent = |value - reference| / |reference| × 100; a candidate is ranked only when matrix size, symmetry and constraint assumptions match the declared system, it converged, every supplied residual/observable/resource limit passes, and the declared system is not singular; ranking orders eligible candidates by totalMs ascending, then solveMs, finalTrueResidual and id.",
    assumptions: [
      "finalTrueResidual is the absolute true residual norm ||b - A x|| measured by the solver or an external probe, not a preconditioned residual; candidates that report a different definition cannot be compared by this tool.",
      "Every candidate was run on the same declared constrained system (same matrix size, symmetry and optional constraint assumption); differing matrix sizes or symmetry assumptions are rejected rather than reconciled.",
      "Setup and solve times are wall-clock measurements in the same unit (ms); totalMs is their sum. Iterations and memoryBytes are recorded only when supplied and remain null otherwise (never zero-filled).",
      "A physical observable is compared only against the declared reference value with an explicit percentage tolerance and matching units; a zero reference leaves percentage error undefined.",
      "A zero right-hand side has no relative residual denominator; accuracy then requires an absoluteResidual limit. A declared singular system is reported with per-candidate diagnostics but never ranked on residual alone.",
    ],
    exclusions: [
      "No matrix is assembled, no linear solve is run and no residual is recomputed here; the tool compares supplied records only.",
      "Missing setup/solve times, residual, iterations or memory are not inferred from other candidates; missing memory under an explicit limit leaves the candidate unranked.",
      "Different right-hand sides, matrices or solver settings are not compared or normalized; a singular system is not regularized or pseudo-solved.",
      "A ranking is a comparison under the supplied limits and measurements, not a proof of accuracy, convergence or numerical stability for other systems.",
    ],
  };
}

export function solverComparisonTool(): AppTool {
  return {
    name: "app__run_solver_comparison",
    description:
      "Read-only linear solver comparison on one declared constrained system: requires matching matrix size and symmetry/constraint assumptions, records direct/iterative solver and preconditioner, setupMs, solveMs (totalMs = setup+solve), iterations, memoryBytes, absolute finalTrueResidual and derived relativeResidual (null with reason at a zero right-hand side, never divided by zero), and an optional physical observable with unit and percentage tolerance. Ranks only candidates passing every explicit residual, observable and resource limit, fastest first; a fast but inaccurate solve is reported as failed and never ranked. A declared singular system returns per-candidate diagnostics with ranking withheld; missing optional metrics stay null. Never solves, measures or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["system", "candidates", "limits"],
      properties: {
        system: {
          type: "object", additionalProperties: false, required: ["size", "symmetry", "rhsNorm"],
          properties: {
            id: { type: "string", minLength: 1 },
            size: { type: "integer", minimum: 1 },
            symmetry: { type: "string", enum: ["symmetric", "nonsymmetric"] },
            constrained: { type: "boolean" },
            rhsNorm: { type: "number", minimum: 0, description: "Norm ||b|| of the right-hand side; 0 means a zero right-hand side." },
            singular: { type: "boolean" },
            physicalObservable: {
              type: "object", additionalProperties: false, required: ["name", "reference"],
              properties: { name: { type: "string", minLength: 1 }, reference: { type: "number" }, unit: { type: "string" } },
            },
          },
        },
        candidates: {
          type: "array", minItems: 1, maxItems: 100,
          items: {
            type: "object", additionalProperties: false, required: ["id", "solver", "method", "matrixSize", "symmetryAssumption", "setupMs", "solveMs", "finalTrueResidual"],
            properties: {
              id: { type: "string", minLength: 1 },
              solver: { type: "string", minLength: 1 },
              preconditioner: { type: "string", minLength: 1 },
              method: { type: "string", enum: ["direct", "iterative"] },
              matrixSize: { type: "integer", minimum: 1 },
              symmetryAssumption: { type: "string", enum: ["symmetric", "nonsymmetric"] },
              constrained: { type: "boolean" },
              converged: { type: "boolean" },
              setupMs: { type: "number", minimum: 0 },
              solveMs: { type: "number", minimum: 0 },
              iterations: { type: "integer", minimum: 0 },
              memoryBytes: { type: "number", minimum: 0 },
              finalTrueResidual: { type: "number", minimum: 0, description: "Absolute true residual norm ||b - A x||." },
              singularDetected: { type: "boolean" },
              physicalObservable: {
                type: "object", additionalProperties: false, required: ["value"],
                properties: { value: { type: "number" }, unit: { type: "string" } },
              },
            },
          },
        },
        limits: {
          type: "object", additionalProperties: false,
          properties: {
            relativeResidual: { type: "number", minimum: 0 },
            absoluteResidual: { type: "number", minimum: 0 },
            maxTotalMs: { type: "number", minimum: 0 },
            maxMemoryBytes: { type: "number", minimum: 0 },
            physicalObservableTolerancePercent: { type: "number", minimum: 0 },
          },
        },
      },
    },
    invoke: async (args) => compareSolvers(args as unknown as SolverComparisonOptions),
  };
}
