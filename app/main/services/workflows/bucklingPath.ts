/**
 * Buckling linearization and post-buckling path diagnostics (pure,
 * Electron-free).
 *
 * Separates linearized eigen critical load factors (compared against the
 * analytical Euler pinned-column load π²EI/L² across refinements) from
 * nonlinear equilibrium paths. Scales a selected imperfection shape by a
 * physical amplitude, compares positive and negative imperfection branches,
 * identifies load extrema (limit points) along converged path points, checks
 * whether points continue beyond a limit point with a supported continuation
 * method, and reports the peak/ultimate path load alongside the linearized
 * critical load. A discrete load-control path cannot pass a limit point;
 * arc-length continuation is identified as the supported traversal method.
 * Nothing is solved or written.
 */
import type { AppTool } from "../chat/appTools";

export type ContinuationMethod = "arc-length" | "pseudo-arclength" | "load-control" | "displacement-control" | "none";
export interface BucklingLevelInput {
  meshSize: number;
  criticalLoadFactors: number[];
  label?: string;
}
export interface EulerReferenceInput {
  elasticModulus: number;
  secondMomentArea: number;
  length: number;
}
export interface ImperfectionInput {
  selectedMode: string;
  amplitude: number;
  unit?: string;
  shape: Array<{ location: string; value: number }>;
}
export interface PathPointInput {
  step?: number;
  displacement: number;
  load: number;
  converged?: boolean;
  arcLength?: number;
}
export interface EquilibriumPathInput {
  id?: string;
  branch?: string;
  imperfectionSign?: 1 | -1 | 0;
  continuation: { method: ContinuationMethod; stepSize?: number; maxIterations?: number };
  points: PathPointInput[];
}
export interface BucklingPathOptions {
  referenceLoad: number;
  linearized?: { levels: BucklingLevelInput[]; euler?: EulerReferenceInput };
  imperfection?: ImperfectionInput;
  paths?: EquilibriumPathInput[];
  eulerTolerancePercent?: number;
}
export interface LimitPointRecord {
  convergedIndex: number;
  pointIndex: number;
  step: number;
  displacement: number;
  load: number;
  type: "maximum" | "minimum";
}
export interface EquilibriumPathResult {
  id: string;
  branch: string;
  imperfectionSign: 1 | -1 | 0;
  appliedImperfectionAmplitude: number | null;
  continuation: { method: ContinuationMethod; supported: boolean; stepSize: number | null; maxIterations: number | null };
  pointCount: number;
  convergedCount: number;
  nonConvergedCount: number;
  maxLoadPoint: { convergedIndex: number; pointIndex: number; step: number; displacement: number; load: number } | null;
  limitPoints: LimitPointRecord[];
  limitPoint: LimitPointRecord | null;
  limitPointPassed: boolean | null;
  postLimitPoint: { pointCount: number; minLoad: number; maxLoad: number; lastLoad: number; lastDisplacement: number } | null;
  branchStatus: "insufficient-converged-points" | "no-limit-point-found" | "passed-limit-point" | "stopped-at-limit-point";
  maxDisplacement: number | null;
  minDisplacement: number | null;
  lastLoad: number | null;
  findings: string[];
}
export interface BucklingReport {
  version: 1;
  referenceLoad: number;
  settings: { eulerTolerancePercent: number };
  linearized: {
    levels: Array<{
      levelIndex: number;
      label: string | null;
      meshSize: number;
      criticalLoadFactors: number[];
      lowestCriticalLoadFactor: number;
      criticalLoad: number;
      eulerLoad: number | null;
      errorPercent: number | null;
      absErrorPercent: number | null;
      observedErrorRate: number | null;
      observedErrorRateReason?: string;
    }>;
    euler: { elasticModulus: number; secondMomentArea: number; length: number; criticalLoad: number; formula: string } | null;
    eulerTolerancePercent: number;
    finestErrorPercent: number | null;
    eulerRecovered: boolean | null;
  } | null;
  imperfection: {
    selectedMode: string;
    amplitude: number;
    unit: string | null;
    shapeMaxAbs: number;
    scaleFactor: number;
    scaledValues: Array<{ location: string; value: number }>;
    positiveAmplitude: number;
    negativeAmplitude: number;
  } | null;
  branches: EquilibriumPathResult[];
  imperfectionComparison: {
    positiveBranchId: string;
    negativeBranchId: string;
    positivePeakLoad: number | null;
    negativePeakLoad: number | null;
    peakLoadDifference: number | null;
    peakLoadAbsoluteDifference: number | null;
    peakLoadAsymmetryPercent: number | null;
    positiveLimitPointLoad: number | null;
    negativeLimitPointLoad: number | null;
    limitPointLoadDifference: number | null;
    governingSign: "positive" | "negative" | "tie";
    governingBranchId: string;
    governingPeakLoad: number | null;
  } | null;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const SUPPORTED_METHODS = new Set<ContinuationMethod>(["arc-length", "pseudo-arclength"]);
const METHODS: ContinuationMethod[] = ["arc-length", "pseudo-arclength", "load-control", "displacement-control", "none"];

function parseString(value: unknown, path: string, maxLength = 120): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}

