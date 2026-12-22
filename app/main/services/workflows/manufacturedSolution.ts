/**
 * Manufactured-solution verification suite for 1D diffusion and axial
 * elasticity (pure, Electron-free).
 *
 * Generates the exact source term and Dirichlet boundary values from a
 * declared analytic field, solves the manufactured problem with uniform P1
 * finite elements using Gauss-Legendre source quadrature (order 1–3), and
 * reports integrated L2 and energy errors plus observed convergence rates
 * across mesh sizes. Smooth problems recover the expected P1 rates (L2 order 2,
 * energy/H1 order 1); an optional forcing sign flip exposes the resulting
 * opposite-sign solution with an explicit sign-error finding. Nothing is
 * written or solved by Kratos.
 */
import { manufacturedLevelKernel } from "./kkssCore";
import type { AppTool } from "../chat/appTools";

export type ManufacturedCaseKind = "diffusion" | "elasticity";
export type ManufacturedQuadratureOrder = 1 | 2 | 3;
export type ExactTermInput =
  | { kind: "poly"; coefficient: number; power: number }
  | { kind: "sin" | "cos"; coefficient: number; waveNumber: number };
export interface ManufacturedLevelInput {
  elements: number;
  quadratureOrder?: ManufacturedQuadratureOrder;
  forcingSign?: 1 | -1;
}
export interface ManufacturedSolutionOptions {
  caseKind: ManufacturedCaseKind;
  length: number;
  diffusivity?: number;
  elasticModulus?: number;
  area?: number;
  exactField: { terms: ExactTermInput[] };
  levels: ManufacturedLevelInput[];
  samplePoints?: number[];
  orderTolerance?: number;
}
interface ParsedTerm {
  kind: "poly" | "sin" | "cos";
  coefficient: number;
  power?: number;
  waveNumber?: number;
}
export interface ManufacturedSourceSample {
  x: number;
  u: number;
  uPrime: number;
  uDoublePrime: number;
  source: number;
}
export interface ManufacturedLevelResult {
  levelIndex: number;
  elements: number;
  meshSize: number;
  nodeCount: number;
  quadratureOrder: number;
  quadraturePointsPerElement: number;
  forcingSign: number;
  l2ErrorSquared: number;
  l2Error: number;
  energyErrorSquared: number;
  energyError: number;
  relativeL2Error: number | null;
  relativeL2ErrorReason?: string;
  relativeEnergyError: number | null;
  relativeEnergyErrorReason?: string;
  exactL2Norm: number;
  exactEnergyNorm: number;
  solutionSignCorrelation: number | null;
  signErrorDetected: boolean;
  observedL2Rate: number | null;
  observedL2RateReason?: string;
  observedEnergyRate: number | null;
  observedEnergyRateReason?: string;
}
export interface ManufacturedSolutionReport {
  version: 1;
  caseKind: ManufacturedCaseKind;
  coefficient: number;
  length: number;
  governingEquation: string;
  substitution: string;
  sourceExpression: string;
  exactExpression: string;
  fluxDefinition: string;
  boundaryData: {
    atStart: ManufacturedSourceSample & { flux: number };
    atEnd: ManufacturedSourceSample & { flux: number };
  };
  sourceSamples: ManufacturedSourceSample[];
  levels: ManufacturedLevelResult[];
  expectedRates: { l2: number; energy: number; orderTolerance: number };
  observedRates: {
    l2: Array<number | null>;
    energy: Array<number | null>;
  };
  ratesConsistent: boolean | null;
  ratesConsistentReason?: string;
  signErrorDetected: boolean;
  verificationPassed: boolean;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;

const QUADRATURE: Record<ManufacturedQuadratureOrder, { nodes: number[]; weights: number[] }> = {
  1: { nodes: [0.5], weights: [1] },
  2: {
    nodes: [0.5 - 1 / (2 * Math.sqrt(3)), 0.5 + 1 / (2 * Math.sqrt(3))],
    weights: [0.5, 0.5],
  },
  3: {
    nodes: [0.5 - 0.5 * Math.sqrt(3 / 5), 0.5, 0.5 + 0.5 * Math.sqrt(3 / 5)],
    weights: [5 / 18, 4 / 9, 5 / 18],
  },
};
// Sixth-order Gauss-Legendre on [0, 1] for independent error integration.
const ERROR_QUADRATURE = {
  nodes: [
    0.03376524289842399, 0.16939530676686774, 0.38069040695840155,
    0.6193095930415985, 0.8306046932331322, 0.966234757101576,
  ],
  weights: [
    0.08566224618958517, 0.1803807865240693, 0.23395696728634552,
    0.23395696728634552, 0.1803807865240693, 0.08566224618958517,
  ],
};

function parseTerms(raw: unknown): ParsedTerm[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("exactField must be an object {terms: [...]}.");
  const record = raw as unknown as Record<string, unknown>;
  if (!Array.isArray(record.terms) || record.terms.length < 1) throw new Error("exactField.terms needs at least one term.");
  if (record.terms.length > 20) throw new Error("exactField.terms is limited to 20 entries.");
  let anyNonZero = false;
  const terms = record.terms.map((item, index): ParsedTerm => {
    const path = `exactField.terms[${index}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${path} must be an object.`);
    const row = item as unknown as Record<string, unknown>;
    if (!finite(row.coefficient)) throw new Error(`${path}.coefficient must be a finite number.`);
    if (row.coefficient !== 0) anyNonZero = true;
    if (row.kind === "poly") {
      if (!finite(row.power) || !Number.isInteger(row.power) || row.power < 0 || row.power > 6) throw new Error(`${path}.power must be an integer between 0 and 6.`);
      return { kind: "poly", coefficient: row.coefficient, power: row.power };
    }
    if (row.kind === "sin" || row.kind === "cos") {
      if (!finite(row.waveNumber)) throw new Error(`${path}.waveNumber must be a finite number.`);
      return { kind: row.kind, coefficient: row.coefficient, waveNumber: row.waveNumber };
    }
    throw new Error(`${path}.kind must be poly, sin or cos.`);
  });
  if (!anyNonZero) throw new Error("exactField has no non-zero coefficient.");
  return terms;
}

