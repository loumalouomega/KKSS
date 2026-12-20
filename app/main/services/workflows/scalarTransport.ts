/**
 * Scalar transport and numerical-diffusion diagnostics over supplied periodic
 * profiles (pure, Electron-free).
 *
 * Each profile lives on one uniform periodic grid `[0, domainLength)` and is
 * integrated with the periodic trapezoidal rule (`mass = dx × Σ values`). The
 * tool tracks injected/retained/discharged mass, absolute and relative mass
 * drift (a near-zero expected mass never becomes a division by zero), bounds
 * overshoot/undershoot, front widths between low/high peak fractions, the
 * circular first-moment centroid, phase error against the exact advection
 * `velocity × time` (wrapped modulo the domain), and amplitude retention
 * relative to the initial peak — keeping phase error and amplitude loss
 * separate. Profiles are compared only when another run has the same physical
 * sampling time and Courant number `|velocity| × dt / dx`. Nothing is solved,
 * resampled or written.
 */
import type { AppTool } from "../chat/appTools";
import { scalarProfileKernel } from "./kkssCore";

export interface ScalarProfileInput {
  time: number;
  values: number[];
  /** Cumulative scalar mass injected since t = 0 (non-negative, default 0). */
  injected?: number;
  /** Cumulative scalar mass discharged since t = 0 (non-negative, default 0). */
  discharged?: number;
}

export interface ScalarTransportRunInput {
  id: string;
  discretization: string;
  timeStep: number;
  profiles: ScalarProfileInput[];
}

export interface ScalarTransportOptions {
  domainLength: number;
  velocity: number;
  initialProfile: number[];
  bounds?: { min?: number; max?: number };
  timeTolerance?: number;
  courantTolerance?: number;
  massTolerancePercent?: number;
  thresholds?: { lowFraction?: number; highFraction?: number };
  runs: ScalarTransportRunInput[];
}

export interface FrontCrossings {
  leftLow: number;
  leftHigh: number;
  rightHigh: number;
  rightLow: number;
}

export interface FrontWidthResult {
  available: boolean;
  reason?: string;
  lowFraction: number;
  highFraction: number;
  peakIndex: number | null;
  peakValue: number | null;
  leftWidth: number | null;
  rightWidth: number | null;
  meanFrontWidth: number | null;
  pulseWidthAtLow: number | null;
  pulseWidthAtHigh: number | null;
  crossings: FrontCrossings | null;
}

export interface MassBudgetResult {
  initialMass: number;
  injected: number;
  discharged: number;
  expectedMass: number;
  retainedMass: number;
  massError: number;
  nearZeroThreshold: number;
  relativeDriftPercent: number | null;
  relativeDriftReason?: string;
  withinTolerance: boolean;
  tolerancePercent: number;
}

export interface PhaseResult {
  initialCentroid: number | null;
  centroid: number | null;
  expectedShift: number | null;
  actualShift: number | null;
  phaseError: number | null;
  reason?: string;
}

export interface AmplitudeResult {
  initialPeak: number;
  peak: number;
  retention: number | null;
  loss: number | null;
  reason?: string;
}

export interface ProfileAnalysis {
  time: number;
  courant: number;
  mass: number;
  massBudget: MassBudgetResult;
  bounds: { min: number; max: number; allowedMin: number; allowedMax: number };
  overshoot: number;
  undershoot: number;
  boundsViolated: boolean;
  phase: PhaseResult;
  amplitude: AmplitudeResult;
  frontWidth: FrontWidthResult;
  findings: string[];
}

export interface ScalarRunAnalysis {
  id: string;
  discretization: string;
  timeStep: number;
  courant: number;
  dx: number;
  profiles: ProfileAnalysis[];
  findings: string[];
}

export interface ComparisonRow {
  runId: string;
  discretization: string;
  phaseError: number | null;
  amplitudeRetention: number | null;
  amplitudeLoss: number | null;
  massDriftPercent: number | null;
  overshoot: number;
  undershoot: number;
  peak: number;
  leftFrontWidth: number | null;
  rightFrontWidth: number | null;
}

export interface ComparisonGroup {
  time: number;
  courant: number;
  rows: ComparisonRow[];
  spreads: {
    phaseError: number | null;
    amplitudeRetention: number | null;
    massDriftPercent: number | null;
  };
}

export interface UnmatchedProfile {
  runId: string;
  time: number;
  courant: number;
  reason: string;
}