export function evaluateBucklingPaths(options: BucklingPathOptions): BucklingReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Buckling-path arguments must be an object.");
  if (!positive(options.referenceLoad)) throw new Error("referenceLoad must be a positive finite number.");
  const referenceLoad = options.referenceLoad;
  const eulerTolerancePercent = options.eulerTolerancePercent === undefined ? 5 : options.eulerTolerancePercent;
  if (!nonNegative(eulerTolerancePercent)) throw new Error("eulerTolerancePercent must be a non-negative finite number.");
  if (options.linearized === undefined && options.paths === undefined) throw new Error("Supply linearized or paths (at least one).");
  if (options.linearized !== undefined && (!options.linearized || typeof options.linearized !== "object" || Array.isArray(options.linearized))) throw new Error("linearized must be an object when given.");

  let linearized: BucklingReport["linearized"] = null;
  const findings: string[] = [];
  if (options.linearized !== undefined) {
    const linearRecord = options.linearized as unknown as Record<string, unknown>;
    if (!Array.isArray(linearRecord.levels) || linearRecord.levels.length < 1) throw new Error("linearized.levels needs at least one level.");
    if (linearRecord.levels.length > 50) throw new Error("linearized.levels is limited to 50 entries.");
    const seenMeshSizes = new Set<number>();
    const parsedLevels = linearRecord.levels.map((item, index) => {
      const path = `linearized.levels[${index}]`;
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${path} must be an object.`);
      const row = item as unknown as Record<string, unknown>;
      if (!positive(row.meshSize)) throw new Error(`${path}.meshSize must be a positive finite number.`);
      if (seenMeshSizes.has(row.meshSize)) throw new Error(`linearized.levels repeats meshSize ${row.meshSize}.`);
      seenMeshSizes.add(row.meshSize);
      if (!Array.isArray(row.criticalLoadFactors) || row.criticalLoadFactors.length < 1 || row.criticalLoadFactors.length > 100) throw new Error(`${path}.criticalLoadFactors must contain 1 to 100 positive factors.`);
      const factors = row.criticalLoadFactors.map((value, factorIndex) => {
        if (!positive(value)) throw new Error(`${path}.criticalLoadFactors[${factorIndex}] must be a positive finite number.`);
        return value as number;
      });
      let label: string | null = null;
      if (row.label !== undefined) label = parseString(row.label, `${path}.label`, 120);
      return { levelIndex: index, label, meshSize: row.meshSize as number, criticalLoadFactors: factors };
    }).sort((a, b) => b.meshSize - a.meshSize || a.levelIndex - b.levelIndex);

    type LinearizedBlock = NonNullable<BucklingReport["linearized"]>;
    type LinearizedLevelResult = LinearizedBlock["levels"][number];
    let euler: LinearizedBlock["euler"] = null;
    let eulerLoad: number | null = null;
    if (linearRecord.euler !== undefined) {
      if (!linearRecord.euler || typeof linearRecord.euler !== "object" || Array.isArray(linearRecord.euler)) throw new Error("linearized.euler must be an object when given.");
      const e = linearRecord.euler as unknown as Record<string, unknown>;
      if (!positive(e.elasticModulus)) throw new Error("linearized.euler.elasticModulus must be a positive finite number.");
      if (!positive(e.secondMomentArea)) throw new Error("linearized.euler.secondMomentArea must be a positive finite number.");
      if (!positive(e.length)) throw new Error("linearized.euler.length must be a positive finite number.");
      eulerLoad = (Math.PI * Math.PI * (e.elasticModulus as number) * (e.secondMomentArea as number)) / ((e.length as number) * (e.length as number));
      euler = {
        elasticModulus: e.elasticModulus as number, secondMomentArea: e.secondMomentArea as number,
        length: e.length as number, criticalLoad: round(eulerLoad),
        formula: "P_E = π² E I / L² (pinned-pinned Euler column)",
      };
    }
    const levels: LinearizedLevelResult[] = parsedLevels.map(level => {
      const lowest = Math.min(...level.criticalLoadFactors);
      const criticalLoad = round(lowest * referenceLoad);
      const errorPercent = eulerLoad === null ? null : round(((lowest * referenceLoad - eulerLoad) / eulerLoad) * 100);
      return {
        levelIndex: level.levelIndex, label: level.label, meshSize: level.meshSize,
        criticalLoadFactors: level.criticalLoadFactors, lowestCriticalLoadFactor: lowest,
        criticalLoad, eulerLoad: eulerLoad === null ? null : round(eulerLoad),
        errorPercent, absErrorPercent: errorPercent === null ? null : round(Math.abs(errorPercent)),
        observedErrorRate: null,
      };
    });
    for (let i = 1; i < levels.length; i++) {
      const previous = levels[i - 1], current = levels[i];
      if (previous.absErrorPercent === null || current.absErrorPercent === null) continue;
      if (!(previous.absErrorPercent > 0) || !(current.absErrorPercent > 0)) {
        current.observedErrorRateReason = "Absolute error is zero or unavailable; convergence rate cannot be computed.";
        continue;
      }
      current.observedErrorRate = round(Math.log(previous.absErrorPercent / current.absErrorPercent) / Math.log(previous.meshSize / current.meshSize));
    }
    const finest = levels[levels.length - 1];
    const eulerRecovered = eulerLoad === null ? null : (finest.absErrorPercent !== null && finest.absErrorPercent <= eulerTolerancePercent);
    linearized = {
      levels, euler, eulerTolerancePercent,
      finestErrorPercent: finest.errorPercent,
      eulerRecovered,
    };
    if (eulerLoad !== null) {
      findings.push(`Linearized Euler reference: pinned-column load π²EI/L² = ${round(eulerLoad)} (E = ${euler!.elasticModulus}, I = ${euler!.secondMomentArea}, L = ${euler!.length}).`);
      findings.push(`Linearized critical load at the finest level (h = ${finest.meshSize}): factor ${finest.lowestCriticalLoadFactor} × reference load ${referenceLoad} = ${finest.criticalLoad}; error ${finest.errorPercent}% vs Euler (tolerance ${eulerTolerancePercent}%)${eulerRecovered ? " (recovered)" : " (not recovered)"}.`);
      if (!eulerRecovered) findings.push(`Euler load was not recovered within ${eulerTolerancePercent}% at the finest supplied level; add or refine mesh levels.`);
    } else if (levels.length >= 2) {
      findings.push(`Linearized critical loads across ${levels.length} levels: lowest factor ${finest.lowestCriticalLoadFactor} × reference load ${referenceLoad} = ${finest.criticalLoad} at mesh size ${finest.meshSize}.`);
    }
  }

  let imperfection: BucklingReport["imperfection"] = null;
  if (options.imperfection !== undefined) {
    if (!options.imperfection || typeof options.imperfection !== "object" || Array.isArray(options.imperfection)) throw new Error("imperfection must be an object when given.");
    const record = options.imperfection as unknown as Record<string, unknown>;
    const selectedMode = parseString(record.selectedMode, "imperfection.selectedMode", 120);
    if (!positive(record.amplitude)) throw new Error("imperfection.amplitude must be a positive physical amplitude (finite and > 0).");
    let unit: string | null = null;
    if (record.unit !== undefined) unit = parseString(record.unit, "imperfection.unit", 40);
    if (!Array.isArray(record.shape) || record.shape.length < 1 || record.shape.length > 1000) throw new Error("imperfection.shape must contain 1 to 1000 {location, value} entries.");
    const seenLocations = new Set<string>();
    const shape = record.shape.map((item, index) => {
      const path = `imperfection.shape[${index}]`;
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${path} must be an object.`);
      const row = item as unknown as Record<string, unknown>;
      const location = parseString(row.location, `${path}.location`, 120);
      if (seenLocations.has(location)) throw new Error(`imperfection.shape repeats location "${location}".`);
      seenLocations.add(location);
      if (!finite(row.value)) throw new Error(`${path}.value must be a finite number.`);
      return { location, value: row.value as number };
    });
    const shapeMaxAbs = Math.max(...shape.map(item => Math.abs(item.value)));
    if (!(shapeMaxAbs > 0)) throw new Error("imperfection.shape must have a non-zero value.");
    const scaleFactor = (record.amplitude as number) / shapeMaxAbs;
    const scaledValues = shape.map(item => ({ location: item.location, value: round(item.value * scaleFactor) }));
    imperfection = {
      selectedMode, amplitude: record.amplitude as number, unit, shapeMaxAbs: round(shapeMaxAbs),
      scaleFactor: round(scaleFactor), scaledValues,
      positiveAmplitude: round(record.amplitude as number), negativeAmplitude: round(-(record.amplitude as number)),
    };
    findings.push(`Imperfection "${selectedMode}": shape max |value| ${round(shapeMaxAbs)} scaled by ${round(scaleFactor)} to physical amplitude ${round(record.amplitude as number)}${unit ? ` ${unit}` : ""}; positive/negative signs ${round(record.amplitude as number)} / ${round(-(record.amplitude as number))}.`);
  }

  const branches: EquilibriumPathResult[] = [];
  if (options.paths !== undefined) {
    if (!Array.isArray(options.paths) || options.paths.length < 1) throw new Error("paths must be a non-empty array when given.");
    if (options.paths.length > 50) throw new Error("paths is limited to 50 entries.");
    const seenIds = new Set<string>();
    options.paths.forEach((raw, pathIndex) => {
      const path = `paths[${pathIndex}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
      const record = raw as unknown as Record<string, unknown>;
      const rawId = record.id === undefined ? `branch-${pathIndex + 1}` : record.id;
      const id = parseString(rawId, `${path}.id`, 120);
      if (seenIds.has(id)) throw new Error(`Duplicate path id "${id}".`);
      seenIds.add(id);
      let branch = id;
      if (record.branch !== undefined) branch = parseString(record.branch, `${path}.branch`, 120);
      const sign = record.imperfectionSign === undefined ? 0 : record.imperfectionSign;
      if (sign !== 1 && sign !== -1 && sign !== 0) throw new Error(`${path}.imperfectionSign must be 1, -1 or 0.`);
      if (!record.continuation || typeof record.continuation !== "object" || Array.isArray(record.continuation)) throw new Error(`${path}.continuation must be an object {method, stepSize?, maxIterations?}.`);
      const continuationRecord = record.continuation as unknown as Record<string, unknown>;
      if (!METHODS.includes(continuationRecord.method as ContinuationMethod)) throw new Error(`${path}.continuation.method must be arc-length, pseudo-arclength, load-control, displacement-control or none.`);
      if (continuationRecord.stepSize !== undefined && !positive(continuationRecord.stepSize)) throw new Error(`${path}.continuation.stepSize must be a positive finite number when given.`);
      if (continuationRecord.maxIterations !== undefined && (!finite(continuationRecord.maxIterations) || !Number.isInteger(continuationRecord.maxIterations) || continuationRecord.maxIterations < 1)) throw new Error(`${path}.continuation.maxIterations must be a positive integer when given.`);
      if (!Array.isArray(record.points) || record.points.length < 2) throw new Error(`${path}.points needs at least two points.`);
      if (record.points.length > 10000) throw new Error(`${path}.points is limited to 10000 entries.`);
      let previousStep: number | undefined;
      const points = record.points.map((item, pointIndex) => {
        const pointPath = `${path}.points[${pointIndex}]`;
        if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${pointPath} must be an object.`);
        const row = item as unknown as Record<string, unknown>;
        if (!finite(row.displacement)) throw new Error(`${pointPath}.displacement must be a finite number.`);
        if (!finite(row.load)) throw new Error(`${pointPath}.load must be a finite number.`);
        if (row.converged !== undefined && typeof row.converged !== "boolean") throw new Error(`${pointPath}.converged must be a boolean when given.`);
        if (row.step !== undefined) {
          if (!finite(row.step)) throw new Error(`${pointPath}.step must be a finite number when given.`);
          if (previousStep !== undefined && !(row.step > previousStep)) throw new Error(`${path}.points steps must be strictly increasing.`);
          previousStep = row.step;
        }
        if (row.arcLength !== undefined && !nonNegative(row.arcLength)) throw new Error(`${pointPath}.arcLength must be a non-negative finite number when given.`);
        return {
          ...(row.step !== undefined ? { step: row.step as number } : {}),
          displacement: row.displacement as number, load: row.load as number,
          ...(row.converged !== undefined ? { converged: row.converged as boolean } : {}),
          ...(row.arcLength !== undefined ? { arcLength: row.arcLength as number } : {}),
        };
      });
      const method = continuationRecord.method as ContinuationMethod;
      const supported = SUPPORTED_METHODS.has(method);
      const pathFindings: string[] = [];
      const convergedList = points.map((point, originalIndex) => ({ point, originalIndex })).filter(entry => entry.point.converged !== false);
      const conv = convergedList;
      const nonConvergedCount = points.length - conv.length;
      const appliedAmplitude = sign === 0 ? 0 : imperfection ? round(sign * imperfection.amplitude) : null;
      const pointLabel = (entry: typeof conv[number]): number => entry.point.step ?? entry.originalIndex;
      let maxLoadPoint: EquilibriumPathResult["maxLoadPoint"] = null;
      let limitPoints: LimitPointRecord[] = [];
      let limitPoint: LimitPointRecord | null = null;
      let limitPointPassed: boolean | null = null;
      let postLimitPoint: EquilibriumPathResult["postLimitPoint"] = null;
      let branchStatus: EquilibriumPathResult["branchStatus"] = "insufficient-converged-points";
      let maxDisplacement: number | null = null;
      let minDisplacement: number | null = null;
      let lastLoad: number | null = null;
      if (conv.length < 2) {
        pathFindings.push(`Path ${id}: fewer than two converged points; limit point and branch continuation cannot be assessed.`);
      } else {
        maxDisplacement = round(Math.max(...conv.map(entry => entry.point.displacement)));
        minDisplacement = round(Math.min(...conv.map(entry => entry.point.displacement)));
        lastLoad = round(conv[conv.length - 1].point.load);
        let peakEntry = conv[0];
        for (const entry of conv.slice(1)) if (entry.point.load > peakEntry.point.load) peakEntry = entry;
        maxLoadPoint = {
          convergedIndex: conv.indexOf(peakEntry), pointIndex: peakEntry.originalIndex,
          step: pointLabel(peakEntry), displacement: round(peakEntry.point.displacement), load: round(peakEntry.point.load),
        };
        const maxAbsLoad = Math.max(1, ...points.map(point => Math.abs(point.load)));
        const loadTolerance = 1e-12 * maxAbsLoad;
        for (let i = 1; i + 1 < points.length; i++) {
          const point = points[i];
          if (point.converged === false) continue;
          const dPrev = point.load - points[i - 1].load;
          const dNext = points[i + 1].load - point.load;
          const convergedIndex = conv.findIndex(entry => entry.originalIndex === i);
          if (dPrev > loadTolerance && dNext < -loadTolerance) {
            limitPoints.push({
              convergedIndex, pointIndex: i, step: point.step ?? i,
              displacement: round(point.displacement), load: round(point.load), type: "maximum",
            });
          } else if (dPrev < -loadTolerance && dNext > loadTolerance) {
            limitPoints.push({
              convergedIndex, pointIndex: i, step: point.step ?? i,
              displacement: round(point.displacement), load: round(point.load), type: "minimum",
            });
          }
        }
        const maxima = limitPoints.filter(item => item.type === "maximum");
        if (maxima.length > 0) {
          limitPoint = maxima.slice().sort((a, b) => b.load - a.load || a.convergedIndex - b.convergedIndex)[0];
        }
        if (limitPoint) {
          const after = conv.filter(entry => entry.originalIndex > limitPoint!.pointIndex);
          limitPointPassed = after.length > 0;
          if (after.length > 0) {
            const afterLoads = after.map(entry => entry.point.load);
            postLimitPoint = {
              pointCount: after.length,
              minLoad: round(Math.min(...afterLoads)),
              maxLoad: round(Math.max(...afterLoads)),
              lastLoad: round(after[after.length - 1].point.load),
              lastDisplacement: round(after[after.length - 1].point.displacement),
            };
            branchStatus = "passed-limit-point";
            pathFindings.push(`Path ${id} (${branch}, sign ${sign}): reached a load maximum limit point of ${limitPoint.load} at displacement ${limitPoint.displacement} (step ${limitPoint.step}) and continued through it (${after.length} converged point(s) beyond; last load ${postLimitPoint.lastLoad}).`);
          } else {
            branchStatus = "stopped-at-limit-point";
            pathFindings.push(`Path ${id} (${branch}, sign ${sign}): converged points stop at the load maximum limit point of ${limitPoint.load} at displacement ${limitPoint.displacement} (step ${limitPoint.step}); no converged point beyond it.`);
          }
          pathFindings.push(`Path ${id}: peak load reached on the path is ${maxLoadPoint.load} at displacement ${maxLoadPoint.displacement}; the limit point load ${limitPoint.load} is a local load extremum, not the linearized critical load.`);
        } else {
          limitPointPassed = null;
          branchStatus = "no-limit-point-found";
          pathFindings.push(`Path ${id} (${branch}, sign ${sign}): no load local maximum limit point was found among ${conv.length} converged point(s); peak load ${maxLoadPoint.load} at displacement ${maxLoadPoint.displacement}.`);
        }
        if (method === "load-control" && limitPoint) {
          pathFindings.push(`Path ${id}: load-control continuation cannot pass a load limit point; ${limitPointPassed ? "points reported beyond it are not a supported traversal" : "the branch stops there"} — use arc-length continuation.`);
        } else if (!supported && limitPointPassed && limitPoint) {
          pathFindings.push(`Path ${id}: points continue beyond the limit point under method "${method}" which is not a supported arc-length continuation; use arc-length or pseudo-arclength for reliable traversal.`);
        } else if (method === "none" && limitPoint) {
          pathFindings.push(`Path ${id}: continuation method none is not a supported traversal method for a limit point.`);
        }
        if (!supported && !limitPoint) pathFindings.push(`Path ${id}: continuation method "${method}" is not an arc-length method; no limit point is present in the supplied points.`);
        if (nonConvergedCount > 0) pathFindings.push(`Path ${id}: ${nonConvergedCount} non-converged point(s) excluded from path features; ${conv.length} converged point(s) used.`);
        pathFindings.push(`Path ${id}: continuation method "${method}" is ${supported ? "a supported arc-length method" : "not a supported arc-length method"}.`);
      }
      if (sign !== 0 && imperfection) {
        pathFindings.push(`Path ${id}: applied imperfection sign ${sign} gives scaled physical amplitude ${appliedAmplitude}${imperfection.unit ? ` ${imperfection.unit}` : ""} for selected mode "${imperfection.selectedMode}".`);
      } else if (sign === 0) {
        pathFindings.push(`Path ${id}: perfect (zero-imperfection) branch.`);
      } else if (!imperfection) {
        pathFindings.push(`Path ${id}: imperfection sign ${sign} supplied but no top-level imperfection block defines an amplitude.`);
      }
      branches.push({
        id, branch, imperfectionSign: sign, appliedImperfectionAmplitude: appliedAmplitude,
        continuation: {
          method, supported,
          stepSize: continuationRecord.stepSize === undefined ? null : continuationRecord.stepSize as number,
          maxIterations: continuationRecord.maxIterations === undefined ? null : continuationRecord.maxIterations as number,
        },
        pointCount: points.length, convergedCount: conv.length, nonConvergedCount,
        maxLoadPoint, limitPoints, limitPoint, limitPointPassed, postLimitPoint, branchStatus,
        maxDisplacement, minDisplacement, lastLoad, findings: [...new Set(pathFindings)],
      });
      findings.push(...pathFindings);
    });
  }

  let imperfectionComparison: BucklingReport["imperfectionComparison"] = null;
  const positiveBranch = branches.find(branch => branch.imperfectionSign === 1);
  const negativeBranch = branches.find(branch => branch.imperfectionSign === -1);
  if (positiveBranch && negativeBranch) {
    const posPeak = positiveBranch.maxLoadPoint?.load ?? null;
    const negPeak = negativeBranch.maxLoadPoint?.load ?? null;
    const posLimit = positiveBranch.limitPoint?.load ?? null;
    const negLimit = negativeBranch.limitPoint?.load ?? null;
    const difference = posPeak !== null && negPeak !== null ? round(posPeak - negPeak) : null;
    const scale = posPeak !== null && negPeak !== null ? Math.max(Math.abs(posPeak), Math.abs(negPeak)) : 0;
    const asymmetry = difference !== null && scale > 1e-12 ? round((difference / scale) * 100) : null;
    const governingSign: "positive" | "negative" | "tie" = posPeak === null || negPeak === null ? "tie" : Math.abs(posPeak) > Math.abs(negPeak) ? "positive" : Math.abs(negPeak) > Math.abs(posPeak) ? "negative" : "tie";
    const governing = governingSign === "positive" ? positiveBranch : governingSign === "negative" ? negativeBranch : positiveBranch;
    imperfectionComparison = {
      positiveBranchId: positiveBranch.id, negativeBranchId: negativeBranch.id,
      positivePeakLoad: posPeak, negativePeakLoad: negPeak,
      peakLoadDifference: difference,
      peakLoadAbsoluteDifference: difference === null ? null : round(Math.abs(difference)),
      peakLoadAsymmetryPercent: asymmetry,
      positiveLimitPointLoad: posLimit, negativeLimitPointLoad: negLimit,
      limitPointLoadDifference: posLimit !== null && negLimit !== null ? round(posLimit - negLimit) : null,
      governingSign, governingBranchId: governing.id, governingPeakLoad: governing.maxLoadPoint?.load ?? null,
    };
    findings.push(`Imperfection sign comparison: positive branch "${positiveBranch.id}" peak load ${posPeak} vs negative branch "${negativeBranch.id}" peak load ${negPeak}; difference ${difference}, absolute difference ${imperfectionComparison.peakLoadAbsoluteDifference}, asymmetry ${asymmetry}%, governing ${governingSign} branch "${governing.id}".`);
    if (positiveBranch.limitPoint && negativeBranch.limitPoint) {
      findings.push(`Limit point comparison: positive ${positiveBranch.limitPoint.load} at displacement ${positiveBranch.limitPoint.displacement} (${positiveBranch.limitPointPassed ? "passed" : "stopped"}) vs negative ${negativeBranch.limitPoint.load} at displacement ${negativeBranch.limitPoint.displacement} (${negativeBranch.limitPointPassed ? "passed" : "stopped"}); limit-point load difference ${imperfectionComparison.limitPointLoadDifference}.`);
    }
  } else if (imperfection && branches.some(branch => branch.imperfectionSign !== 0) && (branches.length >= 1)) {
    const signsPresent = new Set(branches.map(branch => branch.imperfectionSign));
    if (signsPresent.has(1) && !signsPresent.has(-1)) findings.push("Imperfection comparison incomplete: only the positive-sign branch was supplied; add the negative-sign branch to compare both signs.");
    else if (signsPresent.has(-1) && !signsPresent.has(1)) findings.push("Imperfection comparison incomplete: only the negative-sign branch was supplied; add the positive-sign branch to compare both signs.");
  }

  if (linearized && branches.length > 0) {
    const finest = linearized.levels[linearized.levels.length - 1];
    findings.push(`Separation of estimates: the linearized eigen critical load ${finest.criticalLoad} is a bifurcation/eigenvalue estimate${linearized.euler ? ` (Euler reference ${linearized.euler.criticalLoad})` : ""}; nonlinear equilibrium branches report their own peak/limit loads${imperfectionComparison ? ` (governing branch "${imperfectionComparison.governingBranchId}" peak load ${imperfectionComparison.governingPeakLoad})` : ""}. An eigenvalue alone does not establish ultimate capacity.`);
  }

  return {
    version: 1,
    referenceLoad,
    settings: { eulerTolerancePercent },
    linearized,
    imperfection,
    branches,
    imperfectionComparison,
    findings: [...new Set(findings)],
    formula: "Linearized buckling: critical load P_cr = λ_cr × referenceLoad using the lowest positive supplied critical load factor λ_cr; the pinned-column Euler reference is P_E = π² E I / L², error percent = 100 × (P_cr − P_E) / P_E, and the observed error rate between consecutive coarse-to-fine levels is log(|error_coarse|/|error_fine|) / log(h_coarse/h_fine). Imperfection scaling normalizes the selected shape to unit maximum magnitude (max |shape value|) and multiplies by the physical amplitude, giving +amplitude and −amplitude branches. A nonlinear equilibrium path records points in continuation order; converged points (converged !== false) are analyzed separately and non-converged points are excluded from features. With load tolerance 1e-12 × max(1, max |load|), an interior converged point whose load difference from the preceding point and the following point changes sign from positive to negative is a maximum limit point (local maximum of load) and negative-to-positive is a minimum limit point; neighbor differences use the full supplied point sequence while only converged points are candidates, so a non-converged attempt just past a load maximum still allows detecting that the converged branch stopped there. The limit point with the largest load among maxima is the reported limit point, peak load is the maximum load over converged points, and a path passes the limit point when converged points exist after its original index; arc-length/pseudo-arclength are the supported traversal methods, while load-control cannot pass a load limit point. Positive/negative branch comparison reports peak load difference, absolute difference, asymmetry percent relative to the larger absolute peak, limit-point load difference and the governing sign/branch with larger absolute peak load.",
    assumptions: [
      "Linearized critical load factors and nonlinear equilibrium path points are caller-supplied measurements; the tool does not run an eigen-solver, nonlinear solver or continuation procedure. Each level's lowest supplied criticalLoadFactors value is the linearized factor multiplied by referenceLoad.",
      "The Euler reference P_E = π² E I / L² applies to a pinned-pinned column with constant E and I; error percent and observed error rates describe how the supplied critical load factors approach that reference over the supplied distinct mesh sizes (sorted coarse-to-fine by descending meshSize).",
      "The selected imperfection shape values are normalized by their maximum absolute value and multiplied by the declared positive physical amplitude with the declared unit; paths with imperfectionSign +1 and −1 report applied amplitudes +amplitude and −amplitude respectively, and a 0 sign marks a perfect branch.",
      "Equilibrium paths are evaluated in supplied point order; converged !== false points form the path, and non-converged points are counted and excluded from peak/limit-point candidates and post-limit features. Load local extrema at interior converged points use neighbor load differences over the full point sequence (including a following non-converged point), so a load-control stop just beyond a maximum is reported as a stopped limit point rather than passed; peak load is the highest converged load point (not necessarily at a local extremum).",
      "Arc-length and pseudo-arclength are treated as supported continuation methods for passing a load limit point; load-control and displacement-control are recorded as declared but not supported as arc-length traversal, and load-control reports a finding when a limit point is reached or overrun.",
      "Sign comparison uses the first supplied positive-sign and negative-sign branches. Peak-load differences are signed (positive minus negative), absolute differences use absolute values, and asymmetry percent divides by the larger absolute peak load (null when both are near zero). The governing branch is the one with larger absolute peak load, with ties labelled tie.",
      "Only converged points on each branch are used for peak load, displacements, limit points and post-limit ranges; a path with fewer than two converged points is reported as insufficient rather than extrapolated.",
    ],
    exclusions: [
      "No structural solver, eigenvalue extraction, Newton iteration, arc-length step control or imperfection assembly is performed; the tool analyzes explicit eigen factors, imperfection shape values and equilibrium path records.",
      "Linearized critical load factors are not guaranteed to be the lowest physical buckling mode beyond the caller's list; the tool takes the minimum supplied positive factor and does not inspect mode shapes, boundary conditions or mesh quality.",
      "Euler recovery applies only to the pinned-pinned column formula π²EI/L²; other boundary conditions, variable cross-sections, shear deformation, prestress and material nonlinearity require different references and are outside this tool.",
      "A limit point detected from discrete points is a local load extremum in continuation order and can be missed or shifted when the path is coarsely sampled or non-converged; passing a limit point in supplied points does not prove stability or path continuation validity beyond the declared method label.",
      "Imperfection shape normalization and ±amplitude scaling are algebraic; they do not construct a perturbed mesh, mode shape or initial geometry, and the comparison of branches reports supplied results rather than predicting imperfection sensitivity.",
      "No files, project state or solver applications are read or written; the linearized levels, Euler constants, imperfection shape and branch points must already share consistent units.",
    ],
  };
}