function evaluateExact(terms: ParsedTerm[], x: number): { u: number; uPrime: number; uDoublePrime: number } {
  let u = 0, uPrime = 0, uDoublePrime = 0;
  for (const term of terms) {
    if (term.kind === "poly") {
      const p = term.power!;
      const c = term.coefficient;
      u += c * Math.pow(x, p);
      if (p >= 1) uPrime += c * p * Math.pow(x, p - 1);
      if (p >= 2) uDoublePrime += c * p * (p - 1) * Math.pow(x, p - 2);
    } else {
      const k = term.waveNumber!;
      const arg = k * x;
      const sin = Math.sin(arg), cos = Math.cos(arg);
      const value = term.kind === "sin" ? sin : cos;
      u += term.coefficient * value;
      uPrime += term.coefficient * k * (term.kind === "sin" ? cos : -sin);
      uDoublePrime += -term.coefficient * k * k * value;
    }
  }
  return { u, uPrime, uDoublePrime };
}

function termToString(term: ParsedTerm, derivativeOrder: 0 | 1 | 2, coefficient?: number): { coeff: number; text: string } {
  const c = coefficient === undefined ? term.coefficient : coefficient * term.coefficient;
  if (term.kind === "poly") {
    const p = term.power!;
    if (p < derivativeOrder) return { coeff: 0, text: "" };
    const factor = derivativeOrder === 0 ? 1 : derivativeOrder === 1 ? p : p * (p - 1);
    const power = p - derivativeOrder;
    return { coeff: c * factor, text: power === 0 ? "1" : power === 1 ? "x" : `x^${power}` };
  }
  const k = term.waveNumber!;
  const kFactor = Math.pow(k, derivativeOrder);
  if (term.kind === "sin") {
    if (derivativeOrder === 0) return { coeff: c, text: `sin(${round(k)}*x)` };
    if (derivativeOrder === 1) return { coeff: c * k, text: `cos(${round(k)}*x)` };
    return { coeff: -c * k * k, text: `sin(${round(k)}*x)` };
  }
  // cos
  if (derivativeOrder === 0) return { coeff: c, text: `cos(${round(k)}*x)` };
  if (derivativeOrder === 1) return { coeff: -c * k, text: `sin(${round(k)}*x)` };
  return { coeff: -c * k * k, text: `cos(${round(k)}*x)` };
}

