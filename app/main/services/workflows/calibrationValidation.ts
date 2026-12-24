/**
 * Bounded parameter calibration with held-out validation (pure, Electron-free).
 *
 * Fits declared material parameters by weighted linear least squares over
 * training observations only (prediction = offset + Σ beta_j * feature_j),
 * respecting physical box bounds from an explicit initial point, while keeping
 * validation observations strictly out of the fit. Reports fitted values,
 * active bounds, training/validation residuals and errors, design-rank
 * identifiability diagnostics, column and estimate correlations, and exposes
 * non-identifiability instead of presenting a unique parameter split. Never
 * changes a material preset or writes anything.
 */
import type { AppTool } from "../chat/appTools";

export interface CalibrationParameterInput {
  name: string;
  feature?: string;
  min: number;
  max: number;
  initial?: number;
  unit?: string;
}
export interface CalibrationObservationInput {
  id?: string;
  split: "training" | "validation";
  features: Record<string, number>;
  observed: number;
  weight?: number;
}
export interface CalibrationModelInput {
  offset?: number;
}
export interface CalibrationOptions {
  parameters: CalibrationParameterInput[];
  observations: CalibrationObservationInput[];
  model?: CalibrationModelInput;
  rankTolerance?: number;
  correlationThreshold?: number;
  maxIterations?: number;
  tolerance?: number;
}

export interface CalibrationResidualRow {
  id: string;
  split: "training" | "validation";
  observed: number;
  predicted: number;
  residual: number;
  absoluteResidual: number;
  weight: number;
  weightedSquaredResidual: number;
}
export interface CalibrationMetricSet {
  count: number;
  weightSum: number;
  weightedSse: number;
  rmse: number | null;
  mae: number | null;
  maxAbsResidual: number | null;
  rSquared: number | null;
  rSquaredReason?: string;
}
export interface CalibrationReport {
  version: 1;
  model: { offset: number; form: string; objective: string };
  splits: {
    trainingCount: number;
    validationCount: number;
    validationExcludedFromFit: true;
    trainingObservationIds: string[];
    validationObservationIds: string[];
  };
  parameters: Array<{
    name: string;
    feature: string;
    unit: string | null;
    min: number;
    max: number;
    initial: number;
    fitted: number;
    atLowerBound: boolean;
    atUpperBound: boolean;
    activeBound: "lower" | "upper" | null;
  }>;
  convergence: {
    converged: boolean;
    iterations: number;
    maxIterations: number;
    tolerance: number;
    maxCoordinateChange: number;
  };
  objective: { weightedSse: number; halfSse: number };
  metrics: { training: CalibrationMetricSet; validation: CalibrationMetricSet };
  residuals: CalibrationResidualRow[];
  identifiability: {
    identifiable: boolean;
    parameterCount: number;
    activeParameterCount: number;
    zeroColumns: string[];
    rank: number;
    rankTolerance: number;
    eigenvalues: number[];
    conditionNumber: number | null;
    reason?: string;
  };
  columnCorrelations: Array<{
    a: string;
    b: string;
    correlation: number | null;
    available: boolean;
    strong: boolean;
    reason?: string;
  }>;
  parameterCorrelations: {
    available: boolean;
    reason?: string;
    threshold: number;
    pairs: Array<{ a: string; b: string; correlation: number; strong: boolean }>;
    strongPairs: Array<{ a: string; b: string; correlation: number }>;
  };
  approval: { presetChangeRequiresApproval: true; applied: false; note: string };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;

function parseString(value: unknown, path: string, maxLength = 120): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 120): string | null {
  if (value === undefined || value === null) return null;
  return parseString(value, path, maxLength);
}

/** Symmetric Jacobi eigendecomposition: returns eigenvalues descending and matching eigenvectors. */
export function symmetricEigen(matrix: number[][]): { values: number[]; vectors: number[][] } {
  const n = matrix.length;
  const a = matrix.map(row => [...row]);
  const v: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
    if (off <= 1e-24) break;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) <= 1e-18) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k];
          const aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => a[j][j] - a[i][i]);
  return {
    values: order.map(i => a[i][i]),
    vectors: order.map(i => v.map(row => row[i])),
  };
}