export function bucklingPathTool(): AppTool {
  return {
    name: "app__run_buckling_path",
    description:
      "Read-only buckling linearization and post-buckling path diagnostics. Accepts referenceLoad, optional linearized levels [{meshSize, criticalLoadFactors[]}] and Euler reference {elasticModulus, secondMomentArea, length}, optional imperfection {selectedMode, amplitude, unit?, shape:[{location,value}]} and equilibrium paths [{id?, branch?, imperfectionSign?: 1|-1|0, continuation:{method:'arc-length'|'pseudo-arclength'|'load-control'|'displacement-control'|'none', stepSize?, maxIterations?}, points:[{step?, displacement, load, converged?, arcLength?}]}]. Multiplies the lowest positive critical load factor by referenceLoad, recovers Euler's pinned-column load π²EI/L² across refinements with error percents/rates and eulerRecovered, normalizes/scales the selected imperfection shape to physical ±amplitude, compares positive/negative branches, detects load limit points and whether converged points pass them with a supported arc-length continuation, reports peak/limit loads, post-limit ranges, findings, formula, assumptions and exclusions. Never solves or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["referenceLoad"],
      properties: {
        referenceLoad: { type: "number", exclusiveMinimum: 0 },
        eulerTolerancePercent: { type: "number", minimum: 0 },
        linearized: {
          type: "object", required: ["levels"], properties: {
            levels: {
              type: "array", minItems: 1, maxItems: 50,
              items: {
                type: "object", additionalProperties: false, required: ["meshSize", "criticalLoadFactors"],
                properties: {
                  meshSize: { type: "number", exclusiveMinimum: 0 },
                  criticalLoadFactors: { type: "array", minItems: 1, maxItems: 100, items: { type: "number", exclusiveMinimum: 0 } },
                  label: { type: "string", minLength: 1 },
                },
              },
            },
            euler: {
              type: "object", additionalProperties: false, required: ["elasticModulus", "secondMomentArea", "length"],
              properties: {
                elasticModulus: { type: "number", exclusiveMinimum: 0 },
                secondMomentArea: { type: "number", exclusiveMinimum: 0 },
                length: { type: "number", exclusiveMinimum: 0 },
              },
            },
          },
        },
        imperfection: {
          type: "object", additionalProperties: false, required: ["selectedMode", "amplitude", "shape"],
          properties: {
            selectedMode: { type: "string", minLength: 1 },
            amplitude: { type: "number", exclusiveMinimum: 0 },
            unit: { type: "string", minLength: 1 },
            shape: {
              type: "array", minItems: 1, maxItems: 1000,
              items: {
                type: "object", additionalProperties: false, required: ["location", "value"],
                properties: { location: { type: "string", minLength: 1 }, value: { type: "number" } },
              },
            },
          },
        },
        paths: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["continuation", "points"],
            properties: {
              id: { type: "string", minLength: 1 },
              branch: { type: "string", minLength: 1 },
              imperfectionSign: { type: "integer", enum: [-1, 0, 1] },
              continuation: {
                type: "object", additionalProperties: false, required: ["method"],
                properties: {
                  method: { type: "string", enum: ["arc-length", "pseudo-arclength", "load-control", "displacement-control", "none"] },
                  stepSize: { type: "number", exclusiveMinimum: 0 },
                  maxIterations: { type: "integer", minimum: 1 },
                },
              },
              points: {
                type: "array", minItems: 2, maxItems: 10000,
                items: {
                  type: "object", additionalProperties: false, required: ["displacement", "load"],
                  properties: {
                    step: { type: "number" },
                    displacement: { type: "number" },
                    load: { type: "number" },
                    converged: { type: "boolean" },
                    arcLength: { type: "number", minimum: 0 },
                  },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateBucklingPaths(args as unknown as BucklingPathOptions),
  };
}