export interface ScalarTransportReport {
  version: 1;
  grid: { points: number; domainLength: number; dx: number };
  velocity: number;
  initial: {
    mass: number;
    min: number;
    max: number;
    peak: number;
    centroid: number | null;
    centroidReason?: string;
    allowedBounds: { min: number; max: number };
  };
  thresholds: { lowFraction: number; highFraction: number };
  tolerances: { timeTolerance: number; courantTolerance: number; massTolerancePercent: number };
  runs: ScalarRunAnalysis[];
  comparisons: ComparisonGroup[];
  matchedProfileCount: number;
  unmatchedProfiles: UnmatchedProfile[];
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonEmpty = (value: unknown, name: string, max = 120): string => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} must be a non-empty string.`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${name} is limited to ${max} characters.`);
  return text;
};
const parseValues = (raw: unknown, count: number, name: string): number[] => {
  if (!Array.isArray(raw) || raw.length !== count) throw new Error(`${name} must contain ${count} finite numbers.`);
  for (let i = 0; i < raw.length; i++) {
    if (!finite(raw[i])) throw new Error(`${name}[${i}] must be a finite number.`);
  }
  return raw as number[];
};
const wrapSigned = (delta: number, length: number): number => {
  let remainder = ((delta % length) + length) % length;
  if (remainder > length / 2) remainder -= length;
  return remainder;
};
const close = (a: number, b: number, tolerance: number): boolean => Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(a), Math.abs(b));

export interface ScalarProfileMetrics {
  sum: number;
  min: number;
  max: number;
  peakIndex: number;
  centroidReal: number;
  centroidImag: number;
  centroidAbsSum: number;
  leftLowDistance: number | null;
  leftHighDistance: number | null;
  rightHighDistance: number | null;
  rightLowDistance: number | null;
  failedCrossing: number;
}

/** TypeScript oracle/fallback for the scalar-profile numeric kernel. */
export function scalarProfileMetricsTs(values: readonly number[], dx: number, domainLength: number, lowFraction: number, highFraction: number): ScalarProfileMetrics {
  const n = values.length;
  let sum = 0, min = values[0], max = values[0], peakIndex = 0;
  let real = 0, imag = 0, sumAbs = 0;
  for (let j = 0; j < n; j++) {
    const value = values[j];
    sum += value;
    if (value < min) min = value;
    if (value > max) { max = value; peakIndex = j; }
    const angle = (2 * Math.PI * j) / n;
    real += value * Math.cos(angle);
    imag += value * Math.sin(angle);
    sumAbs += Math.abs(value);
  }
  const findCrossing = (direction: 1 | -1, level: number): number | null => {
    let previous = max;
    for (let step = 1; step < n; step++) {
      const index = ((peakIndex + direction * step) % n + n) % n;
      const value = values[index];
      if (previous >= level && value < level) {
        const fraction = (previous - level) / (previous - value);
        return ((step - 1) + fraction) * dx;
      }
      previous = value;
    }
    return null;
  };
  let leftLowDistance: number | null = null;
  let leftHighDistance: number | null = null;
  let rightHighDistance: number | null = null;
  let rightLowDistance: number | null = null;
  let failedCrossing = 0;
  if (max > 0) {
    leftLowDistance = findCrossing(-1, lowFraction * max);
    leftHighDistance = findCrossing(-1, highFraction * max);
    rightHighDistance = findCrossing(1, highFraction * max);
    rightLowDistance = findCrossing(1, lowFraction * max);
    const crossings = [leftLowDistance, leftHighDistance, rightHighDistance, rightLowDistance];
    const missing = crossings.findIndex(crossing => crossing === null);
    if (missing >= 0) failedCrossing = missing + 1;
  }
  void domainLength;
  return {
    sum, min, max, peakIndex, centroidReal: real, centroidImag: imag, centroidAbsSum: sumAbs,
    leftLowDistance, leftHighDistance, rightHighDistance, rightLowDistance, failedCrossing,
  };
}

