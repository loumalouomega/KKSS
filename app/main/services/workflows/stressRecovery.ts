/**
 * Stress recovery comparison and singularity checks over explicit samples
 * (pure, Electron-free).
 *
 * The recovery section compares integration-point, extrapolated and nodally
 * averaged values where recorded, reports the maximum and its recovery
 * convention per method, stratifies statistics by material so material
 * discontinuities are preserved, and flags/excludes nodal averages that mix
 * materials (nodalAverageMaterials spanning more than one material). The path
 * study tracks peak and fixed-distance path stress across mesh refinements:
 * it records the recovery convention behind each reported maximum, checks
 * whether the remote stress stabilizes, flags a growing peak when the remote
 * stress is stable, contrasts circular-hole convergence against sharp
 * re-entrant-corner singularity behavior, reports path-stress convergence at
 * the fixed distance and can compare the finest stress concentration factor
 * with a supplied reference. Nothing is read from disk, solved or written.
 */
import type { AppTool } from "../chat/appTools";

export type RecoveryConvention = "integrationPoint" | "extrapolated" | "nodalAverage" | "unspecified";
export type RecoveryMethod = "integrationPoint" | "extrapolated" | "nodalAverage";
export type GeometryKind = "circular-hole" | "reentrant-corner" | "other";

export interface StressRecoveryPointInput {
  id?: string;
  location?: [number, number, number];
  region?: string;
  material?: string;
  integrationPoint?: number;
  extrapolated?: number;
  nodalAverage?: number;
  nodalAverageMaterials?: string[];
}
export interface StressRecoveryOptions {
  quantity?: string;
  unit?: string;
  recovery?: {
    points: StressRecoveryPointInput[];
    recoveryTolerancePercent?: number;
  };
  pathStudy?: {
    geometry: { kind: GeometryKind; note?: string };
    distanceFromConcentration: number;
    levels: Array<{
      id: string;
      meshSize: number;
      peakStress: number;
      remoteStress: number;
      pathStress?: number | null;
      peakConvention?: RecoveryConvention;
      pathConvention?: RecoveryConvention;
    }>;
    remoteStabilizationTolerancePercent?: number;
    peakGrowthTolerancePercent?: number;
    pathConvergenceTolerancePercent?: number;
    referenceStressConcentrationFactor?: number;
    referenceKtTolerancePercent?: number;
  };
}
export interface StressRecoveryPointResult {
  id: string;
  location: [number, number, number] | null;
  region?: string;
  material: string;
  methods: { integrationPoint: number | null; extrapolated: number | null; nodalAverage: number | null };
  spread: number | null;
  maxDifference: number | null;
  maxRelativeDifferencePercent: number | null;
  maxRelativeReason?: string;
  discontinuityMixed: boolean;
  nodalAverageMaterials: string[];
  toleranceExceeded: boolean | null;
  reason?: string;
}
export interface RecoveryMaximumRecord {
  method?: RecoveryMethod;
  convention: string;
  available: boolean;
  value: number | null;
  pointId?: string;
  location?: [number, number, number];
  region?: string;
  material?: string;
}
export interface RecoveryPairComparison {
  pair: string;
  count: number;
  meanDifference: number | null;
  rmsDifference: number | null;
  maxAbsoluteDifference: number | null;
  maxRelativeDifferencePercent: number | null;
  maxRelativePointId?: string;
  relativeReason?: string;
}
export interface RecoveryMaterialGroup {
  material: string;
  pointCount: number;
  methods: Array<{
    method: RecoveryMethod;
    count: number;
    min: number | null;
    max: number | null;
    mean: number | null;
    maxPoint: Omit<RecoveryMaximumRecord, "method"> | null;
  }>;
  comparisons: RecoveryPairComparison[];
}
export interface RecoveryDiscontinuityViolation {
  pointId: string;
  material: string;
  region?: string;
  nodalAverage: number | null;
  materials: string[];
  reason: string;
}
export interface RecoveryAudit {
  pointCount: number;
  tolerancePercent: number | null;
  points: StressRecoveryPointResult[];
  groups: RecoveryMaterialGroup[];
  maximumByMethod: RecoveryMaximumRecord[];
  globalMaximum: RecoveryMaximumRecord | null;
  discontinuityViolations: RecoveryDiscontinuityViolation[];
  toleranceExceededCount: number;
  mixedMaterials: boolean;
  findings: string[];
}
export interface PathLevelResult {
  id: string;
  meshSize: number;
  peakStress: number;
  remoteStress: number;
  stressConcentrationFactor: number;
  pathStress: number | null;
  peakConvention: RecoveryConvention;
  pathConvention: RecoveryConvention;
  pathAvailable: boolean;
  pathUnavailableReason?: string;
}
export interface StressRecoveryPathAudit {
  geometry: { kind: GeometryKind; note?: string };
  distanceFromConcentration: number;
  tolerances: { remoteStabilizationPercent: number; peakGrowthPercent: number; pathConvergencePercent: number };
  levels: PathLevelResult[];
  reportedMaximum: { levelId: string; value: number; meshSize: number; convention: RecoveryConvention } | null;
  remoteStress: {
    valuesCoarseToFine: number[];
    relativeVariationPercent: number | null;
    stabilized: boolean | null;
    tolerancePercent: number;
    reason?: string;
  };
  peakStress: {
    valuesCoarseToFine: number[];
    monotonicIncreasing: boolean;
    finestRelativeGrowthPercent: number | null;
    overallGrowthPercent: number | null;
    growthExceedsTolerance: boolean | null;
    peakGrowing: boolean | null;
    growingPeakFlagged: boolean | null;
    tolerancePercent: number;
    reason?: string;
  };
  pathStress: {
    available: boolean;
    valuesCoarseToFine: number[] | null;
    missingLevelIds: string[];
    mean: number | null;
    relativeSpreadPercent: number | null;
    finestRelativeChangePercent: number | null;
    converged: boolean | null;
    tolerancePercent: number;
    reason?: string;
  };
  referenceComparison: {
    referenceKt: number;
    finestKt: number;
    relativeErrorPercent: number;
    tolerancePercent: number;
    consistent: boolean;
  } | null;
  singularityAssessment:
    | "consistent-with-finite-concentration"
    | "consistent-with-singularity"
    | "unexpected-growth-for-smooth-geometry"
    | "inconclusive";
  singularityLikely: boolean | null;
  findings: string[];
}
export interface StressRecoveryReport {
  version: 1;
  quantity?: string;
  unit?: string;
  recovery?: RecoveryAudit;
  pathStudy?: StressRecoveryPathAudit;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const METHODS: RecoveryMethod[] = ["integrationPoint", "extrapolated", "nodalAverage"];
const CONVENTIONS: RecoveryConvention[] = ["integrationPoint", "extrapolated", "nodalAverage", "unspecified"];
const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const nonEmpty = (value: unknown, name: string, max = 160): string => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} must be a non-empty string.`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${name} is limited to ${max} characters.`);
  return text;
};
const parseVec3 = (value: unknown, name: string): [number, number, number] => {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(finite)) throw new Error(`${name} must be an array of three finite numbers.`);
  return [value[0], value[1], value[2]];
};
const methodLabel = (method: RecoveryMethod): string => method;

