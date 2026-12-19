/**
 * Partitioned coupling convergence diagnostics over explicit interface
 * exchange timelines (pure, Electron-free).
 *
 * Compares fixed-relaxation and supported acceleration schemes (Aitken,
 * IQN-ILS, MVQN) at equal time steps, summarizing interface residual traces,
 * subiterations, accepted/rejected attempts, work imbalance between
 * participants, rollback verification (both participants return to the same
 * last accepted time), the first inconsistent exchange, and a reviewed retry
 * proposal from the last common accepted time. Residuals, subiterations and
 * work imbalance are plotted together in an inline SVG. Nothing is solved,
 * stepped or written.
 */
import type { AppTool } from "../chat/appTools";

export type CouplingSchemeKind = "fixed-relaxation" | "aitken" | "iqn-ils" | "mvqn";
export type CouplingOutcome = "accepted" | "rejected" | "diverged" | "incomplete";
export interface CouplingExchangeInput {
  subiteration: number;
  residual: number;
  fluidTime?: number;
  structureTime?: number;
  consistent?: boolean;
  fluidWork?: number;
  structureWork?: number;
}
export interface CouplingAttemptInput {
  attempt: number;
  outcome: CouplingOutcome;
  stopReason?: string;
  rollback?: { fluidTime: number; structureTime: number };
  exchanges: CouplingExchangeInput[];
}
export interface CouplingStepInput {
  timeStep: number;
  fromTime: number;
  toTime: number;
  attempts: CouplingAttemptInput[];
}
export interface CouplingSchemeInput {
  id: string;
  scheme: CouplingSchemeKind;
  relaxationFactor?: number;
  steps: CouplingStepInput[];
}
export interface PartitionedCouplingOptions {
  schemes: CouplingSchemeInput[];
  convergenceTolerance?: number;
  timeTolerance?: number;
}
export interface InconsistentExchange {
  schemeId: string;
  stepKey: string;
  attempt: number;
  subiteration: number;
  residual: number;
  fluidTime: number | null;
  structureTime: number | null;
  reason: string;
}
export interface RollbackCheck {
  schemeId: string;
  stepKey: string;
  attempt: number;
  outcome: CouplingOutcome;
  required: boolean;
  rollbackPresent: boolean;
  fluidTime: number | null;
  structureTime: number | null;
  expectedTime: number | null;
  verified: boolean | null;
  reason?: string;
}
export interface WorkSummary {
  available: boolean;
  reason?: string;
  fluidWork: number | null;
  structureWork: number | null;
  totalWork: number | null;
  imbalanceRatio: number | null;
  relativeImbalance: number | null;
  imbalanceReason?: string;
}
export interface AttemptResult {
  attempt: number;
  outcome: CouplingOutcome;
  stopReason: string | null;
  converged: boolean;
  subiterationCount: number;
  residualFirst: number;
  residualLast: number;
  residualMin: number;
  residualMax: number;
  residualTrace: Array<{ subiteration: number; residual: number }>;
  inconsistentExchanges: InconsistentExchange[];
  rollbackCheck: RollbackCheck | null;
  work: WorkSummary;
  findings: string[];
}
export interface StepResult {
  key: string;
  fromTime: number;
  toTime: number;
  timeStep: number;
  attemptCount: number;
  attempts: AttemptResult[];
  acceptedAttempt: number | null;
  acceptedResidual: number | null;
  acceptedSubiterations: number | null;
  acceptedConverged: boolean | null;
  rejectedAttempts: number;
  divergedAttempts: number;
  rollbacksChecked: number;
  rollbacksVerified: number;
  allRollbacksReconciled: boolean;
  inconsistentExchanges: InconsistentExchange[];
  work: WorkSummary;
  passed: boolean;
  findings: string[];
}
export interface RetryProposal {
  required: true;
  schemeId: string;
  stepKey: string;
  attempt: number;
  subiteration: number | null;
  fromTime: number;
  action: "review and retry from last common accepted time";
  reason: string;
}
export interface SchemeResult {
  id: string;
  scheme: CouplingSchemeKind;
  relaxationFactor: number | null;
  acceleration: boolean;
  steps: StepResult[];
  summary: {
    totalSteps: number;
    acceptedSteps: number;
    rejectedAttempts: number;
    divergedAttempts: number;
    incompleteAttempts: number;
    totalAttempts: number;
    acceptedSubiterations: number;
    meanAcceptedSubiterations: number;
    maxAcceptedSubiterations: number;
    acceptedExchanges: number;
    allStepsPassed: boolean;
    rollbacksChecked: number;
    rollbacksVerified: number;
    allRollbacksReconciled: boolean;
    inconsistentExchanges: InconsistentExchange[];
    firstInconsistentExchange: InconsistentExchange | null;
    retryProposal: RetryProposal | null;
    work: WorkSummary;
  };
  findings: string[];
}
export interface SchemeComparison {
  baseSchemeId: string;
  otherSchemeId: string;
  equalTimeSteps: boolean;
  matchedStepKeys: string[];
  comparedStepKeys: string[];
  baseAcceptedSubiterations: number | null;
  otherAcceptedSubiterations: number | null;
  baseMeanSubiterations: number | null;
  otherMeanSubiterations: number | null;
  subiterationDifference: number | null;
  subiterationChangePercent: number | null;
  baseWork: WorkSummary;
  otherWork: WorkSummary;
  workDifference: number | null;
  workChangePercent: number | null;
  baseAllStepsPassed: boolean;
  otherAllStepsPassed: boolean;
  fasterScheme: "base" | "other" | "tie" | null;
  reason?: string;
}
export interface ResidualTrace {
  schemeId: string;
  scheme: CouplingSchemeKind;
  stepKey: string;
  attempt: number;
  outcome: CouplingOutcome;
  points: Array<{ subiteration: number; residual: number }>;
}
export interface PartitionedCouplingReport {
  version: 1;
  settings: { convergenceTolerance: number; timeTolerance: number; baseSchemeId: string };
  stepGrid: {
    baseSchemeId: string;
    equalTimeSteps: boolean;
    keys: string[];
    issues: string[];
  };
  schemes: SchemeResult[];
  comparisons: SchemeComparison[];
  focusStep: { key: string; fromTime: number | null; toTime: number | null; timeStep: number | null } | null;
  residualTraces: ResidualTrace[];
  firstInconsistentExchange: InconsistentExchange | null;
  retryProposal: RetryProposal | null;
  allRollbacksReconciled: boolean;
  allSchemesPassed: boolean;
  plotSvg: string;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const SCHEME_KINDS: CouplingSchemeKind[] = ["fixed-relaxation", "aitken", "iqn-ils", "mvqn"];
const OUTCOMES: CouplingOutcome[] = ["accepted", "rejected", "diverged", "incomplete"];
const COLORS = ["#1f6feb", "#bf3989", "#2da44e", "#8250df", "#d29922", "#cf222e"];

function parseString(value: unknown, path: string, maxLength = 120): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function closeTime(a: number, b: number, tolerance: number): boolean {
  return Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(a), Math.abs(b));
}
function stepKeyOf(step: { fromTime: number; toTime: number; timeStep: number }): string {
  return `${round(step.fromTime)}|${round(step.toTime)}|${round(step.timeStep)}`;
}
function unavailableWork(reason: string): WorkSummary {
  return {
    available: false, reason, fluidWork: null, structureWork: null, totalWork: null,
    imbalanceRatio: null, relativeImbalance: null, imbalanceReason: reason,
  };
}
function summarizeWork(exchanges: Array<{ fluidWork?: number; structureWork?: number }>): WorkSummary {
  if (exchanges.length === 0) return unavailableWork("No exchanges are available.");
  let fluidWork = 0, structureWork = 0;
  for (let i = 0; i < exchanges.length; i++) {
    const exchange = exchanges[i];
    if (exchange.fluidWork === undefined || exchange.structureWork === undefined) {
      return unavailableWork(`Work is missing on at least one exchange (index ${i}); both fluidWork and structureWork are required.`);
    }
    fluidWork += exchange.fluidWork;
    structureWork += exchange.structureWork;
  }
  const totalWork = fluidWork + structureWork;
  const maxWork = Math.max(fluidWork, structureWork);
  const minWork = Math.min(fluidWork, structureWork);
  let imbalanceRatio: number | null;
  let imbalanceReason: string | undefined;
  if (minWork > 1e-12) imbalanceRatio = round(maxWork / minWork);
  else if (maxWork <= 1e-12) imbalanceRatio = 1;
  else { imbalanceRatio = null; imbalanceReason = "One participant reported zero work; ratio is undefined."; }
  const relativeImbalance = maxWork <= 1e-12 ? 0 : round(Math.abs(fluidWork - structureWork) / maxWork);
  return {
    available: true, fluidWork: round(fluidWork), structureWork: round(structureWork), totalWork: round(totalWork),
    imbalanceRatio, relativeImbalance, ...(imbalanceReason ? { imbalanceReason } : {}),
  };
}
function combineWorkSummaries(summaries: WorkSummary[]): WorkSummary {
  const unavailable = summaries.find(summary => !summary.available);
  if (unavailable) return unavailableWork(unavailable.reason ?? "Work is unavailable for part of the timeline.");
  if (summaries.length === 0) return unavailableWork("No work summaries are available.");
  const fluidWork = summaries.reduce((sum, item) => sum + (item.fluidWork ?? 0), 0);
  const structureWork = summaries.reduce((sum, item) => sum + (item.structureWork ?? 0), 0);
  const totalWork = fluidWork + structureWork;
  const maxWork = Math.max(fluidWork, structureWork);
  const minWork = Math.min(fluidWork, structureWork);
  let imbalanceRatio: number | null;
  let imbalanceReason: string | undefined;
  if (minWork > 1e-12) imbalanceRatio = round(maxWork / minWork);
  else if (maxWork <= 1e-12) imbalanceRatio = 1;
  else { imbalanceRatio = null; imbalanceReason = "One participant reported zero work; ratio is undefined."; }
  return {
    available: true, fluidWork: round(fluidWork), structureWork: round(structureWork), totalWork: round(totalWork),
    imbalanceRatio, relativeImbalance: maxWork <= 1e-12 ? 0 : round(Math.abs(fluidWork - structureWork) / maxWork),
    ...(imbalanceReason ? { imbalanceReason } : {}),
  };
}