function scalarProfileMetricsWasm(values: readonly number[], dx: number, domainLength: number, lowFraction: number, highFraction: number): ScalarProfileMetrics | undefined {
  const out = scalarProfileKernel(values, dx, domainLength, lowFraction, highFraction);
  if (!out || out.length !== 12) return undefined;
  const nullable = (value: number): number | null => Number.isNaN(value) ? null : value;
  return {
    sum: out[0], min: out[1], max: out[2], peakIndex: out[3],
    centroidReal: out[4], centroidImag: out[5], centroidAbsSum: out[6],
    leftLowDistance: nullable(out[7]), leftHighDistance: nullable(out[8]),
    rightHighDistance: nullable(out[9]), rightLowDistance: nullable(out[10]),
    failedCrossing: out[11],
  };
}

function circularCentroidFromMetrics(metrics: ScalarProfileMetrics, length: number): { value: number | null; reason?: string } {
  if (!(metrics.centroidAbsSum > 0)) return { value: null, reason: "Profile is identically zero; circular centroid is undefined." };
  if (Math.hypot(metrics.centroidReal, metrics.centroidImag) <= 1e-12 * metrics.centroidAbsSum) {
    return { value: null, reason: "Profile has no single circular first moment (cancellation); circular centroid is undefined." };
  }
  let angle = Math.atan2(metrics.centroidImag, metrics.centroidReal);
  if (angle < 0) angle += 2 * Math.PI;
  return { value: (angle / (2 * Math.PI)) * length };
}

function frontWidthFromMetrics(metrics: ScalarProfileMetrics, dx: number, lowFraction: number, highFraction: number): FrontWidthResult {
  const peakValue = metrics.max;
  const peakIndex = metrics.peakIndex;
  const unavailable = (reason: string): FrontWidthResult => ({
    available: false, reason, lowFraction, highFraction,
    peakIndex: null, peakValue: null, leftWidth: null, rightWidth: null, meanFrontWidth: null,
    pulseWidthAtLow: null, pulseWidthAtHigh: null, crossings: null,
  });
  if (!(peakValue > 0)) return unavailable("Peak value is not positive; front widths relative to the peak are undefined.");
  const crossings = [metrics.leftLowDistance, metrics.leftHighDistance, metrics.rightHighDistance, metrics.rightLowDistance];
  if (metrics.failedCrossing !== 0 || crossings.some(distance => distance === null)) {
    const index = metrics.failedCrossing > 0 ? metrics.failedCrossing - 1 : crossings.findIndex(distance => distance === null);
    const level = ((index === 0 || index === 3) ? lowFraction : highFraction) * peakValue;
    const direction = index <= 1 ? "left" : "right";
    const reason = `Profile never falls below ${round(level)} (${round((level / peakValue) * 100)}% of peak) on the ${direction} side of its peak.`;
    return { ...unavailable(reason), peakIndex, peakValue: round(peakValue) };
  }
  const [leftLow, leftHigh, rightHigh, rightLow] = crossings as [number, number, number, number];
  const leftWidth = Math.max(0, leftLow - leftHigh);
  const rightWidth = Math.max(0, rightLow - rightHigh);
  return {
    available: true,
    lowFraction, highFraction,
    peakIndex, peakValue: round(peakValue),
    leftWidth: round(leftWidth),
    rightWidth: round(rightWidth),
    meanFrontWidth: round((leftWidth + rightWidth) / 2),
    pulseWidthAtLow: round(leftLow + rightLow),
    pulseWidthAtHigh: round(leftHigh + rightHigh),
    crossings: {
      leftLow: round(leftLow), leftHigh: round(leftHigh),
      rightHigh: round(rightHigh), rightLow: round(rightLow),
    },
  };
}