function parseRecoveryPoints(raw: unknown): StressRecoveryPointInput[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error("recovery.points needs at least one point.");
  if (raw.length > 10000) throw new Error("recovery.points is limited to 10000 entries.");
  const seenIds = new Set<string>();
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`recovery.points[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    const id = row.id === undefined ? `point-${index + 1}` : nonEmpty(row.id, `recovery.points[${index}].id`, 120);
    if (seenIds.has(id)) throw new Error(`Duplicate recovery point id "${id}".`);
    seenIds.add(id);
    const location = row.location === undefined ? undefined : parseVec3(row.location, `recovery.points[${index}].location`);
    const region = row.region === undefined ? undefined : nonEmpty(row.region, `recovery.points[${index}].region`, 120);
    const material = row.material === undefined ? undefined : nonEmpty(row.material, `recovery.points[${index}].material`, 120);
    for (const method of METHODS) {
      if (row[method] !== undefined && !finite(row[method])) throw new Error(`recovery.points[${index}].${method} must be a finite number when given.`);
    }
    if (row.integrationPoint === undefined && row.extrapolated === undefined && row.nodalAverage === undefined) {
      throw new Error(`recovery.points[${index}] must record at least one of integrationPoint, extrapolated or nodalAverage.`);
    }
    let nodalAverageMaterials: string[] | undefined;
    if (row.nodalAverageMaterials !== undefined) {
      if (!Array.isArray(row.nodalAverageMaterials) || row.nodalAverageMaterials.length < 1) throw new Error(`recovery.points[${index}].nodalAverageMaterials must be a non-empty array of material names when given.`);
      nodalAverageMaterials = [...new Set(row.nodalAverageMaterials.map((itemMaterial, matIndex) =>
        nonEmpty(itemMaterial, `recovery.points[${index}].nodalAverageMaterials[${matIndex}]`, 120)
      ))];
    }
    return {
      id, ...(location ? { location } : {}), ...(region ? { region } : {}), ...(material ? { material } : {}),
      ...(row.integrationPoint !== undefined ? { integrationPoint: row.integrationPoint as number } : {}),
      ...(row.extrapolated !== undefined ? { extrapolated: row.extrapolated as number } : {}),
      ...(row.nodalAverage !== undefined ? { nodalAverage: row.nodalAverage as number } : {}),
      ...(nodalAverageMaterials ? { nodalAverageMaterials } : {}),
    };
  });
}

interface PointInternal {
  input: StressRecoveryPointInput;
  id: string;
  material: string;
  mixedNodalAverage: boolean;
  result: StressRecoveryPointResult;
}

function maximumRecord(entries: Array<{ pointId: string; value: number; location?: [number, number, number]; region?: string; material: string }>, method?: RecoveryMethod): RecoveryMaximumRecord {
  if (!entries.length) {
    return method
      ? { method, convention: methodLabel(method), available: false, value: null }
      : { convention: "none", available: false, value: null };
  }
  let best = entries[0];
  for (const entry of entries) if (entry.value > best.value) best = entry;
  return {
    ...(method ? { method } : {}),
    convention: method ? methodLabel(method) : "none",
    available: true, value: round(best.value), pointId: best.pointId,
    ...(best.location ? { location: best.location } : {}),
    ...(best.region ? { region: best.region } : {}),
    material: best.material,
  };
}

function pairStats(points: PointInternal[], first: RecoveryMethod, second: RecoveryMethod, includeNodalAverage: boolean): RecoveryPairComparison {
  const diffs: number[] = [];
  const rels: Array<{ value: number; pointId: string }> = [];
  for (const point of points) {
    if (!includeNodalAverage && (first === "nodalAverage" || second === "nodalAverage") && point.mixedNodalAverage) continue;
    const a = point.input[first];
    const b = point.input[second];
    if (a === undefined || b === undefined) continue;
    const difference = b - a;
    diffs.push(difference);
    const denominator = Math.max(Math.abs(a), Math.abs(b));
    if (denominator > 1e-12 * Math.max(1, Math.abs(a), Math.abs(b))) {
      rels.push({ value: (Math.abs(difference) / denominator) * 100, pointId: point.id });
    }
  }
  if (!diffs.length) {
    return { pair: `${second} - ${first}`, count: 0, meanDifference: null, rmsDifference: null, maxAbsoluteDifference: null, maxRelativeDifferencePercent: null, relativeReason: "No points record both methods." };
  }
  const mean = diffs.reduce((sum, value) => sum + value, 0) / diffs.length;
  const rms = Math.sqrt(diffs.reduce((sum, value) => sum + value * value, 0) / diffs.length);
  const maxAbs = Math.max(...diffs.map(value => Math.abs(value)));
  const maxRel = rels.length ? rels.reduce((best, entry) => entry.value > best.value ? entry : best) : null;
  return {
    pair: `${second} - ${first}`, count: diffs.length,
    meanDifference: round(mean), rmsDifference: round(rms), maxAbsoluteDifference: round(maxAbs),
    maxRelativeDifferencePercent: maxRel ? round(maxRel.value) : null,
    ...(maxRel ? { maxRelativePointId: maxRel.pointId } : { relativeReason: "All paired differences have a near-zero denominator; relative difference is undefined." }),
  };
}

function auditRecoverySection(raw: NonNullable<StressRecoveryOptions["recovery"]>): RecoveryAudit {
  if (!raw.points || !Array.isArray(raw.points)) throw new Error("recovery.points must be an array.");
  const pointsInput = parseRecoveryPoints(raw.points);
  let tolerancePercent: number | null = null;
  if (raw.recoveryTolerancePercent !== undefined) {
    if (!nonNegative(raw.recoveryTolerancePercent)) throw new Error("recovery.recoveryTolerancePercent must be a non-negative finite number when given.");
    tolerancePercent = raw.recoveryTolerancePercent;
  }
  const internal: PointInternal[] = pointsInput.map(input => {
    const id = input.id!;
    const material = input.material ?? "unspecified";
    const nodalAverageMaterials = input.nodalAverageMaterials ?? (input.material ? [input.material] : []);
    const mixedNodalAverage = input.nodalAverage !== undefined && nodalAverageMaterials.length > 1;
    const effectiveValues: Array<{ method: RecoveryMethod; value: number }> = [];
    for (const method of METHODS) {
      const value = input[method];
      if (value === undefined) continue;
      if (method === "nodalAverage" && mixedNodalAverage) continue;
      effectiveValues.push({ method, value });
    }
    const spread = effectiveValues.length >= 2 ? round(Math.max(...effectiveValues.map(entry => entry.value)) - Math.min(...effectiveValues.map(entry => entry.value))) : null;
    const differences: number[] = [];
    for (let i = 0; i < effectiveValues.length; i++) for (let j = i + 1; j < effectiveValues.length; j++) {
      differences.push(Math.abs(effectiveValues[i].value - effectiveValues[j].value));
    }
    const maxDifference = differences.length ? round(Math.max(...differences)) : null;
    let maxRelativeDifferencePercent: number | null = null;
    let maxRelativeReason: string | undefined;
    if (differences.length) {
      const maxAbsValue = Math.max(...effectiveValues.map(entry => Math.abs(entry.value)));
      if (maxAbsValue > 1e-12 * Math.max(1, maxAbsValue)) maxRelativeDifferencePercent = round((Math.max(...differences) / maxAbsValue) * 100);
      else maxRelativeReason = "All recorded method values are near zero; relative method difference is undefined.";
    }
    const toleranceExceeded = tolerancePercent === null || maxRelativeDifferencePercent === null ? null : maxRelativeDifferencePercent > tolerancePercent;
    const reason = mixedNodalAverage
      ? `Nodal average mixes materials (${nodalAverageMaterials.join(", ")}); excluded from nodalAverage statistics/comparisons to preserve the material discontinuity.`
      : maxRelativeReason;
    const result: StressRecoveryPointResult = {
      id, location: input.location ?? null,
      ...(input.region ? { region: input.region } : {}),
      material,
      methods: {
        integrationPoint: input.integrationPoint ?? null,
        extrapolated: input.extrapolated ?? null,
        nodalAverage: input.nodalAverage ?? null,
      },
      spread, maxDifference, maxRelativeDifferencePercent,
      ...(maxRelativeReason ? { maxRelativeReason } : {}),
      discontinuityMixed: mixedNodalAverage,
      nodalAverageMaterials,
      toleranceExceeded,
      ...(reason ? { reason } : {}),
    };
    return { input, id, material, mixedNodalAverage, result };
  });

  const materials = [...new Set(internal.map(point => point.material))].sort();
  const groups: RecoveryMaterialGroup[] = materials.map(material => {
    const groupPoints = internal.filter(point => point.material === material);
    const methodStats = METHODS.map(method => {
      const entries = groupPoints.filter(point => !(method === "nodalAverage" && point.mixedNodalAverage) && point.input[method] !== undefined)
        .map(point => ({
          pointId: point.id, value: point.input[method]!,
          ...(point.input.location ? { location: point.input.location } : {}),
          ...(point.input.region ? { region: point.input.region } : {}),
          material,
        }));
      const values = entries.map(entry => entry.value);
      return {
        method, count: entries.length,
        min: values.length ? round(Math.min(...values)) : null,
        max: values.length ? round(Math.max(...values)) : null,
        mean: values.length ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : null,
        maxPoint: entries.length ? (() => {
          const record = maximumRecord(entries, method);
          const { method: _method, ...point } = record;
          return point;
        })() : null,
      };
    });
    const comparisons = [
      pairStats(groupPoints, "integrationPoint", "extrapolated", true),
      pairStats(groupPoints, "integrationPoint", "nodalAverage", false),
      pairStats(groupPoints, "extrapolated", "nodalAverage", false),
    ];
    return { material, pointCount: groupPoints.length, methods: methodStats, comparisons };
  });

  const maximumByMethod = METHODS.map(method => {
    const entries = internal.filter(point => !(method === "nodalAverage" && point.mixedNodalAverage) && point.input[method] !== undefined)
      .map(point => ({
        pointId: point.id, value: point.input[method]!,
        ...(point.input.location ? { location: point.input.location } : {}),
        ...(point.input.region ? { region: point.input.region } : {}),
        material: point.material,
      }));
    return maximumRecord(entries, method);
  });
  const globalEntries = maximumByMethod.filter(record => record.available && record.value !== null && record.pointId !== undefined)
    .map(record => ({
      pointId: record.pointId!, value: record.value!, method: record.method!,
      ...(record.location ? { location: record.location } : {}),
      ...(record.region ? { region: record.region } : {}),
      material: record.material ?? "unspecified",
    }));
  let globalMaximum: RecoveryMaximumRecord | null = null;
  for (const entry of globalEntries) {
    if (!globalMaximum || globalMaximum.value === null || entry.value > globalMaximum.value) {
      globalMaximum = {
        method: entry.method, convention: methodLabel(entry.method), available: true, value: round(entry.value),
        pointId: entry.pointId, ...(entry.location ? { location: entry.location } : {}),
        ...(entry.region ? { region: entry.region } : {}), material: entry.material,
      };
    }
  }

  const discontinuityViolations: RecoveryDiscontinuityViolation[] = internal.filter(point => point.mixedNodalAverage).map(point => ({
    pointId: point.id, material: point.material,
    ...(point.input.region ? { region: point.input.region } : {}),
    nodalAverage: point.input.nodalAverage ?? null,
    materials: point.input.nodalAverageMaterials!,
    reason: `Nodal average mixes ${point.input.nodalAverageMaterials!.join(", ")}; preserve material discontinuities by averaging within one material only.`,
  }));
  const exceededPoints = internal.filter(point => point.result.toleranceExceeded === true).map(point => point.id);
  const findings: string[] = [];
  if (materials.length > 1) findings.push(`Multiple materials are present (${materials.join(", ")}); recovery statistics are stratified by material and are not averaged across material discontinuities.`);
  for (const violation of discontinuityViolations) findings.push(`Discontinuity violation at point "${violation.pointId}": ${violation.reason}`);
  if (tolerancePercent !== null && exceededPoints.length) {
    findings.push(`${exceededPoints.length} point(s) exceed the recovery tolerance ${tolerancePercent}% between methods (${exceededPoints.slice(0, 10).join(", ")}${exceededPoints.length > 10 ? ", ..." : ""}).`);
  }
  return {
    pointCount: internal.length,
    tolerancePercent,
    points: internal.map(point => point.result),
    groups,
    maximumByMethod,
    globalMaximum,
    discontinuityViolations,
    toleranceExceededCount: exceededPoints.length,
    mixedMaterials: materials.length > 1,
    findings,
  };
}

function parsePathStudy(raw: NonNullable<StressRecoveryOptions["pathStudy"]>): StressRecoveryPathAudit {
  if (!raw.geometry || typeof raw.geometry !== "object" || Array.isArray(raw.geometry)) throw new Error("pathStudy.geometry must be an object {kind, note?}.");
  const geo = raw.geometry as unknown as Record<string, unknown>;
  if (geo.kind !== "circular-hole" && geo.kind !== "reentrant-corner" && geo.kind !== "other") throw new Error("pathStudy.geometry.kind must be circular-hole, reentrant-corner or other.");
  const geometry: { kind: GeometryKind; note?: string } = {
    kind: geo.kind as GeometryKind,
    ...(geo.note !== undefined ? { note: nonEmpty(geo.note, "pathStudy.geometry.note", 300) } : {}),
  };
  if (!positive(raw.distanceFromConcentration)) throw new Error("pathStudy.distanceFromConcentration must be a positive finite number.");
  if (!Array.isArray(raw.levels) || raw.levels.length < 2) throw new Error("pathStudy.levels needs at least two refinement levels.");
  if (raw.levels.length > 100) throw new Error("pathStudy.levels is limited to 100 entries.");
  const seen = new Set<string>();
  const parsedLevels = raw.levels.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`pathStudy.levels[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    const id = nonEmpty(row.id, `pathStudy.levels[${index}].id`, 120);
    if (seen.has(id)) throw new Error(`Duplicate pathStudy level id "${id}".`);
    seen.add(id);
    if (!positive(row.meshSize)) throw new Error(`pathStudy.levels[${index}].meshSize must be a positive finite number.`);
    if (!finite(row.peakStress)) throw new Error(`pathStudy.levels[${index}].peakStress must be a finite number.`);
    if (!finite(row.remoteStress) || row.remoteStress === 0) throw new Error(`pathStudy.levels[${index}].remoteStress must be a non-zero finite number.`);
    if (row.pathStress !== undefined && row.pathStress !== null && !finite(row.pathStress)) throw new Error(`pathStudy.levels[${index}].pathStress must be a finite number or null when given.`);
    const parseConv = (value: unknown, name: string): RecoveryConvention => {
      if (value === undefined) return "unspecified";
      if (!CONVENTIONS.includes(value as RecoveryConvention)) throw new Error(`${name} must be one of ${CONVENTIONS.join(", ")}.`);
      return value as RecoveryConvention;
    };
    return {
      id, meshSize: row.meshSize as number,
      peakStress: row.peakStress as number, remoteStress: row.remoteStress as number,
      pathStress: row.pathStress === undefined || row.pathStress === null ? null : row.pathStress as number,
      peakConvention: parseConv(row.peakConvention, `pathStudy.levels[${index}].peakConvention`),
      pathConvention: parseConv(row.pathConvention, `pathStudy.levels[${index}].pathConvention`),
    };
  });
  const rawAny = raw as unknown as Record<string, unknown>;
  for (const key of ["remoteStabilizationTolerancePercent", "peakGrowthTolerancePercent", "pathConvergenceTolerancePercent"] as const) {
    const value = rawAny[key];
    if (value !== undefined && !nonNegative(value)) throw new Error(`pathStudy.${key} must be a non-negative finite number when given.`);
  }
  const remoteTol = raw.remoteStabilizationTolerancePercent ?? 1;
  const peakTol = raw.peakGrowthTolerancePercent ?? 5;
  const pathTol = raw.pathConvergenceTolerancePercent ?? 2;
  let referenceKt: number | null = null;
  let referenceTolerance = 10;
  if (raw.referenceStressConcentrationFactor !== undefined) {
    if (!positive(raw.referenceStressConcentrationFactor)) throw new Error("pathStudy.referenceStressConcentrationFactor must be a positive finite number.");
    referenceKt = raw.referenceStressConcentrationFactor;
  }
  if (raw.referenceKtTolerancePercent !== undefined) {
    if (!nonNegative(raw.referenceKtTolerancePercent)) throw new Error("pathStudy.referenceKtTolerancePercent must be a non-negative finite number.");
    referenceTolerance = raw.referenceKtTolerancePercent;
  }

  // Finest level first (ascending meshSize).
  parsedLevels.sort((a, b) => a.meshSize - b.meshSize);
  const levels: PathLevelResult[] = parsedLevels.map(level => ({
    id: level.id, meshSize: level.meshSize,
    peakStress: round(level.peakStress), remoteStress: round(level.remoteStress),
    stressConcentrationFactor: round(level.peakStress / level.remoteStress),
    pathStress: level.pathStress === null ? null : round(level.pathStress),
    peakConvention: level.peakConvention, pathConvention: level.pathConvention,
    pathAvailable: level.pathStress !== null,
    ...(level.pathStress === null ? { pathUnavailableReason: "pathStress was not recorded for this level." } : {}),
  }));
  const coarseToFine = [...levels].reverse();
  const peakValues = coarseToFine.map(level => level.peakStress);
  const remoteValues = coarseToFine.map(level => level.remoteStress);
  const reportedMaxLevel = levels.reduce((best, level) => level.peakStress > best.peakStress ? level : best, levels[0]);
  const reportedMaximum = {
    levelId: reportedMaxLevel.id, value: reportedMaxLevel.peakStress,
    meshSize: reportedMaxLevel.meshSize, convention: reportedMaxLevel.peakConvention,
  };

  const remoteMeanAbs = Math.abs(remoteValues.reduce((sum, value) => sum + value, 0) / remoteValues.length);
  const remoteRange = Math.max(...remoteValues) - Math.min(...remoteValues);
  let remoteVariation: number | null = null;
  let remoteReason: string | undefined;
  if (remoteMeanAbs <= 1e-12 * Math.max(1, ...remoteValues.map(value => Math.abs(value)))) remoteReason = "Mean remote stress is near zero; relative variation is undefined.";
  else remoteVariation = (remoteRange / remoteMeanAbs) * 100;
  const remoteStabilized = remoteVariation === null ? null : remoteVariation <= remoteTol;

  let monotonicIncreasing = true;
  for (let i = 1; i < peakValues.length; i++) {
    if (!(peakValues[i] > peakValues[i - 1])) monotonicIncreasing = false;
  }
  const finestGrowth = peakValues.length >= 2
    ? (() => {
      const finest = peakValues[peakValues.length - 1];
      const previous = peakValues[peakValues.length - 2];
      return previous === 0 ? null : ((finest - previous) / Math.abs(previous)) * 100;
    })()
    : null;
  const overallGrowth = peakValues.length >= 2 && peakValues[0] !== 0
    ? ((peakValues[peakValues.length - 1] - peakValues[0]) / Math.abs(peakValues[0])) * 100
    : null;
  const growthExceedsTolerance = finestGrowth === null ? null : finestGrowth > peakTol;
  const peakGrowing = monotonicIncreasing && growthExceedsTolerance === true;
  const growingPeakFlagged = remoteStabilized === true && peakGrowing;
  let peakReason: string | undefined;
  if (remoteStabilized !== true) {
    peakReason = remoteVariation === null ? remoteReason : `Remote stress varies by ${round(remoteVariation)}% across refinements (stabilization tolerance ${remoteTol}%); peak growth is not flagged as a singularity because the remote stress has not stabilized.`;
  } else if (finestGrowth === null) peakReason = "Previous peak stress is zero; finest relative growth is undefined.";
  else if (!monotonicIncreasing) peakReason = "Peak stress is not monotonically increasing as the mesh is refined.";
  else if (!growthExceedsTolerance) peakReason = `Finest peak growth ${round(finestGrowth)}% is within tolerance ${peakTol}%; the peak is treated as converging.`;

  const pathEntries = coarseToFine.map(level => ({ id: level.id, value: level.pathStress }));
  const missingPath = levels.filter(level => level.pathStress === null).map(level => level.id);
  const pathAvailable = missingPath.length === 0;
  let pathValues: number[] | null = null;
  let pathMean: number | null = null;
  let pathSpread: number | null = null;
  let pathFinestChange: number | null = null;
  let pathConverged: boolean | null = null;
  let pathReason: string | undefined;
  if (!pathAvailable) {
    pathReason = `Path stress is missing at level(s) ${missingPath.join(", ")}; path convergence cannot be assessed.`;
  } else {
    pathValues = pathEntries.map(entry => entry.value as number);
    const mean = pathValues.reduce((sum, value) => sum + value, 0) / pathValues.length;
    pathMean = round(mean);
    const nearZero = Math.abs(mean) <= 1e-12 * Math.max(1, ...pathValues.map(value => Math.abs(value)));
    if (nearZero) {
      pathReason = "Mean path stress is near zero; relative spread is undefined.";
    } else {
      pathSpread = round(((Math.max(...pathValues) - Math.min(...pathValues)) / Math.abs(mean)) * 100);
      const finest = pathValues[pathValues.length - 1], previous = pathValues[pathValues.length - 2];
      if (previous === 0) pathReason = "Previous path stress is zero; finest relative change is undefined.";
      else {
        pathFinestChange = round(((finest - previous) / Math.abs(previous)) * 100);
        pathConverged = Math.abs(pathFinestChange) <= pathTol;
      }
    }
  }
  let referenceComparison: StressRecoveryPathAudit["referenceComparison"] = null;
  if (referenceKt !== null) {
    const finestKt = levels[0].stressConcentrationFactor;
    const relativeError = (Math.abs(finestKt - referenceKt) / Math.abs(referenceKt)) * 100;
    referenceComparison = {
      referenceKt, finestKt,
      relativeErrorPercent: round(relativeError),
      tolerancePercent: referenceTolerance,
      consistent: relativeError <= referenceTolerance,
    };
  }

  let singularityAssessment: StressRecoveryPathAudit["singularityAssessment"];
  let singularityLikely: boolean | null;
  if (growingPeakFlagged) {
    if (geometry.kind === "reentrant-corner") {
      singularityAssessment = "consistent-with-singularity";
      singularityLikely = true;
    } else if (geometry.kind === "circular-hole") {
      singularityAssessment = "unexpected-growth-for-smooth-geometry";
      singularityLikely = false;
    } else {
      singularityAssessment = "inconclusive";
      singularityLikely = null;
    }
  } else if (geometry.kind === "circular-hole" && remoteStabilized === true && peakGrowing === false) {
    singularityAssessment = "consistent-with-finite-concentration";
    singularityLikely = false;
  } else if (geometry.kind === "reentrant-corner" && remoteStabilized === true && peakGrowing === false) {
    singularityAssessment = "inconclusive";
    singularityLikely = null;
  } else {
    singularityAssessment = "inconclusive";
    singularityLikely = null;
  }

  const findings: string[] = [];
  const peakConventions = [...new Set(levels.map(level => level.peakConvention).filter(convention => convention !== "unspecified"))];
  if (peakConventions.length > 1) findings.push(`Peak recovery conventions differ across refinement levels (${peakConventions.join(", ")}); compare like-for-like conventions before attributing growth to a singularity.`);
  if (remoteStabilized === false) findings.push(`Remote stress varies by ${remoteVariation === null ? "an undefined relative amount" : `${round(remoteVariation)}%`} across refinements (stabilization tolerance ${remoteTol}%); the remote stress has not stabilized.`);
  if (peakGrowing && growingPeakFlagged) {
    if (geometry.kind === "reentrant-corner") {
      findings.push(`Peak stress grows by ${round(finestGrowth!)}% on the finest refinement while remote stress is stable within ${remoteTol}%: sharp re-entrant-corner behavior is consistent with a stress singularity; the peak is mesh-sensitive and is not a converged design value.`);
    } else if (geometry.kind === "circular-hole") {
      findings.push(`Circular-hole peak stress grows by ${round(finestGrowth!)}% on the finest refinement while remote stress is stable; a smooth circular hole should converge to a finite concentration (e.g. Kt≈3 for an infinite plate), so inspect local mesh/recovery convention and path placement before treating growth as physical.`);
    } else {
      findings.push(`Peak stress grows by ${round(finestGrowth!)}% on the finest refinement while remote stress is stable; the peak may be mesh-sensitive or singular.`);
    }
  }
  if (referenceComparison && !referenceComparison.consistent) {
    findings.push(`Finest stress concentration factor ${referenceComparison.finestKt} differs from reference ${referenceComparison.referenceKt} by ${referenceComparison.relativeErrorPercent}% (tolerance ${referenceComparison.tolerancePercent}%).`);
  }
  if (!pathAvailable) findings.push(pathReason!);
  else if (pathConverged === false) findings.push(`Path stress at ${raw.distanceFromConcentration} units from the concentration changes by ${pathFinestChange}% on the finest refinement (tolerance ${pathTol}%); placement may be too close to the concentration or the solution is not converged.`);
  else if (pathConverged === null && pathReason) findings.push(pathReason);

  return {
    geometry,
    distanceFromConcentration: raw.distanceFromConcentration,
    tolerances: { remoteStabilizationPercent: remoteTol, peakGrowthPercent: peakTol, pathConvergencePercent: pathTol },
    levels,
    reportedMaximum,
    remoteStress: {
      valuesCoarseToFine: coarseToFine.map(level => level.remoteStress),
      relativeVariationPercent: remoteVariation === null ? null : round(remoteVariation),
      stabilized: remoteStabilized,
      tolerancePercent: remoteTol,
      ...(remoteReason ? { reason: remoteReason } : {}),
    },
    peakStress: {
      valuesCoarseToFine: coarseToFine.map(level => level.peakStress),
      monotonicIncreasing,
      finestRelativeGrowthPercent: finestGrowth === null ? null : round(finestGrowth),
      overallGrowthPercent: overallGrowth === null ? null : round(overallGrowth),
      growthExceedsTolerance,
      peakGrowing,
      growingPeakFlagged,
      tolerancePercent: peakTol,
      ...(peakReason ? { reason: peakReason } : {}),
    },
    pathStress: {
      available: pathAvailable,
      valuesCoarseToFine: pathValues ? pathValues.map(round) : null,
      missingLevelIds: missingPath,
      mean: pathMean,
      relativeSpreadPercent: pathSpread,
      finestRelativeChangePercent: pathFinestChange,
      converged: pathConverged,
      tolerancePercent: pathTol,
      ...(pathReason ? { reason: pathReason } : {}),
    },
    referenceComparison,
    singularityAssessment,
    singularityLikely,
    findings: [...new Set(findings)],
  };
}