export function analyzePartitionedCoupling(options: PartitionedCouplingOptions): PartitionedCouplingReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Partitioned-coupling arguments must be an object.");
  const convergenceTolerance = options.convergenceTolerance === undefined ? 1e-6 : options.convergenceTolerance;
  if (!positive(convergenceTolerance)) throw new Error("convergenceTolerance must be a positive finite number.");
  const timeTolerance = options.timeTolerance === undefined ? 1e-9 : options.timeTolerance;
  if (!nonNegative(timeTolerance)) throw new Error("timeTolerance must be a non-negative finite number.");
  if (!Array.isArray(options.schemes) || options.schemes.length < 1) throw new Error("schemes needs at least one coupling scheme.");
  if (options.schemes.length > 20) throw new Error("schemes is limited to 20 entries.");

  const findings: string[] = [];
  const parsedSchemes = options.schemes.map((raw, schemeIndex) => {
    const path = `schemes[${schemeIndex}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 80);
    if (!SCHEME_KINDS.includes(record.scheme as CouplingSchemeKind)) throw new Error(`${path}.scheme must be fixed-relaxation, aitken, iqn-ils or mvqn.`);
    const scheme = record.scheme as CouplingSchemeKind;
    let relaxationFactor: number | null = null;
    if (record.relaxationFactor !== undefined) {
      if (!finite(record.relaxationFactor) || !(record.relaxationFactor > 0 && record.relaxationFactor <= 1)) throw new Error(`${path}.relaxationFactor must be in (0, 1] when given.`);
      relaxationFactor = record.relaxationFactor as number;
    }
    if (scheme === "fixed-relaxation" && relaxationFactor === null) throw new Error(`${path}.relaxationFactor is required for fixed-relaxation.`);
    if (scheme !== "fixed-relaxation" && relaxationFactor !== null) throw new Error(`${path}.relaxationFactor is only valid for fixed-relaxation schemes.`);
    if (!Array.isArray(record.steps) || record.steps.length < 1) throw new Error(`${path}.steps needs at least one step.`);
    if (record.steps.length > 2000) throw new Error(`${path}.steps is limited to 2000 entries.`);
    let previousFrom: number | null = null;
    let previousTo: number | null = null;
    const stepKeys = new Set<string>();
    const steps = record.steps.map((stepRaw, stepIndex) => {
      const stepPath = `${path}.steps[${stepIndex}]`;
      if (!stepRaw || typeof stepRaw !== "object" || Array.isArray(stepRaw)) throw new Error(`${stepPath} must be an object.`);
      const stepRecord = stepRaw as unknown as Record<string, unknown>;
      if (!positive(stepRecord.timeStep)) throw new Error(`${stepPath}.timeStep must be a positive finite number.`);
      if (!finite(stepRecord.fromTime)) throw new Error(`${stepPath}.fromTime must be a finite number.`);
      if (!finite(stepRecord.toTime)) throw new Error(`${stepPath}.toTime must be a finite number.`);
      const timeStep = stepRecord.timeStep as number, fromTime = stepRecord.fromTime as number, toTime = stepRecord.toTime as number;
      if (!(toTime > fromTime)) throw new Error(`${stepPath}.toTime must be greater than fromTime.`);
      if (!closeTime(toTime - fromTime, timeStep, timeTolerance)) throw new Error(`${stepPath}: toTime - fromTime (${toTime - fromTime}) must equal timeStep (${timeStep}) within tolerance.`);
      if (previousFrom !== null && !(fromTime > previousFrom!)) throw new Error(`${stepPath}.fromTime must be strictly increasing across steps.`);
      if (previousTo !== null && !(toTime > previousTo!)) throw new Error(`${stepPath}.toTime must be strictly increasing across steps.`);
      previousFrom = fromTime;
      previousTo = toTime;
      const key = stepKeyOf({ fromTime, toTime, timeStep });
      if (stepKeys.has(key)) throw new Error(`${stepPath} duplicates time step key "${key}".`);
      stepKeys.add(key);
      if (!Array.isArray(stepRecord.attempts) || stepRecord.attempts.length < 1) throw new Error(`${stepPath}.attempts needs at least one attempt.`);
      if (stepRecord.attempts.length > 100) throw new Error(`${stepPath}.attempts is limited to 100 entries.`);
      const attemptNumbers = new Set<number>();
      let acceptedCount = 0;
      const attempts = stepRecord.attempts.map((attemptRaw, attemptIndex) => {
        const attemptPath = `${stepPath}.attempts[${attemptIndex}]`;
        if (!attemptRaw || typeof attemptRaw !== "object" || Array.isArray(attemptRaw)) throw new Error(`${attemptPath} must be an object.`);
        const attemptRecord = attemptRaw as unknown as Record<string, unknown>;
        if (!finite(attemptRecord.attempt) || !Number.isInteger(attemptRecord.attempt) || attemptRecord.attempt < 1) throw new Error(`${attemptPath}.attempt must be a positive integer.`);
        if (attemptNumbers.has(attemptRecord.attempt as number)) throw new Error(`${stepPath}.attempts repeats attempt ${attemptRecord.attempt}.`);
        attemptNumbers.add(attemptRecord.attempt as number);
        if (!OUTCOMES.includes(attemptRecord.outcome as CouplingOutcome)) throw new Error(`${attemptPath}.outcome must be accepted, rejected, diverged or incomplete.`);
        if (attemptRecord.outcome === "accepted") acceptedCount++;
        let stopReason: string | null = null;
        if (attemptRecord.stopReason !== undefined) stopReason = parseString(attemptRecord.stopReason, `${attemptPath}.stopReason`, 120);
        let rollback: { fluidTime: number; structureTime: number } | undefined;
        if (attemptRecord.rollback !== undefined) {
          if (!attemptRecord.rollback || typeof attemptRecord.rollback !== "object" || Array.isArray(attemptRecord.rollback)) throw new Error(`${attemptPath}.rollback must be an object when given.`);
          const rollbackRecord = attemptRecord.rollback as unknown as Record<string, unknown>;
          if (!finite(rollbackRecord.fluidTime)) throw new Error(`${attemptPath}.rollback.fluidTime must be a finite number.`);
          if (!finite(rollbackRecord.structureTime)) throw new Error(`${attemptPath}.rollback.structureTime must be a finite number.`);
          rollback = { fluidTime: rollbackRecord.fluidTime as number, structureTime: rollbackRecord.structureTime as number };
        }
        if (!Array.isArray(attemptRecord.exchanges) || attemptRecord.exchanges.length < 1) throw new Error(`${attemptPath}.exchanges needs at least one exchange.`);
        if (attemptRecord.exchanges.length > 10000) throw new Error(`${attemptPath}.exchanges is limited to 10000 entries.`);
        let previousSubiteration = 0;
        const exchanges = attemptRecord.exchanges.map((exchangeRaw, exchangeIndex) => {
          const exchangePath = `${attemptPath}.exchanges[${exchangeIndex}]`;
          if (!exchangeRaw || typeof exchangeRaw !== "object" || Array.isArray(exchangeRaw)) throw new Error(`${exchangePath} must be an object.`);
          const exchangeRecord = exchangeRaw as unknown as Record<string, unknown>;
          if (!finite(exchangeRecord.subiteration) || !Number.isInteger(exchangeRecord.subiteration) || exchangeRecord.subiteration < 1) throw new Error(`${exchangePath}.subiteration must be a positive integer.`);
          if (!(exchangeRecord.subiteration > previousSubiteration)) throw new Error(`${attemptPath}.exchanges subiteration numbers must be strictly increasing.`);
          previousSubiteration = exchangeRecord.subiteration as number;
          if (!nonNegative(exchangeRecord.residual)) throw new Error(`${exchangePath}.residual must be a non-negative finite number.`);
          const hasFluid = exchangeRecord.fluidTime !== undefined, hasStructure = exchangeRecord.structureTime !== undefined;
          if (hasFluid !== hasStructure) throw new Error(`${exchangePath}: fluidTime and structureTime must be provided together.`);
          if (hasFluid && (!finite(exchangeRecord.fluidTime) || !finite(exchangeRecord.structureTime))) throw new Error(`${exchangePath}: fluidTime and structureTime must be finite numbers.`);
          if (exchangeRecord.consistent !== undefined && typeof exchangeRecord.consistent !== "boolean") throw new Error(`${exchangePath}.consistent must be a boolean when given.`);
          for (const key of ["fluidWork", "structureWork"] as const) {
            if (exchangeRecord[key] !== undefined && !nonNegative(exchangeRecord[key])) throw new Error(`${exchangePath}.${key} must be a non-negative finite number when given.`);
          }
          return {
            subiteration: exchangeRecord.subiteration as number,
            residual: exchangeRecord.residual as number,
            ...(hasFluid ? { fluidTime: exchangeRecord.fluidTime as number } : {}),
            ...(hasFluid ? { structureTime: exchangeRecord.structureTime as number } : {}),
            ...(exchangeRecord.consistent !== undefined ? { consistent: exchangeRecord.consistent as boolean } : {}),
            ...(exchangeRecord.fluidWork !== undefined ? { fluidWork: exchangeRecord.fluidWork as number } : {}),
            ...(exchangeRecord.structureWork !== undefined ? { structureWork: exchangeRecord.structureWork as number } : {}),
          };
        });
        return {
          attempt: attemptRecord.attempt as number,
          outcome: attemptRecord.outcome as CouplingOutcome,
          stopReason,
          ...(rollback ? { rollback } : {}),
          exchanges,
        };
      });
      if (acceptedCount > 1) throw new Error(`${stepPath} has more than one accepted attempt.`);
      attempts.sort((a, b) => a.attempt - b.attempt);
      return { timeStep, fromTime, toTime, key, attempts };
    });
    return { id, scheme, relaxationFactor, steps };
  });
  const seenSchemeIds = new Set<string>();
  for (const scheme of parsedSchemes) {
    if (seenSchemeIds.has(scheme.id)) throw new Error(`Duplicate scheme id "${scheme.id}".`);
    seenSchemeIds.add(scheme.id);
  }

  const baseScheme = parsedSchemes.find(scheme => scheme.scheme === "fixed-relaxation") ?? parsedSchemes[0];
  const baseKeys = baseScheme.steps.map(step => step.key);
  const stepGridIssues: string[] = [];
  for (const scheme of parsedSchemes) {
    const keys = scheme.steps.map(step => step.key);
    if (keys.length !== baseKeys.length || keys.some((key, index) => key !== baseKeys[index])) {
      const missing = baseKeys.filter(key => !keys.includes(key));
      const extra = keys.filter(key => !baseKeys.includes(key));
      stepGridIssues.push(`Scheme "${scheme.id}" time steps differ from base "${baseScheme.id}" (missing: ${missing.length ? missing.join(", ") : "none"}; extra: ${extra.length ? extra.join(", ") : "none"}).`);
    }
  }
  const equalTimeSteps = stepGridIssues.length === 0;
  if (!equalTimeSteps) findings.push(...stepGridIssues);
  if (baseScheme.scheme !== "fixed-relaxation") findings.push(`No fixed-relaxation scheme was supplied; comparisons use scheme "${baseScheme.id}" (${baseScheme.scheme}) as base.`);
  else if (parsedSchemes.length === 1) findings.push("Only one coupling scheme was supplied; comparisons require a second scheme.");

  const schemes: SchemeResult[] = parsedSchemes.map(scheme => {
    const schemeFindings: string[] = [];
    let lastAcceptedTime: number | null = null;
    const stepResults: StepResult[] = scheme.steps.map(step => {
      const stepInconsistent: InconsistentExchange[] = [];
      const stepRollbackChecks: RollbackCheck[] = [];
      const attemptResults: AttemptResult[] = [];
      let acceptedAttemptResult: AttemptResult | null = null;
      for (const attempt of step.attempts) {
        const attemptFindings: string[] = [];
        const residuals = attempt.exchanges.map(exchange => exchange.residual);
        const residualFirst = residuals[0], residualLast = residuals[residuals.length - 1];
        const residualMin = Math.min(...residuals), residualMax = Math.max(...residuals);
        const converged = residualLast <= convergenceTolerance;
        const inconsistentExchanges: InconsistentExchange[] = [];
        for (const exchange of attempt.exchanges) {
          let reason: string | null = null;
          if (exchange.consistent === false) reason = "Exchange is explicitly marked inconsistent (consistent: false).";
          else if (exchange.fluidTime !== undefined && exchange.structureTime !== undefined && !closeTime(exchange.fluidTime, exchange.structureTime, timeTolerance)) {
            reason = `Participants report different times during the exchange (fluidTime ${round(exchange.fluidTime)} vs structureTime ${round(exchange.structureTime)}).`;
          }
          if (reason) {
            const entry: InconsistentExchange = {
              schemeId: scheme.id, stepKey: step.key, attempt: attempt.attempt, subiteration: exchange.subiteration,
              residual: round(exchange.residual), fluidTime: exchange.fluidTime ?? null, structureTime: exchange.structureTime ?? null, reason,
            };
            inconsistentExchanges.push(entry);
            stepInconsistent.push(entry);
            attemptFindings.push(`Inconsistent exchange at step ${step.key}, attempt ${attempt.attempt}, subiteration ${exchange.subiteration}: ${reason}`);
          }
        }
        let rollbackCheck: RollbackCheck | null = null;
        const rollbackRequired = attempt.outcome === "rejected" || attempt.outcome === "diverged";
        if (rollbackRequired) {
          const expected = lastAcceptedTime ?? step.fromTime;
          if (!attempt.rollback) {
            rollbackCheck = {
              schemeId: scheme.id, stepKey: step.key, attempt: attempt.attempt, outcome: attempt.outcome,
              required: true, rollbackPresent: false, fluidTime: null, structureTime: null,
              expectedTime: round(expected), verified: false,
              reason: "Rolled-back attempt has no participant accepted times.",
            };
            attemptFindings.push(`Rollback not verified for step ${step.key}, attempt ${attempt.attempt}: rolled-back attempt has no participant accepted times (expected last accepted time ${round(expected)}).`);
          } else {
            const sameParticipants = closeTime(attempt.rollback.fluidTime, attempt.rollback.structureTime, timeTolerance);
            const bothAtExpected = closeTime(attempt.rollback.fluidTime, expected, timeTolerance) && closeTime(attempt.rollback.structureTime, expected, timeTolerance);
            const verified = sameParticipants && bothAtExpected;
            const reasons: string[] = [];
            if (!sameParticipants) reasons.push(`participants returned to different times (fluid ${round(attempt.rollback.fluidTime)} vs structure ${round(attempt.rollback.structureTime)})`);
            if (!bothAtExpected) reasons.push(`accepted time ${round(expected)} was not restored by both participants`);
            rollbackCheck = {
              schemeId: scheme.id, stepKey: step.key, attempt: attempt.attempt, outcome: attempt.outcome,
              required: true, rollbackPresent: true, fluidTime: round(attempt.rollback.fluidTime),
              structureTime: round(attempt.rollback.structureTime), expectedTime: round(expected), verified,
              ...(verified ? {} : { reason: `${reasons.join("; ")}.` }),
            };
            if (!verified) attemptFindings.push(`Rollback not reconciled at step ${step.key}, attempt ${attempt.attempt}: ${reasons.join("; ")} (expected ${round(expected)}).`);
          }
          stepRollbackChecks.push(rollbackCheck);
        } else if (attempt.rollback) {
          attemptFindings.push(`Rollback times were supplied on a non-rolled-back attempt (step ${step.key}, attempt ${attempt.attempt}); ignored for verification.`);
        }
        if (attempt.outcome === "accepted" && !converged) {
          attemptFindings.push(`Accepted attempt at step ${step.key} (attempt ${attempt.attempt}) ends at residual ${round(residualLast)} which exceeds convergenceTolerance ${convergenceTolerance}.`);
        }
        const work = summarizeWork(attempt.exchanges);
        const result: AttemptResult = {
          attempt: attempt.attempt, outcome: attempt.outcome, stopReason: attempt.stopReason,
          converged, subiterationCount: attempt.exchanges.length,
          residualFirst: round(residualFirst), residualLast: round(residualLast),
          residualMin: round(residualMin), residualMax: round(residualMax),
          residualTrace: attempt.exchanges.map(exchange => ({ subiteration: exchange.subiteration, residual: round(exchange.residual) })),
          inconsistentExchanges, rollbackCheck, work, findings: [...new Set(attemptFindings)],
        };
        attemptResults.push(result);
        if (attempt.outcome === "accepted") acceptedAttemptResult = result;
        if (attemptFindings.length > 0) schemeFindings.push(...attemptFindings);
      }
      const accepted = acceptedAttemptResult as AttemptResult | null;
      const rejectedAttempts = attemptResults.filter(item => item.outcome === "rejected").length;
      const divergedAttempts = attemptResults.filter(item => item.outcome === "diverged").length;
      const rollbacksChecked = stepRollbackChecks.length;
      const rollbacksVerified = stepRollbackChecks.filter(item => item.verified === true).length;
      const allRollbacksReconciled = rollbacksChecked === rollbacksVerified;
      const work = combineWorkSummaries(attemptResults.map(item => item.work));
      const passed = accepted !== null && accepted.converged && allRollbacksReconciled && stepInconsistent.length === 0;
      const stepFindings: string[] = [];
      if (accepted === null) stepFindings.push(`Step ${step.key}: no accepted attempt.`);
      if (accepted !== null && !accepted.converged) stepFindings.push(`Step ${step.key}: accepted attempt did not converge (last residual ${accepted.residualLast} > ${convergenceTolerance}).`);
      if (!allRollbacksReconciled) stepFindings.push(`Step ${step.key}: ${rollbacksChecked - rollbacksVerified} of ${rollbacksChecked} rollback check(s) failed.`);
      if (stepInconsistent.length > 0) stepFindings.push(`Step ${step.key}: ${stepInconsistent.length} inconsistent exchange(s); first at attempt ${stepInconsistent[0].attempt}, subiteration ${stepInconsistent[0].subiteration}.`);
      if (passed) stepFindings.push(`Step ${step.key}: accepted attempt ${accepted.attempt} converged at residual ${accepted.residualLast} in ${accepted.subiterationCount} subiteration(s); all rollbacks reconciled and exchange times consistent.`);
      if (accepted !== null) lastAcceptedTime = step.toTime;
      return {
        key: step.key, fromTime: step.fromTime, toTime: step.toTime, timeStep: step.timeStep,
        attemptCount: attemptResults.length, attempts: attemptResults,
        acceptedAttempt: accepted ? accepted.attempt : null,
        acceptedResidual: accepted ? accepted.residualLast : null,
        acceptedSubiterations: accepted ? accepted.subiterationCount : null,
        acceptedConverged: accepted ? accepted.converged : null,
        rejectedAttempts, divergedAttempts, rollbacksChecked, rollbacksVerified, allRollbacksReconciled,
        inconsistentExchanges: stepInconsistent, work, passed, findings: [...new Set(stepFindings)],
      };
    });
    const acceptedSteps = stepResults.filter(step => step.acceptedAttempt !== null);
    const acceptedSubiterationValues = stepResults.map(step => step.acceptedSubiterations).filter((value): value is number => value !== null);
    const acceptedSubiterations = acceptedSubiterationValues.reduce((sum, value) => sum + value, 0);
    const inconsistentExchanges = stepResults.flatMap(step => step.inconsistentExchanges);
    const firstInconsistentExchange = inconsistentExchanges[0] ?? null;
    const work = combineWorkSummaries(stepResults.map(step => step.work));
    const issueStep = stepResults.find(step => !step.passed);
    let retryProposal: RetryProposal | null = null;
    if (firstInconsistentExchange) {
      const step = stepResults.find(item => item.key === firstInconsistentExchange.stepKey)!;
      retryProposal = {
        required: true, schemeId: scheme.id, stepKey: firstInconsistentExchange.stepKey,
        attempt: firstInconsistentExchange.attempt, subiteration: firstInconsistentExchange.subiteration,
        fromTime: step.fromTime, action: "review and retry from last common accepted time",
        reason: `First inconsistent exchange at subiteration ${firstInconsistentExchange.subiteration}: ${firstInconsistentExchange.reason}`,
      };
    } else {
      const rollbackIssue = stepResults.flatMap(step => step.attempts.map(attempt => attempt.rollbackCheck).filter((check): check is RollbackCheck => check !== null && check.verified === false))[0];
      if (rollbackIssue) {
        const step = stepResults.find(item => item.key === rollbackIssue.stepKey)!;
        retryProposal = {
          required: true, schemeId: scheme.id, stepKey: rollbackIssue.stepKey, attempt: rollbackIssue.attempt,
          subiteration: null, fromTime: step.fromTime, action: "review and retry from last common accepted time",
          reason: `Rollback did not restore both participants to ${rollbackIssue.expectedTime}: ${rollbackIssue.reason ?? "verification failed"}`,
        };
      } else if (issueStep) {
        const attempt = issueStep.attempts.find(item => item.outcome !== "accepted" && item.outcome !== "incomplete") ?? issueStep.attempts[issueStep.attempts.length - 1];
        retryProposal = {
          required: true, schemeId: scheme.id, stepKey: issueStep.key, attempt: attempt.attempt,
          subiteration: null, fromTime: issueStep.fromTime, action: "review and retry from last common accepted time",
          reason: issueStep.findings[0] ?? "Step did not pass validation.",
        };
      }
    }
    const summaryWork = work;
    const summary = {
      totalSteps: stepResults.length,
      acceptedSteps: acceptedSteps.length,
      rejectedAttempts: stepResults.reduce((sum, step) => sum + step.rejectedAttempts, 0),
      divergedAttempts: stepResults.reduce((sum, step) => sum + step.divergedAttempts, 0),
      incompleteAttempts: stepResults.reduce((sum, step) => sum + step.attempts.filter(attempt => attempt.outcome === "incomplete").length, 0),
      totalAttempts: stepResults.reduce((sum, step) => sum + step.attemptCount, 0),
      acceptedSubiterations,
      meanAcceptedSubiterations: acceptedSubiterationValues.length > 0 ? round(acceptedSubiterations / acceptedSubiterationValues.length) : 0,
      maxAcceptedSubiterations: acceptedSubiterationValues.length > 0 ? Math.max(...acceptedSubiterationValues) : 0,
      acceptedExchanges: acceptedSteps.reduce((sum, step) => sum + (step.acceptedSubiterations ?? 0), 0),
      allStepsPassed: stepResults.every(step => step.passed),
      rollbacksChecked: stepResults.reduce((sum, step) => sum + step.rollbacksChecked, 0),
      rollbacksVerified: stepResults.reduce((sum, step) => sum + step.rollbacksVerified, 0),
      allRollbacksReconciled: stepResults.every(step => step.allRollbacksReconciled),
      inconsistentExchanges,
      firstInconsistentExchange,
      retryProposal,
      work: summaryWork,
    };
    if (retryProposal) schemeFindings.push(`Retry proposal for scheme "${scheme.id}": ${retryProposal.action} at t=${retryProposal.fromTime} at step ${retryProposal.stepKey}, attempt ${retryProposal.attempt}${retryProposal.subiteration !== null ? `, subiteration ${retryProposal.subiteration}` : ""} — ${retryProposal.reason}`);
    findings.push(`Scheme "${scheme.id}" (${scheme.scheme}${scheme.relaxationFactor !== null ? `, ω=${scheme.relaxationFactor}` : ""}): ${summary.acceptedSteps}/${summary.totalSteps} steps accepted, ${summary.acceptedSubiterations} accepted subiterations (max ${summary.maxAcceptedSubiterations}), ${summary.rejectedAttempts} rejected, ${summary.divergedAttempts} diverged, ${summary.rollbacksVerified}/${summary.rollbacksChecked} rollbacks verified, work fluid ${summary.work.fluidWork} / structure ${summary.work.structureWork} (imbalance ratio ${summary.work.imbalanceRatio}, relative ${summary.work.relativeImbalance}).`);
    return {
      id: scheme.id, scheme: scheme.scheme, relaxationFactor: scheme.relaxationFactor ?? null,
      acceleration: scheme.scheme !== "fixed-relaxation", steps: stepResults, summary,
      findings: [...new Set(schemeFindings)],
    };
  });

  // Comparisons against base over matched time-step keys.
  const comparisons: SchemeComparison[] = [];
  const baseResult = schemes.find(scheme => scheme.id === baseScheme.id)!;
  for (const other of schemes) {
    if (other.id === baseResult.id) continue;
    const baseStepMap = new Map(baseResult.steps.map(step => [step.key, step]));
    const otherStepMap = new Map(other.steps.map(step => [step.key, step]));
    const matchedStepKeys = baseKeys.filter(key => otherStepMap.has(key));
    const comparedSteps = matchedStepKeys.map(key => ({ base: baseStepMap.get(key)!, other: otherStepMap.get(key)! }))
      .filter(pair => pair.base.acceptedAttempt !== null && pair.other.acceptedAttempt !== null);
    const baseSub = comparedSteps.reduce((sum, pair) => sum + (pair.base.acceptedSubiterations ?? 0), 0);
    const otherSub = comparedSteps.reduce((sum, pair) => sum + (pair.other.acceptedSubiterations ?? 0), 0);
    const baseWork = combineWorkSummaries(comparedSteps.map(pair => pair.base.work));
    const otherWork = combineWorkSummaries(comparedSteps.map(pair => pair.other.work));
    const subiterationDifference = comparedSteps.length ? otherSub - baseSub : null;
    const subiterationChangePercent = subiterationDifference !== null && baseSub > 0 ? round((subiterationDifference / baseSub) * 100) : null;
    const workDifference = baseWork.available && otherWork.available ? round((otherWork.totalWork ?? 0) - (baseWork.totalWork ?? 0)) : null;
    const workChangePercent = workDifference !== null && (baseWork.totalWork ?? 0) > 0 ? round((workDifference / (baseWork.totalWork ?? 1)) * 100) : null;
    const fasterScheme = comparedSteps.length === 0 ? null : otherSub < baseSub ? "other" : otherSub > baseSub ? "base" : "tie";
    comparisons.push({
      baseSchemeId: baseResult.id, otherSchemeId: other.id, equalTimeSteps,
      matchedStepKeys, comparedStepKeys: comparedSteps.map(pair => pair.base.key),
      baseAcceptedSubiterations: comparedSteps.length ? baseSub : null,
      otherAcceptedSubiterations: comparedSteps.length ? otherSub : null,
      baseMeanSubiterations: comparedSteps.length ? round(baseSub / comparedSteps.length) : null,
      otherMeanSubiterations: comparedSteps.length ? round(otherSub / comparedSteps.length) : null,
      subiterationDifference, subiterationChangePercent,
      baseWork, otherWork, workDifference, workChangePercent,
      baseAllStepsPassed: baseResult.summary.allStepsPassed,
      otherAllStepsPassed: other.summary.allStepsPassed,
      fasterScheme,
      ...(comparedSteps.length === 0 ? { reason: "No matched time-step keys with accepted attempts on both schemes." } : {}),
    });
    if (comparedSteps.length === 0) {
      findings.push(`Comparison base "${baseResult.id}" vs "${other.id}" unavailable: no matched time-step keys with accepted attempts on both schemes.`);
    } else {
      findings.push(`Comparison base "${baseResult.id}" vs "${other.id}" (${other.scheme}) at equal time steps (${equalTimeSteps}): accepted subiterations ${baseSub} base vs ${otherSub} other (${subiterationChangePercent === null ? "change n/a" : `${subiterationChangePercent}%`}), work ${baseWork.totalWork} vs ${otherWork.totalWork} (${workChangePercent === null ? "change n/a" : `${workChangePercent}%`}), faster scheme ${fasterScheme} (${otherSub <= baseSub ? other.id : baseResult.id}).`);
    }
  }

  // Focus step: hardest matched step by total accepted subiterations.
  let focusKey: string | null = baseKeys[0] ?? null;
  let focusScore = -1;
  for (const key of baseKeys) {
    let score = 0;
    for (const scheme of schemes) {
      const step = scheme.steps.find(item => item.key === key);
      score += step?.acceptedSubiterations ?? 0;
    }
    if (score > focusScore) { focusScore = score; focusKey = key; }
  }
  let focusStep: PartitionedCouplingReport["focusStep"] = null;
  if (focusKey !== null) {
    const sample = schemes.map(scheme => scheme.steps.find(step => step.key === focusKey)).find(Boolean);
    if (sample) focusStep = { key: focusKey, fromTime: sample.fromTime, toTime: sample.toTime, timeStep: sample.timeStep };
  }
  const residualTraces: ResidualTrace[] = [];
  if (focusKey !== null) {
    for (const scheme of schemes) {
      const step = scheme.steps.find(item => item.key === focusKey);
      if (!step) continue;
      const accepted = step.attempts.find(attempt => attempt.outcome === "accepted");
      const attempt = accepted ?? step.attempts[step.attempts.length - 1];
      if (!attempt) continue;
      residualTraces.push({
        schemeId: scheme.id, scheme: scheme.scheme, stepKey: focusKey, attempt: attempt.attempt,
        outcome: attempt.outcome, points: attempt.residualTrace,
      });
    }
  }

  // First inconsistent exchange and retry proposal globally.
  let firstInconsistentExchange: InconsistentExchange | null = null;
  for (const scheme of schemes) {
    if (scheme.summary.firstInconsistentExchange) { firstInconsistentExchange = scheme.summary.firstInconsistentExchange; break; }
  }
  if (firstInconsistentExchange) {
    const step = schemes.find(scheme => scheme.id === firstInconsistentExchange!.schemeId)!.steps.find(item => item.key === firstInconsistentExchange!.stepKey)!;
    const proposal: RetryProposal = {
      required: true, schemeId: firstInconsistentExchange.schemeId, stepKey: firstInconsistentExchange.stepKey,
      attempt: firstInconsistentExchange.attempt, subiteration: firstInconsistentExchange.subiteration,
      fromTime: step.fromTime, action: "review and retry from last common accepted time",
      reason: `First inconsistent exchange at subiteration ${firstInconsistentExchange.subiteration}: ${firstInconsistentExchange.reason}`,
    };
    findings.push(`First inconsistent exchange: scheme "${firstInconsistentExchange.schemeId}", step ${firstInconsistentExchange.stepKey}, attempt ${firstInconsistentExchange.attempt}, subiteration ${firstInconsistentExchange.subiteration} (fluidTime ${firstInconsistentExchange.fluidTime}, structureTime ${firstInconsistentExchange.structureTime}, residual ${firstInconsistentExchange.residual}): ${firstInconsistentExchange.reason} Propose a reviewed retry from the last common accepted time t=${proposal.fromTime}.`);
  }
  const globalRetryProposal = firstInconsistentExchange
    ? (() => {
      const step = schemes.find(scheme => scheme.id === firstInconsistentExchange!.schemeId)!.steps.find(item => item.key === firstInconsistentExchange!.stepKey)!;
      return {
        required: true as const, schemeId: firstInconsistentExchange.schemeId, stepKey: firstInconsistentExchange.stepKey,
        attempt: firstInconsistentExchange.attempt, subiteration: firstInconsistentExchange.subiteration,
        fromTime: step.fromTime, action: "review and retry from last common accepted time" as const,
        reason: `First inconsistent exchange at subiteration ${firstInconsistentExchange.subiteration}: ${firstInconsistentExchange.reason}`,
      };
    })()
    : schemes.map(scheme => scheme.summary.retryProposal).find((proposal): proposal is RetryProposal => proposal !== null) ?? null;
  if (globalRetryProposal && !firstInconsistentExchange) findings.push(`Retry proposal: ${globalRetryProposal.action} at t=${globalRetryProposal.fromTime} at scheme "${globalRetryProposal.schemeId}", step ${globalRetryProposal.stepKey}, attempt ${globalRetryProposal.attempt} — ${globalRetryProposal.reason}`);
  const allRollbacksReconciled = schemes.every(scheme => scheme.summary.allRollbacksReconciled);
  const allSchemesPassed = schemes.every(scheme => scheme.summary.allStepsPassed);

  const plotSvg = renderCouplingSvg({
    schemes, focusKey, residualTraces, baseKeys,
  });

  return {
    version: 1,
    settings: { convergenceTolerance, timeTolerance, baseSchemeId: baseResult.id },
    stepGrid: { baseSchemeId: baseResult.id, equalTimeSteps, keys: baseKeys, issues: stepGridIssues },
    schemes, comparisons, focusStep, residualTraces,
    firstInconsistentExchange, retryProposal: globalRetryProposal,
    allRollbacksReconciled, allSchemesPassed, plotSvg,
    findings: [...new Set(findings)],
    formula: "Each attempt's exchange timeline is ordered by strictly increasing subiteration; residualFirst/Last/Min/Max and residualTrace come from exchange residuals, convergence is residualLast <= convergenceTolerance, and an accepted attempt requires final residual <= tolerance. An inconsistency is an exchange explicitly marked consistent:false or with both participant times provided and |fluidTime − structureTime| > timeTolerance × max(1,|fluidTime|,|structureTime|). For rejected/diverged attempts, rollback verification requires both rollback fluidTime and structureTime to equal the last accepted time (previous accepted step toTime, or step.fromTime before any acceptance) within timeTolerance and to equal each other. Work per step/scheme sums fluidWork and structureWork over all exchanges of all attempts; imbalance ratio = max/min (undefined when one side is zero while the other is positive), relativeImbalance = |fluid − structure| / max(fluid, structure). Schemes are compared only over matched time-step keys (fromTime|toTime|timeStep) where both have accepted attempts: subiteration change percent = 100 × (other − base) / base accepted subiterations; work change percent uses total work similarly; fasterScheme chooses fewer accepted subiterations. The focus step is the base step with the largest total accepted subiterations across schemes and its residual traces are plotted against subiteration alongside per-step subiteration and relative work-imbalance bars.",
    assumptions: [
      "Exchange residual norms, subiteration numbers, participant times, work amounts, outcomes and rollback accepted times are caller-supplied observations from partitioned coupling runs; the tool performs no solver time stepping, interface mapping or convergence loop.",
      "Fixed-relaxation schemes must declare relaxationFactor in (0, 1]; Aitken, IQN-ILS and MVQN are the supported acceleration schemes and are compared at equal time steps against the first fixed-relaxation scheme (or the first scheme when none is fixed-relaxation).",
      "Time steps are keyed by fromTime, toTime and timeStep values; toTime − fromTime must equal timeStep within timeTolerance and steps must have strictly increasing fromTime/toTime. Comparisons use only step keys shared with the base scheme and only steps where both schemes have an accepted attempt; each comparison reports whether the full time-step grids are equal.",
      "An accepted attempt is considered converged only when its final residual is at most convergenceTolerance; an accepted outcome with a larger final residual is reported as non-converged and fails the step, independent of the outcome label. Each step may have at most one accepted attempt; rejected, diverged and incomplete attempts remain preserved in order.",
      "Exchange consistency uses optional participant times when supplied on both sides (they must be supplied together) or an explicit consistent:false flag. Rollback verification is required for rejected and diverged attempts and checks that both participants returned to the same last accepted time (the previous accepted step's toTime, or step.fromTime before any acceptance) within timeTolerance; rollback entries on non-rolled-back attempts are ignored with a finding.",
      "Work per exchange requires both fluidWork and structureWork to be supplied on every exchange of the summarized attempts; partial or missing work yields an unavailable summary with a reason rather than substituting zero. Work imbalance ratio is max/min when both participants did positive work (1 when both are zero, null with a reason when exactly one is zero), and relative imbalance divides by the larger participant work.",
      "A reviewed retry is proposed from the last common accepted time (the step's fromTime) when the first inconsistent exchange, a failed rollback, or a failed step is found; the proposal names scheme, step, attempt, exchange subiteration, and reason but does not retry or modify any run automatically.",
      "The inline SVG plots log10 interface residuals for the focus step's accepted (or last) attempt per scheme, accepted subiteration bars per step and scheme, and relative work-imbalance bars per step and scheme; work bars are omitted where work is unavailable.",
    ],
    exclusions: [
      "No partitioned FSI solver, mesh mapper, subiteration loop, relaxation/acceleration update formula (Aitken/IQN-ILS/MVQN parameter computation), rollback execution or automatic retry is run; scheme labels describe supplied runs.",
      "The tool analyzes only explicit exchange records; incomplete exchange logs, interpolated residuals between subiterations, variable time-step cuts and non-matching time grids cannot be reconstructed beyond reported missing/unmatched steps.",
      "Work is opaque scalar solver work (fluidWork and structureWork as supplied) without a unit or cost model; work imbalance says nothing about wall-clock imbalance, load balance, memory or convergence quality.",
      "Equal-time-step comparison requires identical (fromTime, toTime, timeStep) keys; schemes with cutbacks, retries that change time steps or different grids are reported as unequal grids and compared only on shared keys.",
      "Rollback verification checks supplied participant accepted times and does not inspect solver internal state, transferred field values or mesh/interface revisions; an accepted residual qualifies convergence only against the declared tolerance, not physical accuracy.",
      "Plots summarize the focus step's residuals and per-step subiterations/imbalance for review; they do not provide interactive inspection, per-subiteration work bars or other time-series diagnostics beyond the returned trace/work data.",
    ],
  };
}

function renderCouplingSvg(data: {
  schemes: SchemeResult[];
  focusKey: string | null;
  residualTraces: ResidualTrace[];
  baseKeys: string[];
}): string {
  const width = 840, height = 260, panelW = 256, gap = 18, top = 30, bottom = 36;
  const panels: string[] = [];
  // Panel 1: residual traces on focus step (log10).
  const p1x = gap;
  let traceContent = "";
  const allResiduals = data.residualTraces.flatMap(trace => trace.points.map(point => point.residual));
  if (allResiduals.length > 0) {
    const logValues = allResiduals.map(value => Math.log10(Math.max(value, 1e-16)));
    const minLog = Math.min(...logValues), maxLog = Math.max(...logValues);
    const spanLog = maxLog - minLog || 1;
    const maxSub = Math.max(...data.residualTraces.flatMap(trace => trace.points.map(point => point.subiteration)), 1);
    data.residualTraces.forEach((trace, traceIndex) => {
      const color = COLORS[traceIndex % COLORS.length];
      const points = trace.points.map(point => {
        const x = p1x + 18 + ((point.subiteration - 1) / Math.max(1, maxSub - 1)) * (panelW - 36);
        const logValue = Math.log10(Math.max(point.residual, 1e-16));
        const y = top + 10 + (1 - (logValue - minLog) / spanLog) * (height - top - bottom - 20);
        return `${round(x)},${round(y)}`;
      }).join(" ");
      traceContent += `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="2"/>`;
    });
  } else {
    traceContent = `<text x="${p1x + 36}" y="${top + 80}" font-family="sans-serif" font-size="11" fill="#666">no residual traces</text>`;
  }
  panels.push(`<rect x="${p1x}" y="4" width="${panelW}" height="${height - 8}" fill="none" stroke="#ddd"/><text x="${p1x + 10}" y="20" font-family="sans-serif" font-size="11" fill="#333">interface residual (log10)${data.focusKey ? ` — step ${data.focusKey}` : ""}</text>${traceContent}<text x="${p1x + 10}" y="${height - 12}" font-family="sans-serif" font-size="10" fill="#555">subiteration</text>`);

  // Panel 2: accepted subiterations per step per scheme.
  const p2x = gap + panelW + gap;
  const keys = data.baseKeys.slice(0, 12);
  const maxSubAccepted = Math.max(1, ...data.schemes.flatMap(scheme => scheme.steps.map(step => step.acceptedSubiterations ?? 0)));
  let subBars = "";
  if (keys.length > 0) {
    const groupWidth = (panelW - 24) / keys.length;
    keys.forEach((key, keyIndex) => {
      data.schemes.forEach((scheme, schemeIndex) => {
        const step = scheme.steps.find(item => item.key === key);
        const value = step?.acceptedSubiterations ?? 0;
        const barW = Math.max(1, (groupWidth - 4) / Math.max(1, data.schemes.length));
        const barH = (value / maxSubAccepted) * (height - top - bottom - 24);
        const x = p2x + 12 + keyIndex * groupWidth + schemeIndex * barW;
        const y = height - bottom - barH;
        if (value > 0) subBars += `<rect x="${round(x)}" y="${round(y)}" width="${round(barW - 1)}" height="${round(barH)}" fill="${COLORS[(schemeIndex + 1) % COLORS.length]}"/>`;
      });
    });
    subBars += `<text x="${p2x + 10}" y="${height - 14}" font-family="sans-serif" font-size="10" fill="#555">steps (0 … ${round(keys.length)})</text>`;
  } else {
    subBars = `<text x="${p2x + 30}" y="${top + 80}" font-family="sans-serif" font-size="11" fill="#666">no steps</text>`;
  }
  panels.push(`<rect x="${p2x}" y="4" width="${panelW}" height="${height - 8}" fill="none" stroke="#ddd"/><text x="${p2x + 10}" y="20" font-family="sans-serif" font-size="11" fill="#333">subiterations per step (max ${maxSubAccepted})</text>${subBars}`);

  // Panel 3: relative work imbalance per step per scheme.
  const p3x = gap + (panelW + gap) * 2;
  let workBars = "";
  if (keys.length > 0) {
    const groupWidth = (panelW - 24) / keys.length;
    keys.forEach((key, keyIndex) => {
      data.schemes.forEach((scheme, schemeIndex) => {
        const step = scheme.steps.find(item => item.key === key);
        const imbalance = step?.work.available ? step.work.relativeImbalance : null;
        if (imbalance === null || imbalance === undefined) return;
        const barW = Math.max(1, (groupWidth - 4) / Math.max(1, data.schemes.length));
        const barH = Math.max(0, Math.min(1, imbalance)) * (height - top - bottom - 24);
        const x = p3x + 12 + keyIndex * groupWidth + schemeIndex * barW;
        const y = height - bottom - barH;
        workBars += `<rect x="${round(x)}" y="${round(y)}" width="${round(barW - 1)}" height="${round(barH)}" fill="${COLORS[(schemeIndex + 1) % COLORS.length]}"/>`;
      });
    });
    workBars += `<text x="${p3x + 10}" y="${height - 14}" font-family="sans-serif" font-size="10" fill="#555">relative work imbalance [0 … 1]</text>`;
  } else {
    workBars = `<text x="${p3x + 30}" y="${top + 80}" font-family="sans-serif" font-size="11" fill="#666">no step work</text>`;
  }
  panels.push(`<rect x="${p3x}" y="4" width="${panelW}" height="${height - 8}" fill="none" stroke="#ddd"/><text x="${p3x + 10}" y="20" font-family="sans-serif" font-size="11" fill="#333">work imbalance</text>${workBars}`);
  const legend = data.schemes.slice(0, 6).map((scheme, index) =>
    `<text x="${p3x + 10 + (index % 3) * 82}" y="${top + 22 + Math.floor(index / 3) * 14}" font-family="sans-serif" font-size="9" fill="${COLORS[(index + 1) % COLORS.length]}">${scheme.id} (${scheme.scheme})</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Partitioned coupling convergence plot"><rect width="${width}" height="${height}" fill="#fff"/>${panels.join("")}${legend}</svg>`;
}

export function partitionedCouplingTool(): AppTool {
  return {
    name: "app__run_partitioned_coupling",
    description:
      "Read-only partitioned coupling convergence diagnostics over explicit schemes [{id, scheme:'fixed-relaxation'|'aitken'|'iqn-ils'|'mvqn', relaxationFactor? (required in (0,1] for fixed), steps:[{timeStep, fromTime, toTime, attempts:[{attempt, outcome:'accepted'|'rejected'|'diverged'|'incomplete', stopReason?, rollback?:{fluidTime,structureTime}, exchanges:[{subiteration, residual, fluidTime?, structureTime?, consistent?, fluidWork?, structureWork?}]}]}]}] with optional convergenceTolerance and timeTolerance. Compares fixed relaxation and supported acceleration schemes at equal time-step grids, reports residual first/last/min/max/trace, subiterations, accepted/rejected/diverged attempts, work imbalance totals/ratios/relative values, rollback verification that both participants return to the same last accepted time, first inconsistent exchange, reviewed retry proposal from last common accepted time, focus-step residual traces, comparisons (subiteration/work changes/faster scheme), inline SVG plot of interface residuals, subiterations and work imbalance, findings, formula, assumptions and exclusions. Never solves, steps or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["schemes"],
      properties: {
        convergenceTolerance: { type: "number", exclusiveMinimum: 0 },
        timeTolerance: { type: "number", minimum: 0 },
        schemes: {
          type: "array", minItems: 1, maxItems: 20,
          items: {
            type: "object", additionalProperties: false, required: ["id", "scheme", "steps"],
            properties: {
              id: { type: "string", minLength: 1 },
              scheme: { type: "string", enum: ["fixed-relaxation", "aitken", "iqn-ils", "mvqn"] },
              relaxationFactor: { type: "number", exclusiveMinimum: 0, maximum: 1 },
              steps: {
                type: "array", minItems: 1, maxItems: 2000,
                items: {
                  type: "object", additionalProperties: false, required: ["timeStep", "fromTime", "toTime", "attempts"],
                  properties: {
                    timeStep: { type: "number", exclusiveMinimum: 0 },
                    fromTime: { type: "number" },
                    toTime: { type: "number" },
                    attempts: {
                      type: "array", minItems: 1, maxItems: 100,
                      items: {
                        type: "object", additionalProperties: false, required: ["attempt", "outcome", "exchanges"],
                        properties: {
                          attempt: { type: "integer", minimum: 1 },
                          outcome: { type: "string", enum: ["accepted", "rejected", "diverged", "incomplete"] },
                          stopReason: { type: "string", minLength: 1 },
                          rollback: {
                            type: "object", additionalProperties: false, required: ["fluidTime", "structureTime"],
                            properties: { fluidTime: { type: "number" }, structureTime: { type: "number" } },
                          },
                          exchanges: {
                            type: "array", minItems: 1, maxItems: 10000,
                            items: {
                              type: "object", additionalProperties: false, required: ["subiteration", "residual"],
                              properties: {
                                subiteration: { type: "integer", minimum: 1 },
                                residual: { type: "number", minimum: 0 },
                                fluidTime: { type: "number" },
                                structureTime: { type: "number" },
                                consistent: { type: "boolean" },
                                fluidWork: { type: "number", minimum: 0 },
                                structureWork: { type: "number", minimum: 0 },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => analyzePartitionedCoupling(args as unknown as PartitionedCouplingOptions),
  };
}