function expressionString(terms: ParsedTerm[], derivativeOrder: 0 | 1 | 2, multiplier = 1): string {
  const parts: string[] = [];
  for (const term of terms) {
    const { coeff, text } = termToString(term, derivativeOrder, multiplier);
    if (coeff === 0) continue;
    const magnitude = Math.abs(coeff);
    const sign = coeff < 0 ? "-" : parts.length > 0 ? "+" : "";
    const number = derivativeOrder === 1 && term.kind === "poly" ? magnitude : magnitude;
    const body = text === "1" ? `${round(number)}` : `${round(number)}*${text}`;
    parts.push(`${sign}${parts.length === 0 && coeff < 0 ? "-" : ""}${body}`.replace("--", "-"));
  }
  return parts.length > 0 ? parts.join(" ") : "0";
}

function solveTridiagonal(lower: number[], diagonal: number[], upper: number[], rhs: number[]): number[] {
  const n = diagonal.length;
  if (n === 0) return [];
  if (n === 1) return [rhs[0] / diagonal[0]];
  const cPrime = new Array<number>(n).fill(0);
  const dPrime = new Array<number>(n).fill(0);
  cPrime[0] = upper[0] / diagonal[0];
  dPrime[0] = rhs[0] / diagonal[0];
  for (let i = 1; i < n; i++) {
    const denominator = diagonal[i] - lower[i - 1] * cPrime[i - 1];
    cPrime[i] = i < n - 1 ? upper[i] / denominator : 0;
    dPrime[i] = (rhs[i] - lower[i - 1] * dPrime[i - 1]) / denominator;
  }
  const solution = new Array<number>(n).fill(0);
  solution[n - 1] = dPrime[n - 1];
  for (let i = n - 2; i >= 0; i--) solution[i] = dPrime[i] - cPrime[i] * solution[i + 1];
  return solution;
}

function formatNumber(value: number): string {
  return Number(value.toPrecision(10)).toString();
}

type LevelIntegrals = [l2Sq: number, energySq: number, exactL2Sq: number, exactEnergySq: number, cross: number, solutionL2Sq: number];
type LevelSpec = { elements: number; quadratureOrder: ManufacturedQuadratureOrder; forcingSign: 1 | -1 };

/** TypeScript oracle/fallback: assemble, solve and integrate one mesh level. */
function integrateLevelTs(terms: ParsedTerm[], level: LevelSpec, length: number, coefficient: number): LevelIntegrals {
  const N = level.elements;
  const h = length / N;
  const nodeCount = N + 1;
  const quadrature = QUADRATURE[level.quadratureOrder];
  const load = new Array<number>(nodeCount).fill(0);
  for (let element = 0; element < N; element++) {
    const x0 = element * h;
    for (let q = 0; q < quadrature.nodes.length; q++) {
      const xi = quadrature.nodes[q];
      const x = x0 + xi * h;
      const source = level.forcingSign * (-coefficient * evaluateExact(terms, x).uDoublePrime);
      load[element] += source * (1 - xi) * h * quadrature.weights[q];
      load[element + 1] += source * xi * h * quadrature.weights[q];
    }
  }
  const nodes = new Array<number>(nodeCount).fill(0);
  nodes[0] = evaluateExact(terms, 0).u;
  nodes[N] = evaluateExact(terms, length).u;
  if (N >= 2) {
    const m = N - 1;
    const lower = new Array<number>(Math.max(0, m - 1)).fill(-coefficient / h);
    const upper = new Array<number>(Math.max(0, m - 1)).fill(-coefficient / h);
    const diagonal = new Array<number>(m).fill((2 * coefficient) / h);
    const rhs = new Array<number>(m).fill(0);
    for (let i = 1; i <= N - 1; i++) rhs[i - 1] = load[i];
    rhs[0] += (coefficient / h) * nodes[0];
    rhs[m - 1] += (coefficient / h) * nodes[N];
    const interior = solveTridiagonal(lower, diagonal, upper, rhs);
    for (let i = 1; i <= N - 1; i++) nodes[i] = interior[i - 1];
  }
  let l2Sq = 0, energySq = 0, exactL2Sq = 0, exactEnergySq = 0, cross = 0, solutionL2Sq = 0;
  for (let element = 0; element < N; element++) {
    const x0 = element * h;
    for (let q = 0; q < ERROR_QUADRATURE.nodes.length; q++) {
      const xi = ERROR_QUADRATURE.nodes[q];
      const w = ERROR_QUADRATURE.weights[q] * h;
      const x = x0 + xi * h;
      const exact = evaluateExact(terms, x);
      const uH = nodes[element] * (1 - xi) + nodes[element + 1] * xi;
      const uPrimeH = (nodes[element + 1] - nodes[element]) / h;
      const error = uH - exact.u;
      const gradientError = uPrimeH - exact.uPrime;
      l2Sq += w * error * error;
      energySq += w * coefficient * gradientError * gradientError;
      exactL2Sq += w * exact.u * exact.u;
      exactEnergySq += w * coefficient * exact.uPrime * exact.uPrime;
      cross += w * uH * exact.u;
      solutionL2Sq += w * uH * uH;
    }
  }
  return [l2Sq, energySq, exactL2Sq, exactEnergySq, cross, solutionL2Sq];
}