export function auditStressRecovery(options: StressRecoveryOptions): StressRecoveryReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Stress recovery arguments must be an object.");
  if (!options.recovery && !options.pathStudy) throw new Error("Provide recovery points and/or a pathStudy.");
  const quantity = options.quantity === undefined ? undefined : nonEmpty(options.quantity, "quantity", 160);
  const unit = options.unit === undefined ? undefined : nonEmpty(options.unit, "unit", 40);
  const recovery = options.recovery ? auditRecoverySection(options.recovery) : undefined;
  const pathStudy = options.pathStudy ? parsePathStudy(options.pathStudy) : undefined;
  const findings = [...new Set([...(recovery?.findings ?? []), ...(pathStudy?.findings ?? [])])];
  return {
    version: 1,
    ...(quantity ? { quantity } : {}),
    ...(unit ? { unit } : {}),
    ...(recovery ? { recovery } : {}),
    ...(pathStudy ? { pathStudy } : {}),
    findings,
    formula: "Recovery comparison at a point: spread = max(method values) - min(method values); maxDifference is the largest absolute pairwise difference between recorded integrationPoint/extrapolated/nodalAverage values (a mixed-material nodal average is excluded); relative difference = 100 × |difference| / max(|a|, |b|) (near-zero denominator undefined); pair differences are second - first. Material statistics are stratified by material and never averaged across materials. Path study: Kt = peakStress / remoteStress; remote relative variation = 100 × (max - min) / |mean|; finest peak growth = 100 × (peak_finest - peak_previous) / |peak_previous|; path relative spread = 100 × (max - min) / |mean| and finest path change uses the same relative step; a growing peak is flagged only when remoteVariation <= remoteStabilizationPercent, peakStress is monotonically increasing and finestGrowth > peakGrowthPercent.",
    assumptions: [
      "Point values are explicit stress samples in one consistent unit (reported as quantity/unit labels only, never converted); integrationPoint, extrapolated and nodalAverage represent the same physical location/region/material when compared.",
      "A nodal average crosses a material discontinuity when nodalAverageMaterials lists more than one material; such values are retained on the point result but flagged as violations and excluded from nodalAverage statistics/comparisons so each material's recovery is preserved.",
      "Path-study levels are sorted finest-first by meshSize (trend values are listed coarse-to-fine); peakStress and remoteStress are supplied for each level and all distanceFromConcentration values share the declared fixed path distance.",
      "Remote stress is considered stabilized when its relative variation across levels is at or below remoteStabilizationTolerancePercent (default 1%); a growing peak is flagged only when the peak is monotonically increasing with refinement and the finest relative growth exceeds peakGrowthTolerancePercent (default 5%) while remote stress is stabilized.",
      "A circular hole is expected to converge to a finite stress concentration (e.g. Kt≈3 for an infinite plate in a broad plate), whereas a sharp re-entrant corner is consistent with a singular/mesh-sensitive peak; the singularityAssessment contrasts these expectations and is not a proof independent of geometry and loading.",
      "Path stress at a fixed distance from a concentration is expected to converge even when the peak grows; convergence uses the finest relative change against pathConvergenceTolerancePercent (default 2%) and requires every level to record pathStress. Missing path values withhold convergence with the missing level ids.",
      "A supplied referenceStressConcentrationFactor is compared only with the finest level's Kt using referenceKtTolerancePercent (default 10%), and recovery conventions recorded per level are carried into reportedMaximum and used to flag mixed-convention comparisons.",
    ],
    exclusions: [
      "No solver field, finite-element interpolation, superconvergent patch recovery, material interface geometry or mesh is read or computed; all point and path values are caller-supplied numbers and recovery conventions/evidence are labels.",
      "No extrapolation from a crack/corner singularity, no Richardson extrapolation of peak or path stress, no path re-placement, and no statistical confidence interval is computed.",
      "Material discontinuity preservation relies on nodalAverageMaterials (or a single declared material); points without that evidence are treated as single-material and the tool cannot detect an undeclared mixed average.",
      "The path study contrasts expected circular-hole/re-entrant-corner behavior but does not prove a singularity from the peak trend alone; a converged circular-hole peak, remote stress stability and path convergence are checks under the supplied sampling, not a validation of the stress solution or design safety.",
      "The stress unit, quantity and recovery convention are not inferred or converted; peak maxima are reported under their recorded method names and mixed methods are flagged rather than silently unified.",
    ],
  };
}