function evaluateProfile(
  metrics: ScalarProfileMetrics,
  time: number,
  courant: number,
  dx: number,
  initial: {
    profile: number[];
    mass: number;
    peak: number;
    centroid: number | null;
    centroidReason?: string;
  },
  options: {
    domainLength: number;
    velocity: number;
    allowedMin: number;
    allowedMax: number;
    injected: number;
    discharged: number;
    massTolerancePercent: number;
    lowFraction: number;
    highFraction: number;
  }
): ProfileAnalysis {
  const findings: string[] = [];
  const retainedMass = dx * metrics.sum;
  if (!Number.isFinite(retainedMass)) throw new Error(`Profile mass at time ${time} is not finite.`);
  const expectedMass = initial.mass + options.injected - options.discharged;
  const massError = retainedMass - expectedMass;
  const scale = Math.max(1, Math.abs(initial.mass), Math.abs(options.injected), Math.abs(options.discharged));
  const nearZeroThreshold = 1e-12 * scale;
  let relativeDriftPercent: number | null;
  let relativeDriftReason: string | undefined;
  let withinTolerance: boolean;
  if (Math.abs(expectedMass) <= nearZeroThreshold) {
    relativeDriftPercent = null;
    relativeDriftReason = "Expected mass is near zero; relative drift is undefined and was not divided by zero (absolute massError is reported).";
    withinTolerance = Math.abs(massError) <= nearZeroThreshold;
  } else {
    relativeDriftPercent = (massError / Math.abs(expectedMass)) * 100;
    withinTolerance = Math.abs(relativeDriftPercent) <= options.massTolerancePercent;
  }

  const min = metrics.min;
  const max = metrics.max;
  const overshoot = Math.max(0, max - options.allowedMax);
  const undershoot = Math.max(0, options.allowedMin - min);
  const boundsViolated = overshoot > 1e-15 || undershoot > 1e-15;
  if (overshoot > 1e-15) findings.push(`At time ${time}, profile exceeds the upper bound ${options.allowedMax} by ${round(overshoot)}.`);
  if (undershoot > 1e-15) findings.push(`At time ${time}, profile falls below the lower bound ${options.allowedMin} by ${round(undershoot)}.`);

  const centroid = circularCentroidFromMetrics(metrics, options.domainLength);
  let phase: PhaseResult;
  if (initial.centroid === null || initial.centroidReason) {
    phase = {
      initialCentroid: initial.centroid, centroid: centroid.value ? round(centroid.value) : null,
      expectedShift: null, actualShift: null, phaseError: null,
      reason: `Initial circular centroid is unavailable: ${initial.centroidReason ?? "undefined"}.`,
    };
  } else if (centroid.value === null) {
    phase = {
      initialCentroid: round(initial.centroid), centroid: null,
      expectedShift: null, actualShift: null, phaseError: null,
      reason: `Current circular centroid is unavailable: ${centroid.reason ?? "undefined"}.`,
    };
  } else {
    const expectedShift = wrapSigned(options.velocity * time, options.domainLength);
    const actualShift = wrapSigned(centroid.value - initial.centroid, options.domainLength);
    const phaseError = wrapSigned(actualShift - expectedShift, options.domainLength);
    phase = {
      initialCentroid: round(initial.centroid),
      centroid: round(centroid.value),
      expectedShift: round(expectedShift),
      actualShift: round(actualShift),
      phaseError: round(phaseError),
    };
    if (Math.abs(options.velocity * time) > options.domainLength / 2) {
      findings.push(`At time ${time}, |velocity × time| exceeds half the domain (${round(options.domainLength / 2)}); phase error is wrapped modulo the domain length and is ambiguous beyond one half-period.`);
    }
  }

  const peak = metrics.max;
  let amplitude: AmplitudeResult;
  if (!(initial.peak > 0)) {
    amplitude = { initialPeak: round(initial.peak), peak: round(peak), retention: null, loss: null, reason: "Initial profile peak is not positive; amplitude retention is undefined." };
  } else {
    const retention = peak / initial.peak;
    amplitude = { initialPeak: round(initial.peak), peak: round(peak), retention: round(retention), loss: round(1 - retention) };
  }

  const front = frontWidthFromMetrics(metrics, dx, options.lowFraction, options.highFraction);

  if (relativeDriftPercent === null) {
    if (!withinTolerance) findings.push(`At time ${time}, absolute mass error ${round(massError)} exceeds the near-zero absolute threshold ${round(nearZeroThreshold)} (relative drift is undefined).`);
  } else if (!withinTolerance) {
    findings.push(`At time ${time}, mass drift ${round(relativeDriftPercent)}% exceeds tolerance ${options.massTolerancePercent}% (retained ${round(retainedMass)}, expected ${round(expectedMass)}, error ${round(massError)}).`);
  }

  return {
    time,
    courant: round(courant),
    mass: round(retainedMass),
    massBudget: {
      initialMass: round(initial.mass),
      injected: round(options.injected),
      discharged: round(options.discharged),
      expectedMass: round(expectedMass),
      retainedMass: round(retainedMass),
      massError: round(massError),
      nearZeroThreshold: round(nearZeroThreshold),
      relativeDriftPercent: relativeDriftPercent === null ? null : round(relativeDriftPercent),
      ...(relativeDriftReason ? { relativeDriftReason } : {}),
      withinTolerance,
      tolerancePercent: options.massTolerancePercent,
    },
    bounds: { min: round(min), max: round(max), allowedMin: options.allowedMin, allowedMax: options.allowedMax },
    overshoot: round(overshoot),
    undershoot: round(undershoot),
    boundsViolated,
    phase,
    amplitude,
    frontWidth: front,
    findings,
  };
}