function integrateLevel(terms: ParsedTerm[], level: LevelSpec, length: number, coefficient: number): LevelIntegrals {
  const { nodes, weights } = QUADRATURE[level.quadratureOrder];
  // Coarse levels are cheaper than a cold Wasm start.
  const out = level.elements < 500 ? undefined : manufacturedLevelKernel(
    terms.map(term => [term.kind === "poly" ? 0 : term.kind === "sin" ? 1 : 2, term.coefficient, term.kind === "poly" ? term.power! : term.waveNumber!] as const),
    nodes.map((node, index) => [node, weights[index]] as const),
    level.elements, length, coefficient, level.forcingSign,
  );
  return out ? Array.from(out) as LevelIntegrals : integrateLevelTs(terms, level, length, coefficient);
}

export function runManufacturedSolution(options: ManufacturedSolutionOptions): ManufacturedSolutionReport {
  return runManufacturedSolutionWith(options, integrateLevel);
}

export function runManufacturedSolutionTs(options: ManufacturedSolutionOptions): ManufacturedSolutionReport {
  return runManufacturedSolutionWith(options, integrateLevelTs);
}

function runManufacturedSolutionWith(options: ManufacturedSolutionOptions, integrate: typeof integrateLevel): ManufacturedSolutionReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Manufactured-solution arguments must be an object.");
  const caseKind = options.caseKind;
  if (caseKind !== "diffusion" && caseKind !== "elasticity") throw new Error("caseKind must be diffusion or elasticity.");
  if (!positive(options.length)) throw new Error("length must be a positive finite number.");
  const length = options.length;
  let coefficient: number;
  let governingEquation: string;
  let coefficientLabel: string;
  let fluxDefinition: string;
  if (caseKind === "diffusion") {
    if (!positive(options.diffusivity)) throw new Error("diffusion requires a positive diffusivity.");
    if (options.elasticModulus !== undefined || options.area !== undefined) throw new Error("diffusion does not take elasticModulus or area; supply diffusivity only.");
    coefficient = options.diffusivity!;
    coefficientLabel = `κ=${formatNumber(coefficient)}`;
    governingEquation = "-κ u''(x) = f(x), 0 <= x <= L (1D diffusion)";
    fluxDefinition = "diffusive flux q = -κ u'(x) (negative gradient sign convention)";
  } else {
    if (!positive(options.elasticModulus)) throw new Error("elasticity requires a positive elasticModulus.");
    if (!positive(options.area)) throw new Error("elasticity requires a positive area.");
    if (options.diffusivity !== undefined) throw new Error("elasticity does not take diffusivity; supply elasticModulus and area.");
    coefficient = options.elasticModulus! * options.area!;
    coefficientLabel = `EA=${formatNumber(coefficient)}`;
    governingEquation = "-(EA u'(x))' = -(EA) u''(x) = f(x), 0 <= x <= L (1D axial elasticity)";
    fluxDefinition = "internal axial force N = EA u'(x) (tension positive)";
  }
  const terms = parseTerms(options.exactField);
  if (!Array.isArray(options.levels) || options.levels.length < 1) throw new Error("levels needs at least one mesh level.");
  if (options.levels.length > 50) throw new Error("levels is limited to 50 entries.");
  const orderTolerance = options.orderTolerance === undefined ? 0.35 : options.orderTolerance;
  if (!finite(orderTolerance) || orderTolerance < 0) throw new Error("orderTolerance must be a non-negative finite number.");
  let samplePoints: number[];
  if (options.samplePoints === undefined) samplePoints = [0, length / 2, length];
  else {
    if (!Array.isArray(options.samplePoints) || options.samplePoints.length < 1 || options.samplePoints.length > 100) throw new Error("samplePoints must contain 1 to 100 points in [0, length].");
    samplePoints = options.samplePoints.map((value, index) => {
      if (!finite(value)) throw new Error(`samplePoints[${index}] must be a finite number.`);
      if (value < -1e-12 * length || value > length + 1e-12 * length) throw new Error(`samplePoints[${index}] must lie inside [0, length].`);
      return Math.min(length, Math.max(0, value));
    });
  }
  const parsedLevels = options.levels.map((raw, index) => {
    const path = `levels[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    if (!finite(record.elements) || !Number.isInteger(record.elements) || record.elements < 1 || record.elements > 20000) throw new Error(`${path}.elements must be an integer between 1 and 20000.`);
    const quadratureOrder = record.quadratureOrder === undefined ? 2 : record.quadratureOrder;
    if (quadratureOrder !== 1 && quadratureOrder !== 2 && quadratureOrder !== 3) throw new Error(`${path}.quadratureOrder must be 1, 2 or 3.`);
    const forcingSign = record.forcingSign === undefined ? 1 : record.forcingSign;
    if (forcingSign !== 1 && forcingSign !== -1) throw new Error(`${path}.forcingSign must be 1 or -1.`);
    return { levelIndex: index, elements: record.elements as number, quadratureOrder: quadratureOrder as ManufacturedQuadratureOrder, forcingSign: forcingSign as 1 | -1 };
  });
  parsedLevels.sort((a, b) => a.elements - b.elements || a.levelIndex - b.levelIndex);
  if (new Set(parsedLevels.map(level => level.elements)).size !== parsedLevels.length) {
    throw new Error("levels must use distinct element counts (mesh sizes).");
  }
  const exactAt = (x: number): { u: number; uPrime: number; uDoublePrime: number; source: number } => {
    const value = evaluateExact(terms, x);
    return { ...value, source: -coefficient * value.uDoublePrime };
  };
  const exactExpression = expressionString(terms, 0) || "0";
  const derivativeExpression = expressionString(terms, 2) || "0";
  const sourceExpression = `-(${coefficientLabel}) * (${derivativeExpression}) = ${expressionString(terms, 2, -coefficient)}`;
  const substitution = `u(x) = ${exactExpression}; u''(x) = ${derivativeExpression}; f(x) = -(${coefficientLabel}) u''(x) = ${expressionString(terms, 2, -coefficient)}; boundary Dirichlet values u(0) and u(L) are exact.`;
  const boundaryFlux = (x: number, uPrime: number): number => caseKind === "diffusion" ? -coefficient * uPrime : coefficient * uPrime;
  const startValue = exactAt(0), endValue = exactAt(length);
  const boundaryData = {
    atStart: { x: 0, ...startValue, flux: round(boundaryFlux(0, startValue.uPrime)) },
    atEnd: { x: length, ...endValue, flux: round(boundaryFlux(length, endValue.uPrime)) },
  };
  const sourceSamples: ManufacturedSourceSample[] = samplePoints.map(x => {
    const value = exactAt(x);
    return { x: round(x), u: round(value.u), uPrime: round(value.uPrime), uDoublePrime: round(value.uDoublePrime), source: round(value.source) };
  });

  const levelResults: ManufacturedLevelResult[] = [];
  for (const level of parsedLevels) {
    const N = level.elements;
    const h = length / N;
    const nodeCount = N + 1;
    const quadrature = QUADRATURE[level.quadratureOrder];
    const [l2Sq, energySq, exactL2Sq, exactEnergySq, cross, solutionL2Sq] = integrate(terms, level, length, coefficient);
    const l2ErrorSquared = Math.max(0, l2Sq);
    const energyErrorSquared = Math.max(0, energySq);
    const l2Error = Math.sqrt(l2ErrorSquared);
    const energyError = Math.sqrt(energyErrorSquared);
    const exactL2Norm = Math.sqrt(Math.max(0, exactL2Sq));
    const exactEnergyNorm = Math.sqrt(Math.max(0, exactEnergySq));
    const relativeL2Error = exactL2Norm > 1e-14 ? l2Error / exactL2Norm : null;
    const relativeEnergyError = exactEnergyNorm > 1e-14 ? energyError / exactEnergyNorm : null;
    const denominator = Math.sqrt(Math.max(0, solutionL2Sq * exactL2Sq));
    const correlation = denominator > 1e-30 ? cross / denominator : null;
    const signErrorDetected = correlation !== null && correlation < -0.5;
    levelResults.push({
      levelIndex: level.levelIndex, elements: N, meshSize: round(h), nodeCount,
      quadratureOrder: level.quadratureOrder, quadraturePointsPerElement: quadrature.nodes.length,
      forcingSign: level.forcingSign,
      l2ErrorSquared: round(l2ErrorSquared), l2Error: round(l2Error),
      energyErrorSquared: round(energyErrorSquared), energyError: round(energyError),
      relativeL2Error: relativeL2Error === null ? null : round(relativeL2Error),
      ...(relativeL2Error === null ? { relativeL2ErrorReason: "Exact L2 norm is near zero; relative L2 error is unavailable." } : {}),
      relativeEnergyError: relativeEnergyError === null ? null : round(relativeEnergyError),
      ...(relativeEnergyError === null ? { relativeEnergyErrorReason: "Exact energy norm is near zero; relative energy error is unavailable." } : {}),
      exactL2Norm: round(exactL2Norm), exactEnergyNorm: round(exactEnergyNorm),
      solutionSignCorrelation: correlation === null ? null : round(correlation),
      signErrorDetected, observedL2Rate: null, observedEnergyRate: null,
    });
  }
  for (let i = 1; i < levelResults.length; i++) {
    const previous = levelResults[i - 1], current = levelResults[i];
    const ratio = Math.log(previous.meshSize / current.meshSize);
    const rate = (coarse: number, fine: number): { value: number | null; reason?: string } => {
      if (!(coarse > 0) || !(fine > 0)) return { value: null, reason: "Error is zero or unavailable; convergence rate cannot be computed." };
      if (!(ratio > 0)) return { value: null, reason: "Mesh sizes are not distinct." };
      return { value: round(Math.log(coarse / fine) / ratio) };
    };
    const l2Rate = rate(previous.l2Error, current.l2Error);
    const energyRate = rate(previous.energyError, current.energyError);
    current.observedL2Rate = l2Rate.value;
    if (l2Rate.reason) current.observedL2RateReason = l2Rate.reason;
    current.observedEnergyRate = energyRate.value;
    if (energyRate.reason) current.observedEnergyRateReason = energyRate.reason;
  }
  const observedL2 = levelResults.map(level => level.observedL2Rate);
  const observedEnergy = levelResults.map(level => level.observedEnergyRate);
  const finiteL2Rates = observedL2.filter((value): value is number => value !== null);
  const finiteEnergyRates = observedEnergy.filter((value): value is number => value !== null);
  const ratesConsistent = finiteL2Rates.length > 0 && finiteEnergyRates.length > 0
    ? finiteL2Rates.every(value => Math.abs(value - 2) <= orderTolerance)
      && finiteEnergyRates.every(value => Math.abs(value - 1) <= orderTolerance)
    : null;
  const ratesConsistentReason = ratesConsistent === null
    ? "At least two levels with positive L2 and energy errors are required to assess convergence rates."
    : undefined;
  const signErrorDetected = levelResults.some(level => level.signErrorDetected);
  const verificationPassed = !signErrorDetected && ratesConsistent === true;

  const findings: string[] = [];
  findings.push(`Manufactured ${caseKind} problem: ${governingEquation}; coefficient ${coefficientLabel}, length ${round(length)}.`);
  findings.push(`Exact field u(x) = ${exactExpression}; source f(x) = ${sourceExpression}; Dirichlet boundary values u(0) = ${round(startValue.u)}, u(L) = ${round(endValue.u)}.`);
  for (const level of levelResults) {
    const rateText = level.observedL2Rate === null || level.observedEnergyRate === null
      ? "observed rates unavailable"
      : `observed L2 rate ${level.observedL2Rate}, energy rate ${level.observedEnergyRate}`;
    findings.push(`Level ${level.elements} elements (h = ${level.meshSize}, quadrature order ${level.quadratureOrder}, forcing sign ${level.forcingSign}): L2 error ${level.l2Error}, energy error ${level.energyError}, ${rateText}.`);
    if (level.signErrorDetected) {
      findings.push(`Sign error detected at ${level.elements} elements: the numerical solution is opposite in sign to the declared exact field (correlation ${level.solutionSignCorrelation}); check the sign of the forcing term relative to -(${coefficientLabel}) u'' = f or the boundary signs.`);
    }
    if (level.observedL2Rate !== null && Math.abs(level.observedL2Rate - 2) > orderTolerance) {
      findings.push(`L2 convergence rate ${level.observedL2Rate} at ${level.elements} elements differs from the expected P1 order 2 by more than orderTolerance ${orderTolerance}.`);
    }
    if (level.observedEnergyRate !== null && Math.abs(level.observedEnergyRate - 1) > orderTolerance) {
      findings.push(`Energy convergence rate ${level.observedEnergyRate} at ${level.elements} elements differs from the expected P1 order 1 by more than orderTolerance ${orderTolerance}.`);
    }
  }
  if (signErrorDetected) findings.push(`Verification failed: at least one level shows an opposite-sign solution consistent with a forcing-term sign error (or opposing boundary signs).`);
  if (ratesConsistent === false) findings.push(`Verification failed: observed rates do not consistently match the expected P1 orders (L2 2, energy 1) within orderTolerance ${orderTolerance}.`);
  if (ratesConsistent === null) findings.push(ratesConsistentReason!);
  if (verificationPassed) findings.push("Verification passed: smooth manufactured solution recovers the expected P1 convergence rates with no sign error detected.");

  return {
    version: 1,
    caseKind, coefficient: round(coefficient), length: round(length),
    governingEquation, substitution: substitution.replace(/\*\*/g, "^"),
    sourceExpression, exactExpression, fluxDefinition, boundaryData, sourceSamples, levels: levelResults,
    expectedRates: { l2: 2, energy: 1, orderTolerance }, observedRates: { l2: observedL2, energy: observedEnergy },
    ratesConsistent, ...(ratesConsistentReason ? { ratesConsistentReason } : {}),
    signErrorDetected, verificationPassed, findings: [...new Set(findings)],
    formula: "Governing equations: diffusion -κ u''(x) = f(x) and 1D axial elasticity -(EA u'(x))' = -(EA) u''(x) = f(x) on [0, L] with exact Dirichlet boundary values u(0), u(L). Given declared exact field terms (polynomial c x^p or c sin(kx)/cos(kx)), source f(x) = -κ u''(x) or -(EA) u''(x) is evaluated analytically and the manufactured boundary flux at the ends is q = -κ u' (diffusion) or N = EA u' (elasticity). Uniform P1 finite elements with N elements of size h = L/N assemble stiffness k/h [[1,-1],[-1,1]] and load vector ∫ f(x) N_i(x) dx with Gauss-Legendre quadrature of the declared order (nodes/weights mapped to [0, 1] and multiplied by h), apply exact Dirichlet values at both end nodes and solve the interior tridiagonal system. Using independent sixth-order Gauss quadrature, L2 error = sqrt(∫(u_h − u_exact)² dx), energy error = sqrt(∫ k (u_h' − u_exact')² dx), relative errors divide by the exact field's same norm. Observed rate between consecutive levels = log(error_coarse/error_fine) / log(h_coarse/h_fine); P1 expected rates are L2 2 and energy 1. Sign correlation = ∫ u_h u_exact / sqrt(∫u_h² ∫u_exact²); correlation below -0.5 flags an opposite-sign solution consistent with a forcing sign error.",
    assumptions: [
      "The declared exact field is a combination of polynomial monomials up to power 6 and/or sin/cos harmonics with a non-zero total coefficient; derivatives, source term -k u'' and boundary values are evaluated analytically from those terms.",
      "Supported manufactured problems are 1D diffusion with constant diffusivity κ and 1D axial elasticity with constant EA; both have the same second-order operator -k u'' = f and exact Dirichlet boundary values at x = 0 and x = L.",
      "Meshes are uniform with N equal P1 elements on [0, L] (nodes at x_i = i h, h = L/N); the declared quadrature order 1–3 controls the source load integration, while errors are integrated with an independent sixth-order Gauss rule per element.",
      "Dirichlet boundary values are imposed exactly at the two end nodes; the manufactured boundary flux is reported as generated data but is not imposed as a Neumann condition by this internal P1 solve.",
      "Observed convergence rates compare successive levels sorted from coarse to fine; expected P1 orders are L2 2 and energy 1 within orderTolerance. With a single level or zero/machine-precision error rates stay null with reasons and ratesConsistent is null.",
      "forcingSign = -1 intentionally multiplies the manufactured source by -1 for that level to exercise sign-error detection; correlation below -0.5 between the numerical and exact solutions flags the opposite-sign solution, and verificationPassed requires both consistent rates and no sign error.",
    ],
    exclusions: [
      "This suite does not invoke Kratos, run a full finite-element solve with general boundary conditions, assemble 2D/3D diffusion or elasticity matrices, handle mixed/nonhomogeneous Neumann boundaries or implement higher-order elements; only 1D P1 diffusion and axial elasticity manufactured cases are supported.",
      "Quadrature-order experiments affect only the source load integral; stiffness integrals are exact for P1 elements, and the error integration uses a fixed high-order rule rather than the declared quadrature order.",
      "A passing rate or sign check demonstrates convergence for the declared exact-field family and internal P1 solver only; it is not a verification of any external solver, material law, nonlinear behavior or code implementation.",
      "Sign-error detection relies on solution correlation with the exact field and is most sensitive when boundary values are zero or small; flipped forcing with overwhelming exact boundary values may not trip the threshold, so the explicit forcingSign option and boundary data are also reported for inspection.",
      "No mesh files, project files or solver outputs are read or written; the exact field terms, levels, sample points and error tolerances are caller-supplied.",
    ],
  };
}

export function manufacturedSolutionTool(): AppTool {
  return {
    name: "app__run_manufactured_solution",
    description:
      "Read-only 1D manufactured-solution verification suite for diffusion (-κ u'' = f) or axial elasticity (-(EA) u'' = f). Declares exactField terms (poly c*x^power power 0–6 or sin/cos c*sin/cos(waveNumber*x)), length, diffusivity or elasticModulus+area, samplePoints and mesh levels [{elements, quadratureOrder?: 1|2|3, forcingSign?: 1|-1}], optional orderTolerance. Generates exact source and Dirichlet boundary values including end flux, solves uniform P1 finite elements with Gauss source quadrature, reports integrated L2 and energy errors (squared and norms) with quadrature order/mesh size/observed rates, recovers expected rates L2 2 / energy 1, detects opposite-sign solutions from a forcingSign -1 sign error, and returns governing equation, substitutions, source samples, boundary data, findings, formula, assumptions and exclusions. Never invokes Kratos or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["caseKind", "length", "exactField", "levels"],
      properties: {
        caseKind: { type: "string", enum: ["diffusion", "elasticity"] },
        length: { type: "number", exclusiveMinimum: 0 },
        diffusivity: { type: "number", exclusiveMinimum: 0 },
        elasticModulus: { type: "number", exclusiveMinimum: 0 },
        area: { type: "number", exclusiveMinimum: 0 },
        orderTolerance: { type: "number", minimum: 0 },
        samplePoints: { type: "array", minItems: 1, maxItems: 100, items: { type: "number" } },
        exactField: {
          type: "object", additionalProperties: false, required: ["terms"],
          properties: {
            terms: {
              type: "array", minItems: 1, maxItems: 20,
              items: {
                type: "object", required: ["kind", "coefficient"],
                properties: {
                  kind: { type: "string", enum: ["poly", "sin", "cos"] },
                  coefficient: { type: "number" },
                  power: { type: "integer", minimum: 0, maximum: 6 },
                  waveNumber: { type: "number" },
                },
              },
            },
          },
        },
        levels: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["elements"],
            properties: {
              elements: { type: "integer", minimum: 1, maximum: 20000 },
              quadratureOrder: { type: "integer", enum: [1, 2, 3] },
              forcingSign: { type: "integer", enum: [1, -1] },
            },
          },
        },
      },
    },
    invoke: async (args) => runManufacturedSolution(args as unknown as ManufacturedSolutionOptions),
  };
}