export function evaluateCalibrationValidation(options: CalibrationOptions): CalibrationReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Calibration arguments must be an object.");
  const rankTolerance = options.rankTolerance === undefined ? 1e-8 : options.rankTolerance;
  if (!nonNegative(rankTolerance)) throw new Error("rankTolerance must be a non-negative finite number.");
  const correlationThreshold = options.correlationThreshold === undefined ? 0.95 : options.correlationThreshold;
  if (!finite(correlationThreshold) || correlationThreshold <= 0 || correlationThreshold > 1) throw new Error("correlationThreshold must satisfy 0 < threshold <= 1.");
  const maxIterations = options.maxIterations === undefined ? 5000 : options.maxIterations;
  if (!finite(maxIterations) || !Number.isInteger(maxIterations) || maxIterations < 1) throw new Error("maxIterations must be a positive integer.");
  const tolerance = options.tolerance === undefined ? 1e-10 : options.tolerance;
  if (!positive(tolerance)) throw new Error("tolerance must be a positive finite number.");

  let offset = 0;
  if (options.model !== undefined) {
    if (!options.model || typeof options.model !== "object" || Array.isArray(options.model)) throw new Error("model must be an object when given.");
    const model = options.model as unknown as Record<string, unknown>;
    if (model.offset !== undefined) {
      if (!finite(model.offset)) throw new Error("model.offset must be a finite number when given.");
      offset = model.offset as number;
    }
  }

  if (!Array.isArray(options.parameters) || options.parameters.length < 1) throw new Error("parameters needs at least one parameter.");
  if (options.parameters.length > 12) throw new Error("parameters is limited to 12 entries.");
  const parameterNames = new Set<string>();
  const parameters = options.parameters.map((raw, index) => {
    const path = `parameters[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const name = parseString(record.name, `${path}.name`, 80);
    if (parameterNames.has(name)) throw new Error(`Duplicate parameter name "${name}".`);
    parameterNames.add(name);
    const feature = parseOptionalString(record.feature, `${path}.feature`, 120) ?? name;
    if (!finite(record.min) || !finite(record.max) || (record.min as number) >= (record.max as number)) throw new Error(`${path} requires finite min < max bounds.`);
    const min = record.min as number;
    const max = record.max as number;
    let initial = (min + max) / 2;
    if (record.initial !== undefined) {
      if (!finite(record.initial) || (record.initial as number) < min || (record.initial as number) > max) throw new Error(`${path}.initial must be finite and within [min, max].`);
      initial = record.initial as number;
    }
    const unit = parseOptionalString(record.unit, `${path}.unit`, 40);
    return { name, feature, min, max, initial, unit };
  });

  if (!Array.isArray(options.observations)) throw new Error("observations must be an array.");
  if (options.observations.length < 1) throw new Error("observations needs at least one entry.");
  if (options.observations.length > 1000) throw new Error("observations is limited to 1000 entries.");
  const observationIds = new Set<string>();
  const observations = options.observations.map((raw, index) => {
    const path = `observations[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseOptionalString(record.id, `${path}.id`, 100) ?? `observation-${index + 1}`;
    if (observationIds.has(id)) throw new Error(`Duplicate observation id "${id}".`);
    observationIds.add(id);
    if (record.split !== "training" && record.split !== "validation") throw new Error(`${path}.split must be training or validation.`);
    const split = record.split as "training" | "validation";
    if (!record.features || typeof record.features !== "object" || Array.isArray(record.features)) throw new Error(`${path}.features must be a non-empty object of finite numbers.`);
    const featureEntries = Object.entries(record.features as Record<string, unknown>);
    if (featureEntries.length < 1) throw new Error(`${path}.features must contain at least one feature.`);
    const features: Record<string, number> = {};
    for (const [key, value] of featureEntries) {
      if (!key.trim() || key.length > 120) throw new Error(`${path}.features has an invalid feature name "${key}".`);
      if (!finite(value)) throw new Error(`${path}.features["${key}"] must be a finite number.`);
      features[key.trim()] = value;
    }
    for (const parameter of parameters) {
      if (!(parameter.feature in features)) throw new Error(`${path}.features is missing "${parameter.feature}" for parameter "${parameter.name}".`);
    }
    if (!finite(record.observed)) throw new Error(`${path}.observed must be a finite number.`);
    const weight = record.weight === undefined ? 1 : record.weight;
    if (!positive(weight)) throw new Error(`${path}.weight must be a positive finite number when given.`);
    return { id, split, features, observed: record.observed as number, weight: weight as number };
  });
  const training = observations.filter(obs => obs.split === "training");
  const validation = observations.filter(obs => obs.split === "validation");
  if (training.length < 1) throw new Error("observations needs at least one training row.");
  if (validation.length < 1) throw new Error("observations needs at least one validation row; the validation split must be preserved.");
  if (training.length < parameters.length) {
    // Still fit the bounded least-squares problem; identifiability reports rank deficiency, no invented uniqueness.
  }

  const m = parameters.length;
  const nTrain = training.length;
  const xCols = parameters.map(param => training.map(obs => obs.features[param.feature]));
  const yTrain = training.map(obs => obs.observed - offset);
  const wTrain = training.map(obs => obs.weight);

  const gram = Array.from({ length: m }, () => new Array<number>(m).fill(0));
  const rhs = new Array<number>(m).fill(0);
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < nTrain; i++) rhs[j] += wTrain[i] * xCols[j][i] * yTrain[i];
    for (let k = j; k < m; k++) {
      let sum = 0;
      for (let i = 0; i < nTrain; i++) sum += wTrain[i] * xCols[j][i] * xCols[k][i];
      gram[j][k] = sum;
      gram[k][j] = sum;
    }
  }
  const beta = parameters.map(param => param.initial);
  const residual = yTrain.map((y, i) => y - beta.reduce((sum, b, j) => sum + b * xCols[j][i], 0));
  let iterations = 0;
  let maxChange = 0;
  let converged = false;
  while (iterations < maxIterations) {
    iterations += 1;
    maxChange = 0;
    for (let j = 0; j < m; j++) {
      const denom = gram[j][j];
      if (!(denom > 1e-24)) continue;
      let numerator = 0;
      for (let i = 0; i < nTrain; i++) numerator += wTrain[i] * xCols[j][i] * residual[i];
      numerator += denom * beta[j];
      const unconstrained = numerator / denom;
      const next = Math.min(parameters[j].max, Math.max(parameters[j].min, unconstrained));
      const delta = next - beta[j];
      if (delta !== 0) {
        beta[j] = next;
        for (let i = 0; i < nTrain; i++) residual[i] -= delta * xCols[j][i];
      }
      if (Math.abs(delta) > maxChange) maxChange = Math.abs(delta);
    }
    if (maxChange <= tolerance) { converged = true; break; }
  }

  const predict = (obs: typeof observations[number]): number => offset + parameters.reduce((sum, param, j) => sum + beta[j] * obs.features[param.feature], 0);
  const residuals: CalibrationResidualRow[] = observations.map(obs => {
    const predicted = predict(obs);
    const res = predicted - obs.observed;
    return {
      id: obs.id, split: obs.split, observed: round(obs.observed), predicted: round(predicted),
      residual: round(res), absoluteResidual: round(Math.abs(res)), weight: round(obs.weight),
      weightedSquaredResidual: round(obs.weight * res * res),
    };
  });
  const metricSet = (rows: typeof observations): CalibrationMetricSet => {
    const count = rows.length;
    let weightSum = 0;
    let weightedSse = 0;
    let absSum = 0;
    let maxAbs = 0;
    for (const row of rows) {
      const predicted = predict(row);
      const res = predicted - row.observed;
      weightSum += row.weight;
      weightedSse += row.weight * res * res;
      absSum += Math.abs(res);
      if (Math.abs(res) > maxAbs) maxAbs = Math.abs(res);
    }
    const mean = rows.reduce((sum, row) => sum + row.weight * row.observed, 0) / weightSum;
    let ssTot = 0;
    for (const row of rows) ssTot += row.weight * (row.observed - mean) ** 2;
    const rSquared = ssTot <= 1e-24 ? null : 1 - weightedSse / ssTot;
    return {
      count, weightSum: round(weightSum), weightedSse: round(weightedSse),
      rmse: weightSum > 0 ? round(Math.sqrt(weightedSse / weightSum)) : null,
      mae: count > 0 ? round(absSum / count) : null,
      maxAbsResidual: count > 0 ? round(maxAbs) : null,
      rSquared: rSquared === null ? null : round(rSquared),
      ...(rSquared === null ? { rSquaredReason: "Weighted observed variance is zero; R² is undefined." } : {}),
    };
  };
  const trainingMetrics = metricSet(training);
  const validationMetrics = metricSet(validation);

  // Identifiability and correlations from the weighted training design.
  const activeIndices: number[] = [];
  const zeroColumns: string[] = [];
  for (let j = 0; j < m; j++) {
    if (gram[j][j] > 1e-24) activeIndices.push(j);
    else zeroColumns.push(parameters[j].name);
  }
  let eigenvalues: number[] = [];
  let rank = 0;
  let conditionNumber: number | null = null;
  let parameterCorrelations: CalibrationReport["parameterCorrelations"] = {
    available: false, reason: "No active parameter columns; parameter correlations are undefined.",
    threshold: correlationThreshold, pairs: [], strongPairs: [],
  };
  if (activeIndices.length > 0) {
    const k = activeIndices.length;
    const correlationMatrix = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => {
      if (i === j) return 1;
      const a = activeIndices[i];
      const b = activeIndices[j];
      const value = gram[a][b] / Math.sqrt(gram[a][a] * gram[b][b]);
      return Math.max(-1, Math.min(1, value));
    }));
    const eigen = symmetricEigen(correlationMatrix);
    eigenvalues = eigen.values;
    rank = eigenvalues.filter(value => value > rankTolerance).length;
    const minEig = eigenvalues[eigenvalues.length - 1];
    const maxEig = eigenvalues[0];
    conditionNumber = minEig > rankTolerance ? round(maxEig / minEig) : null;
    const fullIdentifiable = zeroColumns.length === 0 && rank === m;
    if (fullIdentifiable) {
      const rInv = Array.from({ length: k }, () => new Array<number>(k).fill(0));
      for (let idx = 0; idx < k; idx++) {
        const lambda = eigenvalues[idx];
        const vector = eigen.vectors[idx];
        for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) rInv[i][j] += (vector[i] * vector[j]) / lambda;
      }
      const pairs: Array<{ a: string; b: string; correlation: number; strong: boolean }> = [];
      for (let i = 0; i < k; i++) {
        for (let j = i + 1; j < k; j++) {
          const denom = Math.sqrt(rInv[i][i] * rInv[j][j]);
          const corr = denom > 0 ? Math.max(-1, Math.min(1, rInv[i][j] / denom)) : 0;
          pairs.push({ a: parameters[activeIndices[i]].name, b: parameters[activeIndices[j]].name, correlation: round(corr), strong: Math.abs(corr) >= correlationThreshold });
        }
      }
      parameterCorrelations = {
        available: true, threshold: correlationThreshold, pairs,
        strongPairs: pairs.filter(pair => pair.strong).map(({ a, b, correlation }) => ({ a, b, correlation })),
      };
    } else {
      const reason = `Training design is rank-deficient (rank ${rank} of ${m} parameter${m === 1 ? "" : "s"}${zeroColumns.length ? `; zero feature column(s): ${zeroColumns.join(", ")}` : ""}); parameter estimates are not uniquely identifiable.`;
      parameterCorrelations = { available: false, reason, threshold: correlationThreshold, pairs: [], strongPairs: [] };
    }
  } else {
    parameterCorrelations = {
      available: false,
      reason: `Training design is rank-deficient (rank 0 of ${m} parameter${m === 1 ? "" : "s"}; zero feature column(s): ${zeroColumns.join(", ")}); parameter estimates are not uniquely identifiable.`,
      threshold: correlationThreshold, pairs: [], strongPairs: [],
    };
  }
  const activeSet = new Set(activeIndices);
  const columnCorrelations: CalibrationReport["columnCorrelations"] = [];
  for (let i = 0; i < m; i++) {
    for (let j = i + 1; j < m; j++) {
      if (!activeSet.has(i) || !activeSet.has(j)) {
        columnCorrelations.push({
          a: parameters[i].name, b: parameters[j].name, correlation: null, available: false, strong: false,
          reason: `At least one of "${parameters[i].name}" or "${parameters[j].name}" has a zero feature column in training observations.`,
        });
        continue;
      }
      const corr = Math.max(-1, Math.min(1, gram[i][j] / Math.sqrt(gram[i][i] * gram[j][j])));
      columnCorrelations.push({
        a: parameters[i].name, b: parameters[j].name, correlation: round(corr),
        available: true, strong: Math.abs(corr) >= correlationThreshold,
      });
    }
  }
  const identifiable = zeroColumns.length === 0 && rank === m;
  const identifiabilityReason = identifiable
    ? undefined
    : `Training design is rank-deficient (rank ${rank} of ${m} parameter${m === 1 ? "" : "s"}${zeroColumns.length ? `; zero feature column(s): ${zeroColumns.join(", ")}` : ""}); parameters are not uniquely identifiable from these observations.`;

  const fittedParameters = parameters.map((param, j) => {
    const fitted = beta[j];
    const span = param.max - param.min;
    const eps = Math.max(1e-9, span * 1e-9);
    const atLowerBound = Math.abs(fitted - param.min) <= eps;
    const atUpperBound = Math.abs(fitted - param.max) <= eps;
    return {
      name: param.name, feature: param.feature, unit: param.unit, min: round(param.min), max: round(param.max),
      initial: round(param.initial), fitted: round(fitted),
      atLowerBound, atUpperBound,
      activeBound: atLowerBound ? "lower" as const : atUpperBound ? "upper" as const : null,
    };
  });

  const findings: string[] = [];
  const fitSummary = fittedParameters.map(param => `${param.name} = ${param.fitted}${param.unit ? ` ${param.unit}` : ""} [bounds ${param.min}, ${param.max}]`).join(", ");
  if (identifiable) {
    findings.push(`Calibration fitted ${m} parameter(s) over ${training.length} training observation(s) with ${validation.length} validation observation(s) held out: ${fitSummary}; training RMSE ${trainingMetrics.rmse}, validation RMSE ${validationMetrics.rmse}${validationMetrics.rSquared === null ? "" : `, validation R² ${validationMetrics.rSquared}`}.`);
  } else {
    findings.push(`Non-identifiability exposed: ${identifiabilityReason} Fitted values (${fitSummary}) are one bounded solution and must not be reported as unique material parameters.`);
  }
  if (!converged) findings.push(`Coordinate descent did not converge within ${maxIterations} iteration(s) (max change ${round(maxChange)} > tolerance ${tolerance}); objective and fitted values are at the solver stop and require review.`);
  for (const param of fittedParameters) {
    if (param.activeBound) findings.push(`Parameter "${param.name}" is at its ${param.activeBound} bound ${param.activeBound === "lower" ? param.min : param.max}; the estimate is bound-limited.`);
  }
  for (const pair of columnCorrelations) {
    if (pair.available && pair.strong) findings.push(`Strong training column correlation (|r| ≥ ${correlationThreshold}): ${pair.a}/${pair.b} = ${pair.correlation}; the observations may not separate these parameters.`);
  }
  if (parameterCorrelations.available) {
    for (const pair of parameterCorrelations.strongPairs) findings.push(`Strong parameter estimate correlation (|r| ≥ ${correlationThreshold}): ${pair.a}/${pair.b} = ${pair.correlation}.`);
  } else if (parameterCorrelations.reason) {
    findings.push(`Parameter correlation unavailable: ${parameterCorrelations.reason}`);
  }
  if (validationMetrics.rmse !== null && trainingMetrics.rmse !== null && validationMetrics.rmse > trainingMetrics.rmse * 2 + 1e-12) {
    findings.push(`Validation RMSE ${validationMetrics.rmse} is much larger than training RMSE ${trainingMetrics.rmse}; inspect held-out residuals for overfitting or a model mismatch.`);
  }

  return {
    version: 1,
    model: {
      offset: round(offset),
      form: `predicted = ${round(offset)} + ${parameters.map(param => `${param.name} * ${param.feature}`).join(" + ")}`,
      objective: "weighted least squares 0.5 × Σ_training weight_i × (predicted_i − observed_i)² with box bounds",
    },
    splits: {
      trainingCount: training.length,
      validationCount: validation.length,
      validationExcludedFromFit: true,
      trainingObservationIds: training.map(obs => obs.id),
      validationObservationIds: validation.map(obs => obs.id),
    },
    parameters: fittedParameters,
    convergence: {
      converged, iterations, maxIterations, tolerance: round(tolerance), maxCoordinateChange: round(maxChange),
    },
    objective: { weightedSse: trainingMetrics.weightedSse, halfSse: round(trainingMetrics.weightedSse / 2) },
    metrics: { training: trainingMetrics, validation: validationMetrics },
    residuals,
    identifiability: {
      identifiable, parameterCount: m, activeParameterCount: activeIndices.length, zeroColumns,
      rank, rankTolerance: round(rankTolerance), eigenvalues: eigenvalues.map(round),
      conditionNumber,
      ...(identifiabilityReason ? { reason: identifiabilityReason } : {}),
    },
    columnCorrelations,
    parameterCorrelations,
    approval: {
      presetChangeRequiresApproval: true,
      applied: false,
      note: "Calibration is read-only. Applying fitted parameter values to a material preset requires a separate reviewed/approved change.",
    },
    findings: [...new Set(findings)],
    formula: "Prediction: y_hat_i = offset + Σ_j β_j x_ij, where x_ij is observation i's declared feature for parameter j. Fit only on split='training' rows minimizing 0.5 Σ w_i (y_hat_i − y_i)² subject to min_j ≤ β_j ≤ max_j; coordinate descent updates β_j ← clip((Σ w_i x_ij r_i + G_jj β_j)/G_jj, min_j, max_j) with residual r updated incrementally, starting at initial_j (default midpoint) until max coordinate change ≤ tolerance or maxIterations. G_jk = Σ_training w_i x_ij x_ik. Validation rows are never used in fitting. Weighted SSE = Σ w_i (y_hat_i − y_i)²; RMSE = sqrt(weightedSSE / Σ w_i); MAE is the unweighted mean |residual|; maxAbsResidual is the largest |residual|; R² = 1 − weightedSSE / Σ w_i(y_i − weightedMean)² (null when observed weighted variance is ~0). Identifiability: normalized training column correlation matrix R_ij = G_ij / sqrt(G_ii G_jj) among non-zero columns; Jacobi eigenvalues λ; rank = count(λ > rankTolerance); identifiable only when every column is non-zero and rank = parameterCount; conditionNumber = max λ/min λ when min λ > rankTolerance. Parameter-estimate correlations use R⁻¹ = Σ_k v_k v_kᵀ/λ_k and Corr_ij = (R⁻¹)_ij / sqrt((R⁻¹)_ii (R⁻¹)_jj); rank-deficient designs withhold them and report column correlations instead.",
    assumptions: [
      "Parameters enter the prediction linearly as β_j × feature_j with a declared fixed offset; a nonlinear material law must be supplied through explicit feature values or a separate linearized formulation, and the model form is treated as caller-declared and fixed.",
      "Training and validation splits are explicit per observation and preserved exactly; validation observations influence only the reported validation metrics/residuals, never the fitted parameters, objective or identifiability matrix.",
      "Box bounds min ≤ β_j ≤ max_j are enforced at every coordinate-descent update; active-bound estimates are bound-limited and reported as such. Weights must be positive and multiply squared residuals; default weight is 1.",
      "Identifiability is assessed from the weighted training design's normalized column structure: zero feature columns, rank below parameter count (eigenvalue ≤ rankTolerance) or strong column correlation indicate that the supplied observations may not uniquely separate parameters. Non-identifiability is reported rather than resolving a preferred parameter split.",
      "Coordinate descent is deterministic from the supplied initial values and converges to a bounded minimum for convex quadratic objectives; stopping at maxIterations without tolerance convergence is reported and requires review. Parameter-estimate correlations are only available for a full-rank normalized design through its inverse.",
      "Fitted values are analysis output only; changing a material preset is a separate write requiring explicit user approval, and this tool never applies or persists them.",
    ],
    exclusions: [
      "No finite-element solve, sensitivity/adjoint run, experiment design selection or material-preset write is performed; observation features and values are caller-supplied.",
      "Nonlinear parameter dependence, multi-modal objectives, inequality constraints beyond box bounds, prior distributions/Bayesian posteriors, regularization/ridge terms and robust loss functions are outside this linear weighted least-squares calibration.",
      "Residuals and R² describe only the supplied observations; they are not a proof of physical validity, model adequacy, uniqueness for unobserved conditions or predictive uncertainty outside the observed feature domain.",
      "When the training design is rank-deficient, zero-column or strongly collinear, fitted values and individual parameter values are not identifiable; the tool speaks of one bounded solution and does not attribute causal meaning to correlated or inactive parameters.",
      "Validation metrics assess only the declared validation rows and require at least one validation row; they are not cross-validation, repeated holdout or statistical confidence intervals, and missing validation data is refused rather than fabricated.",
      "No unit conversion is applied between feature/observed/parameter labels; units are caller-declared metadata and model consistency is the caller's responsibility.",
    ],
  };
}

