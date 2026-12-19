/**
 * Adaptive multi-objective experiment selection over an explicit surrogate
 * (pure, Electron-free).
 *
 * Evaluates candidates' predicted objectives, surrogate error estimates and
 * feasibility constraints (with optional constraint uncertainty margins),
 * computes the non-dominated Pareto front for competing objectives, ranks
 * feasible Pareto candidates by a transparent acquisition score combining
 * predicted performance and uncertainty, respects a hard solve budget, and
 * proposes a batch under an explicit confirmation requirement. Selected Pareto
 * candidates are requests awaiting confirmation; this tool never starts or
 * approves a solve.
 */
import type { AppTool } from "../chat/appTools";

export type ExperimentDirection = "minimize" | "maximize";
export interface ExperimentObjectiveInput {
  name: string;
  direction: ExperimentDirection;
  unit?: string;
}
export interface ExperimentConstraintInput {
  name: string;
  op: "le" | "ge";
  limit: number;
}
export interface ExperimentCandidateInput {
  id?: string;
  parameters?: Record<string, number>;
  predictions: Record<string, number>;
  errors: Record<string, number>;
  constraints?: Record<string, number>;
  constraintErrors?: Record<string, number>;
}
export interface ExperimentSelectionOptions {
  objectives: ExperimentObjectiveInput[];
  candidates: ExperimentCandidateInput[];
  constraints?: ExperimentConstraintInput[];
  batchSize?: number;
  budget: { maxSolves: number; solvesUsed?: number };
  solvedCandidateIds?: string[];
}