function parseRuns(raw: unknown, gridPoints: number): ScalarTransportRunInput[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error("runs needs at least one scheme run.");
  if (raw.length > 100) throw new Error("runs is limited to 100 entries.");
  const seen = new Set<string>();
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`runs[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    const id = nonEmpty(row.id, `runs[${index}].id`);
    if (seen.has(id)) throw new Error(`Duplicate run id "${id}".`);
    seen.add(id);
    const discretization = nonEmpty(row.discretization, `runs[${index}].discretization`);
    if (!finite(row.timeStep) || !(row.timeStep > 0)) throw new Error(`runs[${index}].timeStep must be a positive finite number.`);
    if (!Array.isArray(row.profiles) || row.profiles.length < 1) throw new Error(`runs[${index}].profiles needs at least one profile.`);
    if (row.profiles.length > 500) throw new Error(`runs[${index}].profiles is limited to 500 profiles.`);
    let previousTime = Number.NEGATIVE_INFINITY;
    const profiles = row.profiles.map((itemProfile: unknown, profileIndex: number) => {
      if (!itemProfile || typeof itemProfile !== "object" || Array.isArray(itemProfile)) throw new Error(`runs[${index}].profiles[${profileIndex}] must be an object.`);
      const p = itemProfile as Record<string, unknown>;
      if (!finite(p.time) || p.time < 0) throw new Error(`runs[${index}].profiles[${profileIndex}].time must be a non-negative finite number.`);
      if (!(p.time > previousTime)) throw new Error(`runs[${index}].profiles times must be strictly increasing.`);
      previousTime = p.time;
      const values = parseValues(p.values, gridPoints, `runs[${index}].profiles[${profileIndex}].values`);
      let injected: number | undefined;
      let discharged: number | undefined;
      if (p.injected !== undefined) {
        if (!finite(p.injected) || p.injected < 0) throw new Error(`runs[${index}].profiles[${profileIndex}].injected must be a non-negative finite number when given.`);
        injected = p.injected;
      }
      if (p.discharged !== undefined) {
        if (!finite(p.discharged) || p.discharged < 0) throw new Error(`runs[${index}].profiles[${profileIndex}].discharged must be a non-negative finite number when given.`);
        discharged = p.discharged;
      }
      return {
        time: p.time, values,
        ...(injected !== undefined ? { injected } : {}),
        ...(discharged !== undefined ? { discharged } : {}),
      };
    });
    return { id, discretization, timeStep: row.timeStep, profiles };
  });
}

function analyzeScalarTransportWith(
  options: ScalarTransportOptions,
  metricsFor: (values: readonly number[], dx: number, domainLength: number, lowFraction: number, highFraction: number) => ScalarProfileMetrics,
): ScalarTransportReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Scalar transport arguments must be an object.");
  if (!finite(options.domainLength) || !(options.domainLength > 0)) throw new Error("domainLength must be a positive finite number.");
  if (!finite(options.velocity)) throw new Error("velocity must be a finite number.");
  if (!Array.isArray(options.initialProfile) || options.initialProfile.length < 8) throw new Error("initialProfile needs at least 8 values on the periodic grid.");
  if (options.initialProfile.length > 100000) throw new Error("initialProfile is limited to 100000 grid points.");
  const points = options.initialProfile.length;
  const dx = options.domainLength / points;
  const initialProfile = parseValues(options.initialProfile, points, "initialProfile");

  const timeTolerance = options.timeTolerance === undefined ? 1e-9 : options.timeTolerance;
  const courantTolerance = options.courantTolerance === undefined ? 1e-6 : options.courantTolerance;
  const massTolerancePercent = options.massTolerancePercent === undefined ? 1 : options.massTolerancePercent;
  if (!finite(timeTolerance) || timeTolerance < 0) throw new Error("timeTolerance must be a non-negative finite number.");
  if (!finite(courantTolerance) || courantTolerance < 0) throw new Error("courantTolerance must be a non-negative finite number.");
  if (!finite(massTolerancePercent) || massTolerancePercent < 0) throw new Error("massTolerancePercent must be a non-negative finite number.");

  let allowedMin = initialProfile[0], allowedMax = initialProfile[0];
  for (const value of initialProfile) { if (value < allowedMin) allowedMin = value; if (value > allowedMax) allowedMax = value; }
  if (options.bounds !== undefined) {
    if (!options.bounds || typeof options.bounds !== "object" || Array.isArray(options.bounds)) throw new Error("bounds must be an object when given.");
    if (options.bounds.min !== undefined) {
      if (!finite(options.bounds.min)) throw new Error("bounds.min must be a finite number when given.");
      allowedMin = options.bounds.min;
    }
    if (options.bounds.max !== undefined) {
      if (!finite(options.bounds.max)) throw new Error("bounds.max must be a finite number when given.");
      allowedMax = options.bounds.max;
    }
    if (allowedMin > allowedMax) throw new Error("bounds.min must not exceed bounds.max.");
  }

  const lowFraction = options.thresholds?.lowFraction ?? 0.1;
  const highFraction = options.thresholds?.highFraction ?? 0.9;
  if (!finite(lowFraction) || !(lowFraction > 0 && lowFraction < 1)) throw new Error("thresholds.lowFraction must be between 0 and 1.");
  if (!finite(highFraction) || !(highFraction > lowFraction && highFraction < 1)) throw new Error("thresholds.highFraction must be between lowFraction and 1.");

  const runsInput = parseRuns(options.runs, points);
  const initialMetrics = metricsFor(initialProfile, dx, options.domainLength, lowFraction, highFraction);
  const initialMass = dx * initialMetrics.sum;
  if (!Number.isFinite(initialMass)) throw new Error("initialProfile mass is not finite.");
  const initialPeak = initialMetrics.max;
  const initialCentroid = circularCentroidFromMetrics(initialMetrics, options.domainLength);
  const initialInfo = {
    profile: initialProfile, mass: initialMass, peak: initialPeak,
    centroid: initialCentroid.value, ...(initialCentroid.reason ? { centroidReason: initialCentroid.reason } : {}),
  };

  const findings: string[] = [];
  const runAnalyses: ScalarRunAnalysis[] = runsInput.map(run => {
    const courant = (Math.abs(options.velocity) * run.timeStep) / dx;
    const runFindings: string[] = [];
    const profiles = run.profiles.map(profile => {
      const metrics = metricsFor(profile.values, dx, options.domainLength, lowFraction, highFraction);
      const analysis = evaluateProfile(metrics, profile.time, courant, dx, initialInfo, {
        domainLength: options.domainLength,
        velocity: options.velocity,
        allowedMin, allowedMax,
        injected: profile.injected ?? 0,
        discharged: profile.discharged ?? 0,
        massTolerancePercent,
        lowFraction, highFraction,
      });
      runFindings.push(...analysis.findings);
      return analysis;
    });
    return {
      id: run.id, discretization: run.discretization, timeStep: run.timeStep,
      courant: round(courant), dx: round(dx), profiles, findings: [...new Set(runFindings)],
    };
  });
  for (const run of runAnalyses) findings.push(...run.findings);

  interface Entry { runIndex: number; runId: string; discretization: string; analysis: ProfileAnalysis }
  const entries: Entry[] = runAnalyses.flatMap((run, runIndex) =>
    run.profiles.map(analysis => ({ runIndex, runId: run.id, discretization: run.discretization, analysis }))
  ).sort((a, b) => a.analysis.time - b.analysis.time || a.analysis.courant - b.analysis.courant || a.runIndex - b.runIndex);

  const groups: Array<{ time: number; courant: number; entries: Entry[] }> = [];
  for (const entry of entries) {
    const existing = groups.find(group =>
      close(group.time, entry.analysis.time, timeTolerance)
      && close(group.courant, entry.analysis.courant, courantTolerance)
    );
    if (existing) existing.entries.push(entry);
    else groups.push({ time: entry.analysis.time, courant: entry.analysis.courant, entries: [entry] });
  }

  const comparisons: ComparisonGroup[] = [];
  const unmatchedProfiles: UnmatchedProfile[] = [];
  let matchedProfileCount = 0;
  for (const group of groups) {
    const distinctRuns = new Set(group.entries.map(entry => entry.runIndex));
    if (distinctRuns.size < 2) {
      if (runsInput.length > 1) {
        for (const entry of group.entries) {
          unmatchedProfiles.push({
            runId: entry.runId, time: entry.analysis.time, courant: entry.analysis.courant,
            reason: "No other run has a profile at this physical time and Courant number within tolerance.",
          });
        }
      }
      continue;
    }
    matchedProfileCount += group.entries.length;
    const rows: ComparisonRow[] = group.entries.map(entry => ({
      runId: entry.runId,
      discretization: entry.discretization,
      phaseError: entry.analysis.phase.phaseError,
      amplitudeRetention: entry.analysis.amplitude.retention,
      amplitudeLoss: entry.analysis.amplitude.loss,
      massDriftPercent: entry.analysis.massBudget.relativeDriftPercent,
      overshoot: entry.analysis.overshoot,
      undershoot: entry.analysis.undershoot,
      peak: entry.analysis.amplitude.peak,
      leftFrontWidth: entry.analysis.frontWidth.leftWidth,
      rightFrontWidth: entry.analysis.frontWidth.rightWidth,
    }));
    const spreadOf = (values: Array<number | null>): number | null => {
      const numbers = values.filter((value): value is number => value !== null);
      return numbers.length === values.length && numbers.length > 1 ? round(Math.max(...numbers) - Math.min(...numbers)) : null;
    };
    comparisons.push({
      time: round(group.time),
      courant: round(group.courant),
      rows,
      spreads: {
        phaseError: spreadOf(rows.map(row => row.phaseError)),
        amplitudeRetention: spreadOf(rows.map(row => row.amplitudeRetention)),
        massDriftPercent: spreadOf(rows.map(row => row.massDriftPercent)),
      },
    });
  }
  if (unmatchedProfiles.length) {
    findings.push(`${unmatchedProfiles.length} profile(s) had no matching physical time and Courant number in another run; they were not compared.`);
  }

  return {
    version: 1,
    grid: { points, domainLength: options.domainLength, dx: round(dx) },
    velocity: options.velocity,
    initial: {
      mass: round(initialMass),
      min: round(initialMetrics.min),
      max: round(initialPeak),
      peak: round(initialPeak),
      centroid: initialCentroid.value === null ? null : round(initialCentroid.value),
      ...(initialCentroid.reason ? { centroidReason: initialCentroid.reason } : {}),
      allowedBounds: { min: round(allowedMin), max: round(allowedMax) },
    },
    thresholds: { lowFraction, highFraction },
    tolerances: { timeTolerance, courantTolerance, massTolerancePercent },
    runs: runAnalyses,
    comparisons,
    matchedProfileCount,
    unmatchedProfiles,
    findings: [...new Set(findings)],
    formula: "mass = dx × Σ values (periodic trapezoidal rule on a uniform grid); massError = retainedMass - (initialMass + injected - discharged); relativeDriftPercent = 100 × massError / |expectedMass| (undefined near zero); overshoot = max(0, max(values) - allowedMax), undershoot = max(0, allowedMin - min(values)); circular centroid from the first angular moment gives actualShift = wrapSigned(centroid - initialCentroid, L), expectedShift = wrapSigned(velocity × time, L), phaseError = wrapSigned(actualShift - expectedShift, L); amplitudeRetention = peak / initialPeak, amplitudeLoss = 1 - retention; Courant number = |velocity| × timeStep / dx; front widths interpolate linearly between grid points at highFraction and lowFraction of the peak on each side. Runs are compared only inside groups with matching physical time and Courant number.",
    assumptions: [
      "The profile is a scalar concentration sampled on one uniform periodic grid x_j = j × domainLength / points, j = 0..N-1; periodic trapezoidal integration reduces to dx × Σ values.",
      "Initial mass, initial peak and initial circular centroid come from initialProfile at a declared initial time of zero; profiles supplied at other times carry injected and discharged as cumulative scalar mass since that initial time (both default 0).",
      "Velocity is the constant advection speed used only for the expected phase shift velocity × time; no advection-diffusion equation is solved or fitted here. Phase error is compared modulo the domain length and becomes ambiguous when |velocity × time| exceeds half the domain.",
      "Physical bounds default to the initial profile's minimum and maximum, or the explicit bounds.min/bounds.max; overshoot and undershoot are measured against those bounds and never clipped.",
      "Front widths use the peak value of each supplied profile and linear interpolation between grid samples at highFraction (default 0.9) and lowFraction (default 0.1) of that peak on both sides of the highest sample; a peak that is not positive or an edge that never drops below a threshold withholds widths with a reason.",
      "Two profiles are compared only when their physical times and Courant numbers match within the declared tolerances; Courant number is derived from |velocity| × timeStep / (domainLength / points), so differing time steps on this grid never share a Courant group.",
    ],
    exclusions: [
      "No solver, time integrator or mesh is run, and no profile is interpolated, shifted, resampled, smoothed or wrapped to align runs; only supplied samples are analysed.",
      "No injected or discharged mass is inferred from boundary fluxes or a time history; both are caller-supplied cumulative values (default zero) and missing budgets are not invented.",
      "Front width assumes one dominant positive pulse per profile; multi-lobe profiles, plateaus at the peak, or values that never cross the low/high thresholds return unavailable widths with a reason instead of guessing.",
      "Diffusion coefficients, discretization order, truncation error bounds and dispersion relations are not estimated; phase error and amplitude retention are measured comparisons, not proof of a scheme's order or stability.",
      "A single run can still report mass drift, bounds violations, phase and front widths, but no discretization comparison is produced without another run at the same physical time and Courant number.",
    ],
  };
}


export function analyzeScalarTransport(options: ScalarTransportOptions): ScalarTransportReport {
  return analyzeScalarTransportWith(options, (values, dx, domainLength, lowFraction, highFraction) =>
    scalarProfileMetricsWasm(values, dx, domainLength, lowFraction, highFraction)
    ?? scalarProfileMetricsTs(values, dx, domainLength, lowFraction, highFraction));
}

/** Oracle/fallback path using only the TypeScript numeric kernel. */
export function analyzeScalarTransportTs(options: ScalarTransportOptions): ScalarTransportReport {
  return analyzeScalarTransportWith(options, scalarProfileMetricsTs);
}

export function scalarTransportTool(): AppTool {
  return {
    name: "app__run_scalar_transport",
    description:
      "Read-only scalar transport and numerical-diffusion diagnostics on explicit periodic-grid profiles: tracks injected/retained/discharged scalar mass with absolute/relative drift (near-zero expected mass never divides by zero), bounds overshoot/undershoot, front widths between low/high peak fractions via linear crossings, circular-centroid phase error against velocity × time (wrapped modulo domainLength), and amplitude retention/loss separate from phase error. Compares discretizations only at matching physical times and Courant numbers |velocity| × timeStep / dx; unpaired profiles are listed as unmatched. Returns findings, formula, assumptions and exclusions; never solves, resamples or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["domainLength", "velocity", "initialProfile", "runs"],
      properties: {
        domainLength: { type: "number", exclusiveMinimum: 0 },
        velocity: { type: "number", description: "Constant advection velocity used only for expected phase shift velocity × time." },
        initialProfile: { type: "array", minItems: 8, maxItems: 100000, items: { type: "number" }, description: "Uniform periodic grid values at time zero; length is the grid point count." },
        bounds: {
          type: "object", additionalProperties: false,
          properties: { min: { type: "number" }, max: { type: "number" } },
        },
        timeTolerance: { type: "number", minimum: 0 },
        courantTolerance: { type: "number", minimum: 0 },
        massTolerancePercent: { type: "number", minimum: 0 },
        thresholds: {
          type: "object", additionalProperties: false,
          properties: {
            lowFraction: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 1 },
            highFraction: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 1 },
          },
        },
        runs: {
          type: "array", minItems: 1, maxItems: 100,
          items: {
            type: "object", additionalProperties: false, required: ["id", "discretization", "timeStep", "profiles"],
            properties: {
              id: { type: "string", minLength: 1 },
              discretization: { type: "string", minLength: 1 },
              timeStep: { type: "number", exclusiveMinimum: 0 },
              profiles: {
                type: "array", minItems: 1, maxItems: 500,
                items: {
                  type: "object", additionalProperties: false, required: ["time", "values"],
                  properties: {
                    time: { type: "number", minimum: 0 },
                    values: { type: "array", minItems: 8, maxItems: 100000, items: { type: "number" } },
                    injected: { type: "number", minimum: 0, description: "Cumulative scalar mass injected since t = 0 (default 0)." },
                    discharged: { type: "number", minimum: 0, description: "Cumulative scalar mass discharged since t = 0 (default 0)." },
                  },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => analyzeScalarTransport(args as unknown as ScalarTransportOptions),
  };
}