export function stressRecoveryTool(): AppTool {
  return {
    name: "app__run_stress_recovery",
    description:
      "Read-only stress recovery comparison and singularity check over explicit samples. recovery: compares integrationPoint/extrapolated/nodalAverage values per point and per material (stratified groups preserve material discontinuities; nodal averages listing multiple nodalAverageMaterials are flagged violations and excluded from nodalAverage statistics), reports spreads and pairwise differences, maximum per method with its recovery convention and global maximum with convention, optional recoveryTolerancePercent exceedances. pathStudy: tracks peakStress/remoteStress (Kt) and fixed-distance pathStress across meshSize refinement levels sorted finest-first with per-level peak/path conventions, reports the reportedMaximum convention, remote stress variation/stabilization, monotonic peak growth and growingPeakFlagged only while remote stress is stable, contrasts circular-hole convergence against sharp re-entrant-corner singularity behavior (singularityAssessment/singularityLikely), checks pathStress convergence and optional reference Kt comparison. Returns findings, formula, assumptions and exclusions; never solves, reads or writes.",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        quantity: { type: "string", minLength: 1 },
        unit: { type: "string", minLength: 1 },
        recovery: {
          type: "object", additionalProperties: false, required: ["points"],
          properties: {
            recoveryTolerancePercent: { type: "number", minimum: 0 },
            points: {
              type: "array", minItems: 1, maxItems: 10000,
              items: {
                type: "object", additionalProperties: false,
                properties: {
                  id: { type: "string", minLength: 1 },
                  location: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                  region: { type: "string", minLength: 1 },
                  material: { type: "string", minLength: 1 },
                  integrationPoint: { type: "number" },
                  extrapolated: { type: "number" },
                  nodalAverage: { type: "number" },
                  nodalAverageMaterials: { type: "array", minItems: 1, items: { type: "string", minLength: 1 } },
                },
              },
            },
          },
        },
        pathStudy: {
          type: "object", additionalProperties: false, required: ["geometry", "distanceFromConcentration", "levels"],
          properties: {
            geometry: {
              type: "object", additionalProperties: false, required: ["kind"],
              properties: { kind: { type: "string", enum: ["circular-hole", "reentrant-corner", "other"] }, note: { type: "string" } },
            },
            distanceFromConcentration: { type: "number", exclusiveMinimum: 0 },
            remoteStabilizationTolerancePercent: { type: "number", minimum: 0 },
            peakGrowthTolerancePercent: { type: "number", minimum: 0 },
            pathConvergenceTolerancePercent: { type: "number", minimum: 0 },
            referenceStressConcentrationFactor: { type: "number", exclusiveMinimum: 0 },
            referenceKtTolerancePercent: { type: "number", minimum: 0 },
            levels: {
              type: "array", minItems: 2, maxItems: 100,
              items: {
                type: "object", additionalProperties: false, required: ["id", "meshSize", "peakStress", "remoteStress"],
                properties: {
                  id: { type: "string", minLength: 1 },
                  meshSize: { type: "number", exclusiveMinimum: 0 },
                  peakStress: { type: "number" },
                  remoteStress: { type: "number" },
                  pathStress: { type: ["number", "null"] },
                  peakConvention: { type: "string", enum: CONVENTIONS },
                  pathConvention: { type: "string", enum: CONVENTIONS },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => auditStressRecovery(args as unknown as StressRecoveryOptions),
  };
}