export function calibrationValidationTool(): AppTool {
  return {
    name: "app__run_calibration_validation",
    description:
      "Read-only bounded material-parameter calibration with held-out validation. Fits declared linear-in-features parameters (offset + Σ β_j feature_j) by weighted least squares on training observations only, enforces box bounds from explicit initial values by deterministic coordinate descent, reports fitted values/active bounds, training and held-out validation residuals/RMSE/MAE/max residual/R², normalized training design rank/eigenvalues/condition number, column and estimate correlations, and exposes non-identifiability (rank deficiency, zero feature columns, strongly correlated columns) instead of claiming unique parameters. Validation rows and applying changes to a material preset are never automatic: preset application requires separate approval. Returns findings/formula/assumptions/exclusions; never solves or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["parameters", "observations"],
      properties: {
        rankTolerance: { type: "number", minimum: 0 },
        correlationThreshold: { type: "number", exclusiveMinimum: 0, maximum: 1 },
        maxIterations: { type: "integer", minimum: 1 },
        tolerance: { type: "number", exclusiveMinimum: 0 },
        model: {
          type: "object", additionalProperties: false,
          properties: { offset: { type: "number" } },
        },
        parameters: {
          type: "array", minItems: 1, maxItems: 12,
          items: {
            type: "object", additionalProperties: false, required: ["name", "min", "max"],
            properties: {
              name: { type: "string", minLength: 1 }, feature: { type: "string", minLength: 1 },
              min: { type: "number" }, max: { type: "number" }, initial: { type: "number" },
              unit: { type: "string", minLength: 1 },
            },
          },
        },
        observations: {
          type: "array", minItems: 1, maxItems: 1000,
          items: {
            type: "object", additionalProperties: false, required: ["split", "features", "observed"],
            properties: {
              id: { type: "string", minLength: 1 },
              split: { type: "string", enum: ["training", "validation"] },
              features: { type: "object", minProperties: 1, additionalProperties: { type: "number" } },
              observed: { type: "number" },
              weight: { type: "number", exclusiveMinimum: 0 },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateCalibrationValidation(args as unknown as CalibrationOptions),
  };
}