export interface ExperimentObjectiveMetric {
  name: string;
  direction: ExperimentDirection;
  unit: string | null;
  value: number;
  error: number;
  normalizedError: number;
  performanceLoss: number;
}
export interface ExperimentConstraintEvaluation {
  name: string;
  op: "le" | "ge";
  limit: number;
  value: number | null;
  error: number;
  margin: number | null;
  robustMargin: number | null;
  robustFeasible: boolean | null;
  reason?: string;
}
export interface ExperimentCandidateResult {
  id: string;
  index: number;
  parameters: Record<string, number>;
  predictions: Record<string, number>;
  errors: Record<string, number>;
  objectiveMetrics: ExperimentObjectiveMetric[];
  meanPerformanceLoss: number | null;
  meanNormalizedError: number | null;
  acquisitionScore: number | null;
  feasibility: {
    feasible: boolean;
    constraints: ExperimentConstraintEvaluation[];
    unresolvedConstraints: string[];
    reasons: string[];
  };
  dominatedBy: string[];
  paretoOptimal: boolean;
  alreadySolved: boolean;
  selected: boolean;
  selectionRank: number | null;
  selectionReason: string | null;
  requiresConfirmation: boolean;
  confirmed: false;
}
export interface ExperimentSelectionReport {
  version: 1;
  objectives: Array<{ name: string; direction: ExperimentDirection; unit: string | null }>;
  constraints: Array<{ name: string; op: "le" | "ge"; limit: number }>;
  candidates: ExperimentCandidateResult[];
  infeasible: Array<{ candidateId: string; reasons: string[] }>;
  paretoFront: string[];
  batch: {
    status: "proposed" | "truncated-by-budget" | "truncated-by-eligibility" | "budget-exhausted" | "no-feasible-candidates" | "no-eligible-candidates";
    statusReason?: string;
    requestedBatchSize: number;
    selectedCount: number;
    selected: Array<{
      candidateId: string;
      parameters: Record<string, number>;
      predictions: Record<string, number>;
      errors: Record<string, number>;
      acquisitionScore: number;
      selectionReason: string;
      confirmation: { required: true; confirmed: false; status: "awaiting-confirmation"; reason: string };
    }>;
  };
  budget: {
    maxSolves: number;
    solvesUsed: number;
    remainingBefore: number;
    remainingAfter: number;
    hardStop: boolean;
    batchUsesFinalBudget: boolean;
  };
  approval: { required: boolean; confirmed: false; note: string };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const positive = (value: unknown): value is number => finite(value) && value > 0;

function parseString(value: unknown, path: string, maxLength = 120): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 120): string | null {
  if (value === undefined || value === null) return null;
  return parseString(value, path, maxLength);
}
function parseNumberMap(raw: unknown, path: string, maxKeys = 100): Record<string, number> {
  if (raw === undefined) return {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object of finite numbers when given.`);
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > maxKeys) throw new Error(`${path} is limited to ${maxKeys} entries.`);
  const out: Record<string, number> = {};
  for (const [key, value] of entries) {
    if (!key.trim() || key.length > 120) throw new Error(`${path} has an invalid key "${key}".`);
    if (!finite(value)) throw new Error(`${path}["${key}"] must be a finite number.`);
    out[key.trim()] = value;
  }
  return out;
}

export function evaluateExperimentSelection(options: ExperimentSelectionOptions): ExperimentSelectionReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Experiment-selection arguments must be an object.");
  if (!Array.isArray(options.objectives) || options.objectives.length < 1) throw new Error("objectives needs at least one objective.");
  if (options.objectives.length > 4) throw new Error("objectives is limited to 4 entries.");
  const objectiveNames = new Set<string>();
  const objectives = options.objectives.map((raw, index) => {
    const path = `objectives[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const name = parseString(record.name, `${path}.name`, 80);
    if (objectiveNames.has(name)) throw new Error(`Duplicate objective name "${name}".`);
    objectiveNames.add(name);
    if (record.direction !== "minimize" && record.direction !== "maximize") throw new Error(`${path}.direction must be minimize or maximize.`);
    const unit = parseOptionalString(record.unit, `${path}.unit`, 40);
    return { name, direction: record.direction as ExperimentDirection, unit };
  });

  const rawConstraints = options.constraints ?? [];
  if (!Array.isArray(rawConstraints)) throw new Error("constraints must be an array when given.");
  if (rawConstraints.length > 50) throw new Error("constraints is limited to 50 entries.");
  const constraintNames = new Set<string>();
  const constraints = rawConstraints.map((raw, index) => {
    const path = `constraints[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const name = parseString(record.name, `${path}.name`, 80);
    if (constraintNames.has(name)) throw new Error(`Duplicate constraint name "${name}".`);
    constraintNames.add(name);
    if (record.op !== "le" && record.op !== "ge") throw new Error(`${path}.op must be le or ge.`);
    if (!finite(record.limit)) throw new Error(`${path}.limit must be a finite number.`);
    return { name, op: record.op as "le" | "ge", limit: record.limit as number };
  });

  if (!options.budget || typeof options.budget !== "object" || Array.isArray(options.budget)) throw new Error("budget must be an object.");
  const budgetRaw = options.budget as unknown as Record<string, unknown>;
  if (!finite(budgetRaw.maxSolves) || !Number.isInteger(budgetRaw.maxSolves) || (budgetRaw.maxSolves as number) < 1) throw new Error("budget.maxSolves must be a positive integer.");
  const maxSolves = budgetRaw.maxSolves as number;
  let solvesUsed = 0;
  if (budgetRaw.solvesUsed !== undefined) {
    if (!finite(budgetRaw.solvesUsed) || !Number.isInteger(budgetRaw.solvesUsed) || (budgetRaw.solvesUsed as number) < 0) throw new Error("budget.solvesUsed must be a non-negative integer when given.");
    solvesUsed = budgetRaw.solvesUsed as number;
  }
  const batchSize = options.batchSize === undefined ? 1 : options.batchSize;
  if (!finite(batchSize) || !Number.isInteger(batchSize) || batchSize < 1 || batchSize > 50) throw new Error("batchSize must be an integer between 1 and 50.");

  if (!Array.isArray(options.candidates) || options.candidates.length < 1) throw new Error("candidates needs at least one entry.");
  if (options.candidates.length > 5000) throw new Error("candidates is limited to 5000 entries.");
  const candidateIds = new Set<string>();
  interface ParsedCandidate {
    id: string; index: number; parameters: Record<string, number>;
    predictions: Record<string, number>; errors: Record<string, number>;
    constraints: Record<string, number>; constraintErrors: Record<string, number>;
  }
  const parsedCandidates: ParsedCandidate[] = options.candidates.map((raw, index) => {
    const path = `candidates[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseOptionalString(record.id, `${path}.id`, 120) ?? `candidate-${index + 1}`;
    if (candidateIds.has(id)) throw new Error(`Duplicate candidate id "${id}".`);
    candidateIds.add(id);
    const parameters = parseNumberMap(record.parameters, `${path}.parameters`, 100);
    if (!record.predictions || typeof record.predictions !== "object" || Array.isArray(record.predictions)) throw new Error(`${path}.predictions must be an object.`);
    const predictions: Record<string, number> = {};
    for (const objective of objectives) {
      const value = (record.predictions as Record<string, unknown>)[objective.name];
      if (!finite(value)) throw new Error(`${path}.predictions["${objective.name}"] must be a finite number.`);
      predictions[objective.name] = value;
    }
    for (const key of Object.keys(record.predictions as Record<string, unknown>)) {
      if (!objectiveNames.has(key)) throw new Error(`${path}.predictions contains undeclared objective "${key}".`);
    }
    if (!record.errors || typeof record.errors !== "object" || Array.isArray(record.errors)) throw new Error(`${path}.errors must be an object with a non-negative error estimate per objective.`);
    const errors: Record<string, number> = {};
    for (const objective of objectives) {
      const value = (record.errors as Record<string, unknown>)[objective.name];
      if (!nonNegative(value)) throw new Error(`${path}.errors["${objective.name}"] must be a non-negative finite number.`);
      errors[objective.name] = value as number;
    }
    for (const key of Object.keys(record.errors as Record<string, unknown>)) {
      if (!objectiveNames.has(key)) throw new Error(`${path}.errors contains undeclared objective "${key}".`);
    }
    const constraintValues = parseNumberMap(record.constraints, `${path}.constraints`, 50);
    const constraintErrors = parseNumberMap(record.constraintErrors, `${path}.constraintErrors`, 50);
    for (const key of Object.keys(constraintValues)) if (!constraintNames.has(key)) throw new Error(`${path}.constraints contains unknown constraint "${key}".`);
    for (const key of Object.keys(constraintErrors)) if (!constraintNames.has(key)) throw new Error(`${path}.constraintErrors contains unknown constraint "${key}".`);
    for (const [key, value] of Object.entries(constraintErrors)) {
      if (value < 0) throw new Error(`${path}.constraintErrors["${key}"] must be non-negative.`);
    }
    return { id, index, parameters, predictions, errors, constraints: constraintValues, constraintErrors };
  });

  const solvedSet = new Set<string>();
  if (options.solvedCandidateIds !== undefined) {
    if (!Array.isArray(options.solvedCandidateIds)) throw new Error("solvedCandidateIds must be an array when given.");
    for (let i = 0; i < options.solvedCandidateIds.length; i++) {
      const id = parseString(options.solvedCandidateIds[i], `solvedCandidateIds[${i}]`, 120);
      if (!candidateIds.has(id)) throw new Error(`solvedCandidateIds references unknown candidate "${id}".`);
      if (solvedSet.has(id)) throw new Error(`solvedCandidateIds repeats "${id}".`);
      solvedSet.add(id);
    }
  }
  const remainingBefore = Math.max(0, maxSolves - solvesUsed);
  const hardStop = remainingBefore === 0;

  // Feasibility.
  const feasibility = new Map<string, ExperimentCandidateResult["feasibility"]>();
  for (const candidate of parsedCandidates) {
    const evaluations: ExperimentConstraintEvaluation[] = [];
    const unresolvedConstraints: string[] = [];
    const reasons: string[] = [];
    for (const constraint of constraints) {
      const value = candidate.constraints[constraint.name];
      if (value === undefined) {
        unresolvedConstraints.push(constraint.name);
        const reason = `Constraint "${constraint.name}" has no candidate value; feasibility is unresolved.`;
        reasons.push(reason);
        evaluations.push({
          name: constraint.name, op: constraint.op, limit: round(constraint.limit), value: null, error: 0,
          margin: null, robustMargin: null, robustFeasible: null, reason,
        });
        continue;
      }
      const error = candidate.constraintErrors[constraint.name] ?? 0;
      const margin = constraint.op === "le" ? constraint.limit - value : value - constraint.limit;
      const robustMargin = constraint.op === "le" ? constraint.limit - value - error : value - error - constraint.limit;
      const robustFeasible = constraint.op === "le" ? value + error <= constraint.limit : value - error >= constraint.limit;
      let reason: string | undefined;
      if (!robustFeasible) {
        if (constraint.op === "le") {
          reason = error > 0
            ? `Constraint "${constraint.name}" requires value + error = ${round(value + error)} <= ${round(constraint.limit)}; fails with robust margin ${round(robustMargin)}.`
            : `Constraint "${constraint.name}" requires value <= ${round(constraint.limit)}; value ${round(value)} exceeds limit with margin ${round(margin)}.`;
        } else {
          reason = error > 0
            ? `Constraint "${constraint.name}" requires value - error = ${round(value - error)} >= ${round(constraint.limit)}; fails with robust margin ${round(robustMargin)}.`
            : `Constraint "${constraint.name}" requires value >= ${round(constraint.limit)}; value ${round(value)} is below limit with margin ${round(margin)}.`;
        }
        reasons.push(reason);
      }
      evaluations.push({
        name: constraint.name, op: constraint.op, limit: round(constraint.limit), value: round(value), error: round(error),
        margin: round(margin), robustMargin: round(robustMargin), robustFeasible,
        ...(reason ? { reason } : {}),
      });
    }
    feasibility.set(candidate.id, {
      feasible: reasons.length === 0, constraints: evaluations, unresolvedConstraints, reasons: [...new Set(reasons)],
    });
  }
  const feasibleCandidates = parsedCandidates.filter(candidate => feasibility.get(candidate.id)?.feasible === true);
  const referenceCandidates = feasibleCandidates.length > 0 ? feasibleCandidates : parsedCandidates;

  // Objective metrics: min/max range and max error over feasible candidates (fallback all).
  const objectiveScales = objectives.map(objective => {
    const values = referenceCandidates.map(candidate => candidate.predictions[objective.name]);
    const errors = referenceCandidates.map(candidate => candidate.errors[objective.name]);
    return {
      name: objective.name, direction: objective.direction,
      best: objective.direction === "minimize" ? Math.min(...values) : Math.max(...values),
      range: Math.max(...values) - Math.min(...values),
      maxError: Math.max(...errors, 0),
    };
  });
  const objectiveMetricsFor = (candidate: ParsedCandidate): { metrics: ExperimentObjectiveMetric[]; meanLoss: number; meanError: number } => {
    const metrics: ExperimentObjectiveMetric[] = objectives.map((objective, index) => {
      const scale = objectiveScales[index];
      const value = candidate.predictions[objective.name];
      const error = candidate.errors[objective.name];
      const performanceLoss = scale.range <= 1e-24 ? 0 : Math.max(0, Math.min(1, (scale.direction === "minimize" ? value - scale.best : scale.best - value) / scale.range));
      const normalizedError = scale.maxError <= 1e-24 ? 0 : Math.max(0, Math.min(1, error / scale.maxError));
      return {
        name: objective.name, direction: objective.direction, unit: objective.unit ?? null,
        value: round(value), error: round(error), normalizedError: round(normalizedError), performanceLoss: round(performanceLoss),
      };
    });
    return {
      metrics,
      meanLoss: metrics.reduce((sum, metric) => sum + metric.performanceLoss, 0) / metrics.length,
      meanError: metrics.reduce((sum, metric) => sum + metric.normalizedError, 0) / metrics.length,
    };
  };

  // Dominance over feasible candidates only.
  const dominates = (a: ParsedCandidate, b: ParsedCandidate): boolean => {
    let strictlyBetter = false;
    for (const objective of objectives) {
      const av = a.predictions[objective.name];
      const bv = b.predictions[objective.name];
      const better = objective.direction === "minimize" ? av <= bv : av >= bv;
      if (!better) return false;
      const strict = objective.direction === "minimize" ? av < bv : av > bv;
      if (strict) strictlyBetter = true;
    }
    return strictlyBetter;
  };
  const dominatedByMap = new Map<string, string[]>();
  for (const candidate of parsedCandidates) {
    const dominators: string[] = [];
    if (feasibility.get(candidate.id)?.feasible) {
      for (const other of feasibleCandidates) {
        if (other.id !== candidate.id && dominates(other, candidate)) dominators.push(other.id);
      }
    }
    dominatedByMap.set(candidate.id, dominators);
  }

  const rows: ExperimentCandidateResult[] = parsedCandidates.map(candidate => {
    const metrics = objectiveMetricsFor(candidate);
    const feasible = feasibility.get(candidate.id)?.feasible === true;
    const dominatedBy = dominatedByMap.get(candidate.id) ?? [];
    const paretoOptimal = feasible && dominatedBy.length === 0;
    const alreadySolved = solvedSet.has(candidate.id);
    const acquisitionScore = feasible ? round(0.5 * (1 - metrics.meanLoss) + 0.5 * metrics.meanError) : null;
    return {
      id: candidate.id, index: candidate.index, parameters: Object.fromEntries(Object.entries(candidate.parameters).map(([k, v]) => [k, round(v)])),
      predictions: Object.fromEntries(Object.entries(candidate.predictions).map(([k, v]) => [k, round(v)])),
      errors: Object.fromEntries(Object.entries(candidate.errors).map(([k, v]) => [k, round(v)])),
      objectiveMetrics: metrics.metrics,
      meanPerformanceLoss: round(metrics.meanLoss),
      meanNormalizedError: round(metrics.meanError),
      acquisitionScore,
      feasibility: feasibility.get(candidate.id) as ExperimentCandidateResult["feasibility"],
      dominatedBy: [...dominatedBy].sort(), paretoOptimal, alreadySolved,
      selected: false, selectionRank: null, selectionReason: null, requiresConfirmation: false, confirmed: false,
    };
  });
  const rowById = new Map(rows.map(row => [row.id, row]));
  const paretoRows = rows.filter(row => row.paretoOptimal)
    .sort((a, b) => (b.acquisitionScore as number) - (a.acquisitionScore as number) || a.index - b.index);
  const paretoFront = paretoRows.map(row => row.id);

  const findings: string[] = [];
  const infeasibleRows = rows.filter(row => !row.feasibility.feasible);
  if (infeasibleRows.length > 0) {
    findings.push(`Infeasible or unresolved candidate(s) (${infeasibleRows.length}): ${infeasibleRows.map(row => `${row.id} (${row.feasibility.reasons.join(" ")})`).join("; ")}.`);
  }
  if (paretoFront.length > 0) findings.push(`Pareto front (${paretoFront.length} feasible non-dominated candidate(s)): ${paretoFront.join(", ")}.`);

  const batch: ExperimentSelectionReport["batch"] = {
    status: "proposed", requestedBatchSize: batchSize, selectedCount: 0, selected: [],
  };
  let selectedCount = 0;
  let remainingAfter = remainingBefore;
  if (hardStop) {
    batch.status = "budget-exhausted";
    batch.statusReason = `Hard budget stop: ${remainingBefore} solve(s) remain of maxSolves ${maxSolves} (solvesUsed ${solvesUsed}); no batch is proposed.`;
    findings.push(batch.statusReason as string);
  } else if (feasibleCandidates.length === 0) {
    batch.status = "no-feasible-candidates";
    batch.statusReason = "No feasible candidates exist under the declared constraints; no batch is proposed.";
    findings.push(batch.statusReason as string);
  } else {
    const eligible = paretoRows.filter(row => !row.alreadySolved);
    if (eligible.length === 0) {
      batch.status = "no-eligible-candidates";
      batch.statusReason = "All Pareto-optimal feasible candidates have already been solved; no new batch is proposed.";
      findings.push(batch.statusReason as string);
    } else {
      const take = Math.min(batchSize, remainingBefore, eligible.length);
      const chosen = eligible.slice(0, take);
      selectedCount = chosen.length;
      remainingAfter = Math.max(0, remainingBefore - selectedCount);
      if (remainingBefore < batchSize) {
        batch.status = "truncated-by-budget";
        batch.statusReason = `Remaining budget allows only ${remainingBefore} of ${batchSize} requested candidate(s).`;
        findings.push(batch.statusReason as string);
      } else if (eligible.length < batchSize) {
        batch.status = "truncated-by-eligibility";
        batch.statusReason = `Only ${eligible.length} unsolved Pareto-optimal candidate(s) are available for a batch of ${batchSize}.`;
        findings.push(batch.statusReason as string);
      } else {
        batch.status = "proposed";
      }
      chosen.forEach((row, index) => {
        row.selected = true;
        row.selectionRank = index + 1;
        row.requiresConfirmation = true;
        row.selectionReason = `Pareto-optimal feasible candidate ranked by acquisition score ${row.acquisitionScore} = 0.5 × (1 − mean performance loss ${row.meanPerformanceLoss}) + 0.5 × mean normalized error ${row.meanNormalizedError}; confirmation solve required before execution.`;
        const confirmation = {
          required: true as const, confirmed: false as const, status: "awaiting-confirmation" as const,
          reason: `Confirmation solve required for selected Pareto candidate "${row.id}" before execution; no solve has been started.`,
        };
        batch.selected.push({
          candidateId: row.id, parameters: row.parameters, predictions: row.predictions, errors: row.errors,
          acquisitionScore: row.acquisitionScore as number, selectionReason: row.selectionReason, confirmation,
        });
      });
      batch.selectedCount = selectedCount;
      findings.push(`Proposed batch of ${selectedCount} candidate(s) (requested ${batchSize}, remaining budget before ${remainingBefore}, after ${remainingAfter}): ${chosen.map(row => `${row.id} [acquisition ${row.acquisitionScore}; performance loss ${row.meanPerformanceLoss}; normalized error ${row.meanNormalizedError}]`).join(", ")}. Each selected Pareto candidate requires a confirmation solve before execution; none was started.`);
    }
  }
  if (hardStop) {
    batch.selectedCount = 0;
    remainingAfter = 0;
  }

  return {
    version: 1,
    objectives: objectives.map(objective => ({ name: objective.name, direction: objective.direction, unit: objective.unit })),
    constraints: constraints.map(constraint => ({ name: constraint.name, op: constraint.op, limit: round(constraint.limit) })),
    candidates: rows,
    infeasible: infeasibleRows.map(row => ({ candidateId: row.id, reasons: row.feasibility.reasons })),
    paretoFront,
    batch,
    budget: {
      maxSolves, solvesUsed, remainingBefore, remainingAfter, hardStop,
      batchUsesFinalBudget: selectedCount > 0 && remainingAfter === 0,
    },
    approval: {
      required: batch.selectedCount > 0, confirmed: false,
      note: batch.selectedCount > 0
        ? "Each selected Pareto candidate requires a confirmation solve before execution; this tool has not started or approved any solve."
        : "No batch confirmation is requested because no candidate was selected.",
    },
    findings: [...new Set(findings)],
    formula: "Candidate feasibility: for each constraint definition (op le: value + error <= limit; op ge: value - error >= limit), where error is the declared non-negative constraint error estimate (0 when omitted); missing constraint values leave feasibility unresolved/infeasible. For feasible candidates, each objective's performance loss normalizes its prediction between the best and worst feasible prediction in that objective's direction (minimize or maximize): loss = 0 at the best and 1 at the worst (all 0 when range is zero); normalized error = objective error / maximum feasible error (0 when max error is zero). meanPerformanceLoss and meanNormalizedError average across objectives. Acquisition score = 0.5 × (1 − meanPerformanceLoss) + 0.5 × meanNormalizedError, higher being more promising and more uncertain. Candidate A dominates feasible B when A is no worse in every objective (respecting direction) and strictly better in at least one; Pareto-optimal feasible candidates have no dominator. Batch selection considers unsolved Pareto-optimal feasible candidates in descending acquisition score (ties by input order), takes min(batchSize, remaining budget, eligible count), and adds a confirmation requirement for every selected candidate. remainingBefore = max(0, maxSolves − solvesUsed); remainingAfter = max(0, remainingBefore − selectedCount); hardStop when remainingBefore = 0.",
    assumptions: [
      "Candidate predictions and surrogate error estimates are caller-supplied scalars for each declared objective; predictions are treated as point estimates and errors as non-negative scalar error estimates (normalized relative to the largest feasible error per objective). The surrogate itself is not fitted or validated here.",
      "Competing objectives are minimized or maximized as declared without hidden weighting beyond the transparent acquisition score; a single or multiple objectives (up to 4) are supported, and Pareto dominance requires no worse in every objective plus strict improvement in at least one.",
      "Feasibility is conservative: when constraints are declared, candidate constraint values and optional non-negative constraint errors form robust bounds (le: value + error <= limit, ge: value - error >= limit); missing constraint values are unresolved and treated as infeasible with reasons rather than assumed satisfied.",
      "Batch selection draws only from feasible, non-dominated, not-yet-solved Pareto candidates, ranked by acquisition score = 0.5 × (1 − mean normalized performance loss) + 0.5 × mean normalized error; alreadySolved candidate ids are excluded from selection while retained in diagnostics.",
      "Budget is a hard cap: remainingBefore = max(0, maxSolves − solvesUsed), and batch selection never exceeds it. When remainingBefore is 0 the batch is empty with status budget-exhausted; a batch request larger than remaining budget or eligible candidates is explicitly truncated and named.",
      "Every selected Pareto candidate carries requiresConfirmation: true and confirmed: false. Selecting a batch is a proposal awaiting explicit confirmation/solve, never an automatic or implied execution; the tool never launches a solver or marks a candidate as confirmed.",
    ],
    exclusions: [
      "No surrogate fit, Gaussian process, optimization of continuous design variables, objective evaluation or confirmation solver run is performed; predictions/errors/constraints are explicit candidate records supplied by the caller.",
      "Acquisition scoring is a deterministic heuristic over predicted means and scalar error estimates; it is not expected hypervolume improvement, Bayesian optimization, information gain, robust design optimization or proof of convergence to a global optimum.",
      "Pareto dominance is evaluated on supplied point predictions only; prediction uncertainty is not propagated into probabilistic dominance, chance constraints or confidence intervals, and infeasible candidates cannot dominate feasible ones.",
      "Solved candidates are excluded only by explicit solvedCandidateIds; the tool does not know actual solver histories, verify that a confirmation solve matches its predicted values or update the surrogate after solves.",
      "Constraint feasibility treats missing values conservatively and never interpolates or guesses constraints; constraint error estimates are simple additive/subtractive margins, not probabilistic chance constraints or correlated uncertainty propagation.",
      "No candidate, batch or solve is approved, queued, dispatched or written by this tool; selection output requires separate user confirmation for each selected Pareto candidate and separate tool activity to run anything.",
    ],
  };
}

export function experimentSelectionTool(): AppTool {
  return {
    name: "app__run_experiment_selection",
    description:
      "Read-only adaptive multi-objective experiment selection over explicit surrogate candidates. Evaluates predicted objectives with directions and error estimates, robust feasibility constraints (le/ge limits with candidate constraint errors; missing values unresolved), computes Pareto dominance/front, ranks unsolved feasible Pareto candidates by a transparent acquisition score mixing predicted performance loss and normalized uncertainty, enforces a hard maxSolves/solvesUsed budget with explicit truncation or budget-exhausted status, and proposes a batch where each selected Pareto candidate requires confirmation (confirmed: false, awaiting-confirmation). Never fits a surrogate, starts a solve or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["objectives", "candidates", "budget"],
      properties: {
        batchSize: { type: "integer", minimum: 1, maximum: 50 },
        solvedCandidateIds: { type: "array", maxItems: 5000, items: { type: "string", minLength: 1 } },
        objectives: {
          type: "array", minItems: 1, maxItems: 4,
          items: {
            type: "object", additionalProperties: false, required: ["name", "direction"],
            properties: {
              name: { type: "string", minLength: 1 },
              direction: { type: "string", enum: ["minimize", "maximize"] },
              unit: { type: "string", minLength: 1 },
            },
          },
        },
        constraints: {
          type: "array", maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["name", "op", "limit"],
            properties: {
              name: { type: "string", minLength: 1 },
              op: { type: "string", enum: ["le", "ge"] },
              limit: { type: "number" },
            },
          },
        },
        candidates: {
          type: "array", minItems: 1, maxItems: 5000,
          items: {
            type: "object", additionalProperties: false, required: ["predictions", "errors"],
            properties: {
              id: { type: "string", minLength: 1 },
              parameters: { type: "object", additionalProperties: { type: "number" } },
              predictions: { type: "object", additionalProperties: { type: "number" } },
              errors: { type: "object", additionalProperties: { type: "number", minimum: 0 } },
              constraints: { type: "object", additionalProperties: { type: "number" } },
              constraintErrors: { type: "object", additionalProperties: { type: "number", minimum: 0 } },
            },
          },
        },
        budget: {
          type: "object", additionalProperties: false, required: ["maxSolves"],
          properties: {
            maxSolves: { type: "integer", minimum: 1 },
            solvesUsed: { type: "integer", minimum: 0 },
          },
        },
      },
    },
    invoke: async (args) => evaluateExperimentSelection(args as unknown as ExperimentSelectionOptions),
  };
}
