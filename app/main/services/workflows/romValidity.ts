/**
 * Reduced-order-model validity assessment (pure, Electron-free).
 *
 * Partitions full-order snapshots by parameter region and trajectory before
 * training, flags held-out leakage into the training declaration, compares
 * held-out field norms and peak responses, computes speedup including offline
 * cost with a break-even query count, and checks query parameters, loading
 * regimes and meshes against the trained envelope to recommend a confirmed
 * full-order fallback. Nothing is trained, solved or executed.
 */
import type { AppTool } from "../chat/appTools";

export interface RomSnapshotInput {
  id?: string;
  trajectoryId: string;
  region: string;
  parameters: Record<string, number>;
  fieldNorm: number;
  peakResponse: number;
  romFieldNorm?: number;
  romPeakResponse?: number;
  loadingRegime?: string;
  meshId?: string;
}
export interface RomPartitionInput {
  holdoutTrajectories: string[];
  trainingTrajectories?: string[];
}
export interface RomQueryInput {
  id?: string;
  parameters: Record<string, number>;
  loadingRegime?: string;
  meshId?: string;
}
export interface RomCostInput {
  offlineSeconds: number;
  onlineSecondsPerQuery: number;
  fullOrderSecondsPerQuery: number;
  queryCount?: number;
}
export interface RomValidityOptions {
  snapshots: RomSnapshotInput[];
  partition: RomPartitionInput;
  queries?: RomQueryInput[];
  costs: RomCostInput;
  fieldNormTolerancePercent?: number;
  peakResponseTolerancePercent?: number;
}

interface ParsedSnapshot {
  id: string;
  trajectoryId: string;
  region: string;
  parameters: Record<string, number>;
  fieldNorm: number;
  peakResponse: number;
  romFieldNorm?: number;
  romPeakResponse?: number;
  loadingRegime?: string;
  meshId?: string;
}
interface ParsedQuery {
  id: string;
  parameters: Record<string, number>;
  loadingRegime: string | null;
  meshId: string | null;
}
type QueryMetadataCheck =
  | { status: "inside"; trained: string[]; query: string | null }
  | { status: "outside" | "missing" | "unavailable"; trained: string[]; query: string | null; reason: string }
  | { status: "not-recorded"; trained: string[]; query: null };

export interface RomPartitionResult {
  leakageFree: boolean;
  leakedTrajectories: string[];
  regions: Array<{
    region: string;
    trainingSnapshotCount: number;
    heldOutSnapshotCount: number;
    trajectories: Array<{
      trajectoryId: string;
      role: "training" | "holdout";
      snapshotCount: number;
      snapshotIds: string[];
    }>;
  }>;
  trainingSnapshotIds: string[];
  heldOutSnapshotIds: string[];
  trainingTrajectoryIds: string[];
  heldOutTrajectoryIds: string[];
  trainingSnapshotCount: number;
  heldOutSnapshotCount: number;
  trainingTrajectoryCount: number;
  heldOutTrajectoryCount: number;
}
export interface RomCoverageResult {
  trainingSnapshotCount: number;
  trainingTrajectoryIds: string[];
  trainingRegionIds: string[];
  parameterEnvelopes: Array<{ name: string; min: number; max: number; trainingSnapshotCount: number }>;
  loadingRegimes: string[];
  meshIds: string[];
}
export interface RomHeldOutRow {
  snapshotId: string;
  trajectoryId: string;
  region: string;
  fullOrder: { fieldNorm: number; peakResponse: number };
  fieldNorm: { rom: number | null; relativeErrorPercent: number | null; withinTolerance: boolean | null; reason?: string };
  peakResponse: { rom: number | null; relativeErrorPercent: number | null; withinTolerance: boolean | null; reason?: string };
  available: boolean;
}
export interface RomMetricSummary {
  available: boolean;
  reason?: string;
  comparedCount: number;
  missingCount: number;
  meanRelativeErrorPercent: number | null;
  maxRelativeErrorPercent: number | null;
  worstSnapshotId: string | null;
  tolerancePercent: number;
  allWithinTolerance: boolean | null;
}
export interface RomHeldOutResult {
  available: boolean;
  reason?: string;
  rowCount: number;
  rows: RomHeldOutRow[];
  fieldNorm: RomMetricSummary;
  peakResponse: RomMetricSummary;
}
export interface RomCostResult {
  offlineSeconds: number;
  onlineSecondsPerQuery: number;
  fullOrderSecondsPerQuery: number;
  queryCount: number;
  romTotalSeconds: number;
  fullOrderTotalSeconds: number;
  netSavingsSeconds: number;
  speedupIncludingOffline: number;
  onlineOnlySpeedup: number;
  breakEvenQueryCount: number | null;
  breakEvenReason?: string;
  breakEvenWithinPlannedQueries: boolean;
}
export interface RomQueryResult {
  id: string;
  parameters: Record<string, number>;
  loadingRegime: string | null;
  meshId: string | null;
  insideEnvelope: boolean;
  status: "in-envelope" | "out-of-envelope";
  checks: {
    parameters: {
      status: "inside" | "outside" | "unavailable";
      envelopes: Array<{ name: string; min: number | null; max: number | null; value: number | null; inside: boolean; reason?: string }>;
      missingParameters: string[];
      unknownParameters: string[];
      reason?: string;
    };
    loadingRegime: QueryMetadataCheck;
    mesh: QueryMetadataCheck;
  };
  outsideReasons: string[];
  recommendation: {
    action: "use-rom" | "full-order-fallback";
    reason: string;
    fullOrderFallback: {
      required: boolean;
      confirmed: boolean;
      kind: "full-order-solve" | null;
      suggestedTool: string | null;
      reason: string | null;
    };
  };
}
export interface RomValidityReport {
  version: 1;
  partition: RomPartitionResult;
  coverage: RomCoverageResult;
  heldOut: RomHeldOutResult;
  cost: RomCostResult;
  queries: RomQueryResult[];
  querySummary: {
    count: number;
    insideEnvelopeCount: number;
    outsideEnvelopeCount: number;
    fullOrderFallbackQueryIds: string[];
  };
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
  if (value === undefined) return null;
  return parseString(value, path, maxLength);
}
function parseParameterMap(raw: unknown, path: string): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be a non-empty object of finite numbers.`);
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length < 1) throw new Error(`${path} must contain at least one parameter.`);
  if (entries.length > 100) throw new Error(`${path} is limited to 100 parameters.`);
  const out: Record<string, number> = {};
  for (const [key, value] of entries) {
    if (!key.trim() || key.length > 120) throw new Error(`${path} has an invalid parameter name "${key}".`);
    if (!finite(value)) throw new Error(`${path}["${key}"] must be a finite number.`);
    out[key.trim()] = value;
  }
  return out;
}
function parseTrajectoryList(raw: unknown, path: string): string[] {
  if (!Array.isArray(raw)) throw new Error(`${path} must be an array of trajectory ids.`);
  if (raw.length > 5000) throw new Error(`${path} is limited to 5000 entries.`);
  const list = raw.map((item, index) => parseString(item, `${path}[${index}]`, 120));
  if (new Set(list).size !== list.length) throw new Error(`${path} repeats a trajectory id.`);
  return list;
}
function roundedParams(parameters: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(parameters).map(([key, value]) => [key, round(value)]));
}

function summarizeMetric(
  rows: RomHeldOutRow[],
  metric: "fieldNorm" | "peakResponse",
  tolerancePercent: number,
): RomMetricSummary {
  const label = metric === "fieldNorm" ? "field norm" : "peak response";
  if (rows.length === 0) {
    return {
      available: false, reason: `No held-out snapshots are available after partitioning; held-out ${label} comparison is unavailable.`,
      comparedCount: 0, missingCount: 0, meanRelativeErrorPercent: null, maxRelativeErrorPercent: null,
      worstSnapshotId: null, tolerancePercent, allWithinTolerance: null,
    };
  }
  const present = rows.filter(row => row[metric].rom !== null);
  const missingCount = rows.length - present.length;
  if (present.length === 0) {
    return {
      available: false, reason: `No held-out snapshot supplies a ${metric === "fieldNorm" ? "romFieldNorm" : "romPeakResponse"} prediction; held-out ${label} comparison is unavailable.`,
      comparedCount: 0, missingCount, meanRelativeErrorPercent: null, maxRelativeErrorPercent: null,
      worstSnapshotId: null, tolerancePercent, allWithinTolerance: null,
    };
  }
  const errors = present.map(row => row[metric].relativeErrorPercent as number);
  const mean = errors.reduce((sum, value) => sum + value, 0) / errors.length;
  let max = errors[0];
  let worst = present[0].snapshotId;
  for (let index = 1; index < errors.length; index++) {
    if (errors[index] > max) { max = errors[index]; worst = present[index].snapshotId; }
  }
  const allWithin = present.length === rows.length && present.every(row => row[metric].withinTolerance === true);
  return {
    available: true, comparedCount: present.length, missingCount,
    meanRelativeErrorPercent: round(mean), maxRelativeErrorPercent: round(max), worstSnapshotId: worst,
    tolerancePercent, allWithinTolerance: allWithin,
  };
}

function evaluateMetadataCheck(
  trained: string[],
  queryValue: string | null,
  metadataName: "loadingRegime" | "meshId",
  noTraining: boolean,
): QueryMetadataCheck {
  if (noTraining) {
    return {
      status: "unavailable", trained: [...trained], query: queryValue,
      reason: `No training snapshots are available; ${metadataName} coverage is unavailable.`,
    };
  }
  if (trained.length === 0) {
    if (queryValue === null) return { status: "not-recorded", trained: [], query: null };
    const what = metadataName === "loadingRegime" ? `loading regime "${queryValue}"` : `mesh "${queryValue}"`;
    return {
      status: "outside", trained: [], query: queryValue,
      reason: `Training snapshots do not record ${metadataName}; query ${what} is unverified.`,
    };
  }
  if (queryValue === null) {
    return {
      status: "missing", trained: [...trained], query: null,
      reason: `Query does not declare ${metadataName}; trained ${metadataName === "loadingRegime" ? "loading regime(s)" : "mesh(es)"}: ${trained.join(", ")}.`,
    };
  }
  if (trained.includes(queryValue)) return { status: "inside", trained: [...trained], query: queryValue };
  if (metadataName === "loadingRegime") {
    return {
      status: "outside", trained: [...trained], query: queryValue,
      reason: `Query loading regime "${queryValue}" was not sampled in training (trained: ${trained.join(", ")}).`,
    };
  }
  return {
    status: "outside", trained: [...trained], query: queryValue,
    reason: `Query mesh "${queryValue}" differs from training mesh(es): ${trained.join(", ")}.`,
  };
}

export function evaluateRomValidity(options: RomValidityOptions): RomValidityReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("ROM-validity arguments must be an object.");
  const fieldNormTolerance = options.fieldNormTolerancePercent === undefined ? 5 : options.fieldNormTolerancePercent;
  if (!nonNegative(fieldNormTolerance)) throw new Error("fieldNormTolerancePercent must be a non-negative finite number.");
  const peakResponseTolerance = options.peakResponseTolerancePercent === undefined ? 5 : options.peakResponseTolerancePercent;
  if (!nonNegative(peakResponseTolerance)) throw new Error("peakResponseTolerancePercent must be a non-negative finite number.");

  if (!Array.isArray(options.snapshots) || options.snapshots.length < 1) throw new Error("snapshots needs at least one entry.");
  if (options.snapshots.length > 50000) throw new Error("snapshots is limited to 50000 entries.");
  const snapshotIds = new Set<string>();
  const snapshots: ParsedSnapshot[] = options.snapshots.map((raw, index) => {
    const path = `snapshots[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseOptionalString(record.id, `${path}.id`, 80) ?? `snapshot-${index + 1}`;
    if (snapshotIds.has(id)) throw new Error(`Duplicate snapshot id "${id}".`);
    snapshotIds.add(id);
    const trajectoryId = parseString(record.trajectoryId, `${path}.trajectoryId`, 120);
    const region = parseString(record.region, `${path}.region`, 120);
    const parameters = parseParameterMap(record.parameters, `${path}.parameters`);
    if (!positive(record.fieldNorm)) throw new Error(`${path}.fieldNorm must be a positive finite number.`);
    if (!positive(record.peakResponse)) throw new Error(`${path}.peakResponse must be a positive finite number.`);
    const out: ParsedSnapshot = {
      id, trajectoryId, region, parameters,
      fieldNorm: record.fieldNorm as number, peakResponse: record.peakResponse as number,
    };
    if (record.romFieldNorm !== undefined) {
      if (!positive(record.romFieldNorm)) throw new Error(`${path}.romFieldNorm must be a positive finite number when given.`);
      out.romFieldNorm = record.romFieldNorm as number;
    }
    if (record.romPeakResponse !== undefined) {
      if (!positive(record.romPeakResponse)) throw new Error(`${path}.romPeakResponse must be a positive finite number when given.`);
      out.romPeakResponse = record.romPeakResponse as number;
    }
    if (record.loadingRegime !== undefined) out.loadingRegime = parseString(record.loadingRegime, `${path}.loadingRegime`, 120);
    if (record.meshId !== undefined) out.meshId = parseString(record.meshId, `${path}.meshId`, 120);
    return out;
  });

  if (!options.partition || typeof options.partition !== "object" || Array.isArray(options.partition)) throw new Error("partition must be an object.");
  const partitionRecord = options.partition as unknown as Record<string, unknown>;
  const holdoutTrajectories = parseTrajectoryList(partitionRecord.holdoutTrajectories, "partition.holdoutTrajectories");
  const trainingTrajectories = partitionRecord.trainingTrajectories === undefined
    ? null
    : parseTrajectoryList(partitionRecord.trainingTrajectories, "partition.trainingTrajectories");
  const allSnapshotTrajectories = new Set(snapshots.map(snapshot => snapshot.trajectoryId));
  for (const trajectoryId of holdoutTrajectories) {
    if (!allSnapshotTrajectories.has(trajectoryId)) throw new Error(`partition.holdoutTrajectories references unknown trajectory "${trajectoryId}".`);
  }
  if (trainingTrajectories !== null) {
    for (const trajectoryId of trainingTrajectories) {
      if (!allSnapshotTrajectories.has(trajectoryId)) throw new Error(`partition.trainingTrajectories references unknown trajectory "${trajectoryId}".`);
    }
  }
  const holdoutSet = new Set(holdoutTrajectories);
  const trainingSet = trainingTrajectories === null ? null : new Set(trainingTrajectories);
  for (const snapshot of snapshots) {
    if (holdoutSet.has(snapshot.trajectoryId)) continue;
    if (trainingSet !== null && !trainingSet.has(snapshot.trajectoryId)) {
      throw new Error(`Snapshot trajectory "${snapshot.trajectoryId}" is not listed in partition.trainingTrajectories or holdoutTrajectories.`);
    }
  }
  const leakedTrajectories = [...new Set(holdoutTrajectories.filter(id => trainingSet !== null && trainingSet.has(id)))].sort();
  const leakageFree = leakedTrajectories.length === 0;
  const roleOf = (snapshot: ParsedSnapshot): "training" | "holdout" => holdoutSet.has(snapshot.trajectoryId) ? "holdout" : "training";

  const regionMap = new Map<string, Map<string, { role: "training" | "holdout"; snapshotIds: string[] }>>();
  for (const snapshot of snapshots) {
    const role = roleOf(snapshot);
    if (!regionMap.has(snapshot.region)) regionMap.set(snapshot.region, new Map());
    const trajectories = regionMap.get(snapshot.region) as Map<string, { role: "training" | "holdout"; snapshotIds: string[] }>;
    if (!trajectories.has(snapshot.trajectoryId)) trajectories.set(snapshot.trajectoryId, { role, snapshotIds: [] });
    (trajectories.get(snapshot.trajectoryId) as { role: "training" | "holdout"; snapshotIds: string[] }).snapshotIds.push(snapshot.id);
  }
  const partitionRegions: RomPartitionResult["regions"] = [...regionMap.keys()].sort().map(region => {
    const trajectories = [...(regionMap.get(region) as Map<string, { role: "training" | "holdout"; snapshotIds: string[] }>).entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([trajectoryId, info]) => ({
        trajectoryId, role: info.role, snapshotCount: info.snapshotIds.length, snapshotIds: info.snapshotIds,
      }));
    return {
      region,
      trainingSnapshotCount: trajectories.filter(item => item.role === "training").reduce((sum, item) => sum + item.snapshotCount, 0),
      heldOutSnapshotCount: trajectories.filter(item => item.role === "holdout").reduce((sum, item) => sum + item.snapshotCount, 0),
      trajectories,
    };
  });
  const trainingSnapshots = snapshots.filter(snapshot => roleOf(snapshot) === "training");
  const heldOutSnapshots = snapshots.filter(snapshot => roleOf(snapshot) === "holdout");
  const trainingTrajectoryIds = [...new Set(trainingSnapshots.map(snapshot => snapshot.trajectoryId))].sort();
  const heldOutTrajectoryIds = [...new Set(heldOutSnapshots.map(snapshot => snapshot.trajectoryId))].sort();
  const partition: RomPartitionResult = {
    leakageFree, leakedTrajectories, regions: partitionRegions,
    trainingSnapshotIds: trainingSnapshots.map(snapshot => snapshot.id),
    heldOutSnapshotIds: heldOutSnapshots.map(snapshot => snapshot.id),
    trainingTrajectoryIds, heldOutTrajectoryIds,
    trainingSnapshotCount: trainingSnapshots.length, heldOutSnapshotCount: heldOutSnapshots.length,
    trainingTrajectoryCount: trainingTrajectoryIds.length, heldOutTrajectoryCount: heldOutTrajectoryIds.length,
  };

  // Training coverage envelopes.
  const parameterNames = [...new Set(trainingSnapshots.flatMap(snapshot => Object.keys(snapshot.parameters)))].sort();
  const parameterEnvelopeRaw = parameterNames.map(name => {
    const values = trainingSnapshots.filter(snapshot => name in snapshot.parameters).map(snapshot => snapshot.parameters[name]);
    return {
      name, min: Math.min(...values), max: Math.max(...values), trainingSnapshotCount: values.length,
    };
  });
  const parameterEnvelopes = parameterEnvelopeRaw.map(envelope => ({
    name: envelope.name, min: round(envelope.min), max: round(envelope.max), trainingSnapshotCount: envelope.trainingSnapshotCount,
  }));
  const trainingLoadingRegimes = [...new Set(trainingSnapshots.map(snapshot => snapshot.loadingRegime).filter((value): value is string => value !== undefined))].sort();
  const trainingMeshIds = [...new Set(trainingSnapshots.map(snapshot => snapshot.meshId).filter((value): value is string => value !== undefined))].sort();
  const coverage: RomCoverageResult = {
    trainingSnapshotCount: trainingSnapshots.length,
    trainingTrajectoryIds,
    trainingRegionIds: [...new Set(trainingSnapshots.map(snapshot => snapshot.region))].sort(),
    parameterEnvelopes,
    loadingRegimes: trainingLoadingRegimes,
    meshIds: trainingMeshIds,
  };

  // Held-out comparison.
  const heldOutRows: RomHeldOutRow[] = heldOutSnapshots.map(snapshot => {
    const buildMetric = (full: number, rom: number | undefined, key: string): RomHeldOutRow["fieldNorm"] => {
      if (rom === undefined) {
        const reason = `Held-out snapshot "${snapshot.id}" has no ${key} prediction.`;
        return { rom: null, relativeErrorPercent: null, withinTolerance: null, reason };
      }
      const error = (Math.abs(rom - full) / full) * 100;
      const tolerance = key === "romFieldNorm" ? fieldNormTolerance : peakResponseTolerance;
      const within = error <= tolerance;
      return {
        rom: round(rom), relativeErrorPercent: round(error), withinTolerance: within,
        ...(within ? {} : { reason: `Relative error ${round(error)}% exceeds tolerance ${tolerance}%.` }),
      };
    };
    const fieldNorm = buildMetric(snapshot.fieldNorm, snapshot.romFieldNorm, "romFieldNorm");
    const peakResponse = buildMetric(snapshot.peakResponse, snapshot.romPeakResponse, "romPeakResponse");
    return {
      snapshotId: snapshot.id, trajectoryId: snapshot.trajectoryId, region: snapshot.region,
      fullOrder: { fieldNorm: round(snapshot.fieldNorm), peakResponse: round(snapshot.peakResponse) },
      fieldNorm, peakResponse,
      available: fieldNorm.rom !== null && peakResponse.rom !== null,
    };
  });
  const heldOutFieldNorm = summarizeMetric(heldOutRows, "fieldNorm", fieldNormTolerance);
  const heldOutPeakResponse = summarizeMetric(heldOutRows, "peakResponse", peakResponseTolerance);
  const heldOutAvailable = heldOutRows.length > 0;
  const heldOut: RomHeldOutResult = {
    available: heldOutAvailable,
    ...(heldOutAvailable ? {} : { reason: "No held-out snapshots are available after partitioning; held-out comparison is unavailable." }),
    rowCount: heldOutRows.length, rows: heldOutRows, fieldNorm: heldOutFieldNorm, peakResponse: heldOutPeakResponse,
  };

  // Queries.
  const rawQueries = options.queries ?? [];
  if (!Array.isArray(rawQueries)) throw new Error("queries must be an array when given.");
  if (rawQueries.length > 1000) throw new Error("queries is limited to 1000 entries.");
  const queryIds = new Set<string>();
  const parsedQueries: ParsedQuery[] = rawQueries.map((raw, index) => {
    const path = `queries[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseOptionalString(record.id, `${path}.id`, 80) ?? `query-${index + 1}`;
    if (queryIds.has(id)) throw new Error(`Duplicate query id "${id}".`);
    queryIds.add(id);
    return {
      id, parameters: parseParameterMap(record.parameters, `${path}.parameters`),
      loadingRegime: parseOptionalString(record.loadingRegime, `${path}.loadingRegime`, 120),
      meshId: parseOptionalString(record.meshId, `${path}.meshId`, 120),
    };
  });

  // Cost model.
  if (!options.costs || typeof options.costs !== "object" || Array.isArray(options.costs)) throw new Error("costs must be an object.");
  const costRecord = options.costs as unknown as Record<string, unknown>;
  if (!nonNegative(costRecord.offlineSeconds)) throw new Error("costs.offlineSeconds must be a non-negative finite number.");
  if (!positive(costRecord.onlineSecondsPerQuery)) throw new Error("costs.onlineSecondsPerQuery must be a positive finite number.");
  if (!positive(costRecord.fullOrderSecondsPerQuery)) throw new Error("costs.fullOrderSecondsPerQuery must be a positive finite number.");
  let queryCount: number;
  if (costRecord.queryCount !== undefined) {
    if (!finite(costRecord.queryCount) || !Number.isInteger(costRecord.queryCount) || (costRecord.queryCount as number) < 1) {
      throw new Error("costs.queryCount must be a positive integer when given.");
    }
    queryCount = costRecord.queryCount as number;
  } else {
    if (parsedQueries.length < 1) throw new Error("costs.queryCount must be a positive integer when no queries are supplied.");
    queryCount = parsedQueries.length;
  }
  const offlineSeconds = costRecord.offlineSeconds as number;
  const onlineSecondsPerQuery = costRecord.onlineSecondsPerQuery as number;
  const fullOrderSecondsPerQuery = costRecord.fullOrderSecondsPerQuery as number;
  const romTotalSeconds = offlineSeconds + onlineSecondsPerQuery * queryCount;
  const fullOrderTotalSeconds = fullOrderSecondsPerQuery * queryCount;
  const netSavingsSeconds = fullOrderTotalSeconds - romTotalSeconds;
  const speedupIncludingOffline = fullOrderTotalSeconds / romTotalSeconds;
  const onlineOnlySpeedup = fullOrderSecondsPerQuery / onlineSecondsPerQuery;
  let breakEvenQueryCount: number | null = null;
  let breakEvenReason: string | undefined;
  if (fullOrderSecondsPerQuery > onlineSecondsPerQuery) {
    breakEvenQueryCount = offlineSeconds / (fullOrderSecondsPerQuery - onlineSecondsPerQuery);
  } else {
    breakEvenReason = "Full-order cost per query is not greater than ROM online cost; offline cost is never recovered.";
  }
  const cost: RomCostResult = {
    offlineSeconds: round(offlineSeconds), onlineSecondsPerQuery: round(onlineSecondsPerQuery),
    fullOrderSecondsPerQuery: round(fullOrderSecondsPerQuery), queryCount,
    romTotalSeconds: round(romTotalSeconds), fullOrderTotalSeconds: round(fullOrderTotalSeconds),
    netSavingsSeconds: round(netSavingsSeconds), speedupIncludingOffline: round(speedupIncludingOffline),
    onlineOnlySpeedup: round(onlineOnlySpeedup),
    breakEvenQueryCount: breakEvenQueryCount === null ? null : round(breakEvenQueryCount),
    ...(breakEvenReason ? { breakEvenReason } : {}),
    breakEvenWithinPlannedQueries: breakEvenQueryCount !== null && queryCount >= breakEvenQueryCount,
  };

  // Query envelope evaluation.
  const hasTraining = trainingSnapshots.length > 0;
  const queries: RomQueryResult[] = parsedQueries.map(query => {
    const outsideReasons: string[] = [];
    let parameterStatus: "inside" | "outside" | "unavailable";
    let parameterReason: string | undefined;
    let envelopeRows: RomQueryResult["checks"]["parameters"]["envelopes"] = [];
    let missingParameters: string[] = [];
    let unknownParameters: string[] = [];
    if (!hasTraining) {
      parameterStatus = "unavailable";
      parameterReason = "No training snapshots are available; parameter envelope is unavailable.";
      outsideReasons.push(parameterReason);
    } else {
      const trainingNames = new Set(parameterEnvelopeRaw.map(envelope => envelope.name));
      missingParameters = parameterEnvelopeRaw.filter(envelope => !(envelope.name in query.parameters)).map(envelope => envelope.name);
      unknownParameters = Object.keys(query.parameters).filter(name => !trainingNames.has(name)).sort();
      const parameterReasons: string[] = [];
      envelopeRows = parameterEnvelopeRaw.map(envelope => {
        const minOut = round(envelope.min);
        const maxOut = round(envelope.max);
        if (!(envelope.name in query.parameters)) {
          const reason = `Query is missing trained parameter "${envelope.name}".`;
          parameterReasons.push(reason);
          return { name: envelope.name, min: minOut, max: maxOut, value: null, inside: false, reason };
        }
        const value = query.parameters[envelope.name];
        if (value < envelope.min || value > envelope.max) {
          const reason = `Parameter "${envelope.name}" value ${round(value)} is outside trained range [${minOut}, ${maxOut}].`;
          parameterReasons.push(reason);
          return { name: envelope.name, min: minOut, max: maxOut, value: round(value), inside: false, reason };
        }
        return { name: envelope.name, min: minOut, max: maxOut, value: round(value), inside: true };
      });
      for (const name of unknownParameters) {
        parameterReasons.push(`Parameter "${name}" is not present in training snapshots.`);
      }
      parameterReasons.forEach(reason => outsideReasons.push(reason));
      parameterStatus = parameterReasons.length > 0 ? "outside" : "inside";
      if (parameterReasons.length > 0) parameterReason = parameterReasons.join(" ");
    }
    const loadingRegimeCheck = evaluateMetadataCheck(trainingLoadingRegimes, query.loadingRegime, "loadingRegime", !hasTraining);
    if (loadingRegimeCheck.status === "outside" || loadingRegimeCheck.status === "missing" || loadingRegimeCheck.status === "unavailable") {
      outsideReasons.push(loadingRegimeCheck.reason);
    }
    const meshCheck = evaluateMetadataCheck(trainingMeshIds, query.meshId, "meshId", !hasTraining);
    if (meshCheck.status === "outside" || meshCheck.status === "missing" || meshCheck.status === "unavailable") {
      outsideReasons.push(meshCheck.reason);
    }
    const uniqueOutsideReasons = [...new Set(outsideReasons)];
    const insideEnvelope = uniqueOutsideReasons.length === 0;
    const checks: RomQueryResult["checks"] = {
      parameters: {
        status: parameterStatus, envelopes: envelopeRows, missingParameters, unknownParameters,
        ...(parameterReason ? { reason: parameterReason } : {}),
      },
      loadingRegime: loadingRegimeCheck,
      mesh: meshCheck,
    };
    const recommendation: RomQueryResult["recommendation"] = insideEnvelope
      ? {
        action: "use-rom",
        reason: "Query parameters, loading regime and mesh are within the trained envelope; ROM use is supported.",
        fullOrderFallback: { required: false, confirmed: false, kind: null, suggestedTool: null, reason: null },
      }
      : {
        action: "full-order-fallback",
        reason: `Query is outside the trained envelope: ${uniqueOutsideReasons.join(" ")} A full-order solve is recommended.`,
        fullOrderFallback: {
          required: true, confirmed: false, kind: "full-order-solve", suggestedTool: "mesh__case_run",
          reason: uniqueOutsideReasons.join(" "),
        },
      };
    return {
      id: query.id, parameters: roundedParams(query.parameters), loadingRegime: query.loadingRegime, meshId: query.meshId,
      insideEnvelope, status: insideEnvelope ? "in-envelope" : "out-of-envelope",
      checks, outsideReasons: uniqueOutsideReasons, recommendation,
    };
  });
  const fullOrderFallbackQueryIds = queries.filter(query => !query.insideEnvelope).map(query => query.id);
  const querySummary = {
    count: queries.length,
    insideEnvelopeCount: queries.length - fullOrderFallbackQueryIds.length,
    outsideEnvelopeCount: fullOrderFallbackQueryIds.length,
    fullOrderFallbackQueryIds,
  };

  // Findings.
  const findings: string[] = [];
  if (leakedTrajectories.length > 0) {
    findings.push(`Partition leakage detected: ${leakedTrajectories.join(", ")} declared both held out and in training; held-out role takes precedence and leaked trajectory data were excluded from training.`);
  }
  findings.push(`Snapshot partition by region and trajectory: training ${trainingSnapshots.length} snapshot(s) / ${trainingTrajectoryIds.length} trajectory(ies) across region(s) ${[...new Set(trainingSnapshots.map(snapshot => snapshot.region))].sort().join(", ") || "none"}; held-out ${heldOutSnapshots.length} snapshot(s) / ${heldOutTrajectoryIds.length} trajectory(ies) across region(s) ${[...new Set(heldOutSnapshots.map(snapshot => snapshot.region))].sort().join(", ") || "none"}; leakageFree = ${leakageFree}.`);
  findings.push(`Training coverage: parameter envelope(s) ${parameterEnvelopes.map(envelope => `${envelope.name} ∈ [${envelope.min}, ${envelope.max}]`).join(", ") || "none"}; loading regime(s) ${trainingLoadingRegimes.join(", ") || "not recorded"}; mesh(es) ${trainingMeshIds.join(", ") || "not recorded"}.`);
  if (!heldOutAvailable) findings.push(`Held-out comparison unavailable: ${heldOut.reason}`);
  const metricFinding = (label: string, summary: RomMetricSummary, key: string): string => {
    if (!summary.available) return `Held-out ${label} comparison unavailable: ${summary.reason}`;
    return `Held-out ${label}: ${summary.comparedCount} of ${heldOut.rowCount} snapshot(s) compared${summary.missingCount > 0 ? ` (${summary.missingCount} missing ${key} prediction(s))` : ""}, mean relative error ${round(summary.meanRelativeErrorPercent as number)}%, max ${round(summary.maxRelativeErrorPercent as number)}% (worst ${summary.worstSnapshotId}), all within tolerance ${summary.tolerancePercent}% = ${summary.allWithinTolerance}.`;
  };
  findings.push(metricFinding("field norm", heldOutFieldNorm, "romFieldNorm"));
  findings.push(metricFinding("peak response", heldOutPeakResponse, "romPeakResponse"));
  const missingPredictionRows = heldOutRows.filter(row => !row.available).map(row => {
    const missing: string[] = [];
    if (row.fieldNorm.rom === null) missing.push("romFieldNorm");
    if (row.peakResponse.rom === null) missing.push("romPeakResponse");
    return `${row.snapshotId} (${missing.join(", ")})`;
  });
  if (missingPredictionRows.length > 0) findings.push(`Held-out snapshot(s) missing ROM prediction(s): ${missingPredictionRows.join("; ")}.`);
  if (queries.length === 0) findings.push("No queries were supplied; envelope checks and full-order fallback recommendations are unavailable.");
  for (const query of queries) {
    if (query.insideEnvelope) findings.push(`Query ${query.id} is inside the trained envelope; ROM use is supported.`);
    else findings.push(`Query ${query.id} is outside the trained envelope: ${query.outsideReasons.join(" ")} Full-order fallback recommended (mesh__case_run) and requires confirmation; not executed.`);
  }
  const costFinding = `Cost model: offline ${round(offlineSeconds)} s, ROM online ${round(onlineSecondsPerQuery)} s/query, full-order ${round(fullOrderSecondsPerQuery)} s/query; for ${queryCount} query(ies) ROM total ${round(romTotalSeconds)} s vs full-order ${round(fullOrderTotalSeconds)} s, speedup including offline ${round(speedupIncludingOffline)} (online-only ${round(onlineOnlySpeedup)}), net savings ${round(netSavingsSeconds)} s; break-even ${breakEvenQueryCount === null ? `never (${breakEvenReason})` : `${round(breakEvenQueryCount)} query(ies), planned queries ${queryCount >= breakEvenQueryCount ? "at/after" : "before"} break-even`}.`;
  findings.push(costFinding);
  if (speedupIncludingOffline < 1) findings.push(`ROM is slower than full-order at ${queryCount} query(ies) because offline cost has not been recovered.`);

  return {
    version: 1,
    partition, coverage, heldOut, cost, queries, querySummary,
    findings: [...new Set(findings)],
    formula: "Held-out relative error percent = 100 × |ROM − full-order| / full-order for positive full-order fieldNorm and peakResponse; mean/max summarize compared held-out rows, worstSnapshotId is the row with maximum relative error. Training parameter envelope for parameter p is [min, max] over training snapshots containing p (inclusive). Query error reasons are collected from missing/out-of-range/unknown parameters, loadingRegime and meshId mismatches; insideEnvelope requires none. Cost: ROM total = offlineSeconds + onlineSecondsPerQuery × Q; full-order total = fullOrderSecondsPerQuery × Q; net savings = full-order total − ROM total; speedup including offline = full-order total / ROM total; online-only speedup = fullOrderSecondsPerQuery / onlineSecondsPerQuery; break-even queries = offlineSeconds / (fullOrderSecondsPerQuery − onlineSecondsPerQuery) when full-order per-query cost exceeds ROM online cost, otherwise never.",
    assumptions: [
      "Full-order snapshots are explicit records partitioned deterministically before any training: snapshots are grouped by sorted region then trajectory id; holdoutTrajectories take precedence, and optional trainingTrajectories lists the declared training set. Any trajectory in both lists is flagged as leakage and its snapshots are excluded from the training partition.",
      "Held-out rows are the snapshots belonging to held-out trajectories; romFieldNorm/romPeakResponse are optional supplied ROM predictions compared only on held-out snapshots against positive full-order fieldNorm/peakResponse. Missing predictions keep null errors and reasons and make allWithinTolerance false when others are compared, or unavailable when none compare.",
      "Training coverage and query envelopes use only training snapshots: parameter ranges are exact inclusive minima/maxima over snapshots containing each parameter; a query with a missing trained parameter or an unknown parameter is outside the envelope.",
      "Loading regime and mesh metadata are checked conservatively: if training snapshots record loadingRegime or meshId, a query must declare and match one of the recorded values; if training records none, a query declaring that metadata is unverified/outside, while a query also omitting it is not-recorded/inside.",
      "Queries outside the envelope receive a full-order fallback recommendation naming mesh__case_run with confirmed: false; the tool never runs or queues a solve and the user must confirm it separately.",
      "Cost comparison includes offline ROM cost at the declared cost queryCount (or the number of supplied queries) and assumes constant per-query online and full-order costs; break-even is computed only when full-order per-query cost exceeds ROM online cost.",
    ],
    exclusions: [
      "No ROM is trained, reduced basis constructed, snapshot matrix decomposed or prediction generated; romFieldNorm/romPeakResponse values are caller-supplied and missing values are never invented.",
      "No full-order solver run, mesh generation or fallback execution is triggered; the fullOrderFallback object is a recommendation/review request awaiting explicit user confirmation.",
      "Parameter coverage is a box envelope of supplied training snapshots, not a convex hull, kernel density or adaptive fidelity estimate; correlations between parameters and unrecorded loading/mesh metadata are not inferred.",
      "LoadingRegime and meshId comparisons use declared string labels; changing mesh geometry or loading without updating those labels cannot be detected from metadata alone, and unrecorded training metadata is reported rather than assumed.",
      "Cost speedup uses scalar time totals only: memory, storage, parallel scalability, model-setup engineering effort, amortization across changing training sets and per-query accuracy targets are outside scope.",
      "Leakage detection covers trajectory ids appearing in both declared holdout and training lists; it does not inspect snapshot parameters to guess near-duplicate trajectories or leakage across unlabelled runs.",
    ],
  };
}

export function romValidityTool(): AppTool {
  return {
    name: "app__run_rom_validity",
    description:
      "Read-only reduced-order-model validity map over explicit full-order snapshots. Partitions snapshots by parameter region and trajectory before training, detects/flags held-out trajectory leakage into training and excludes leaked data from training, reports training coverage envelopes, compares held-out ROM fieldNorm/peakResponse relative errors with tolerance summaries and missing-prediction reasons, computes speedup including offline cost plus break-even query count, and evaluates query parameters/loadingRegime/meshId against the trained envelope to recommend a confirmed full-order fallback (mesh__case_run, confirmed false) when outside or unverified. Returns findings, formula, assumptions and exclusions; never trains, solves, invents predictions or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["snapshots", "partition", "costs"],
      properties: {
        fieldNormTolerancePercent: { type: "number", minimum: 0 },
        peakResponseTolerancePercent: { type: "number", minimum: 0 },
        snapshots: {
          type: "array", minItems: 1, maxItems: 50000,
          items: {
            type: "object", additionalProperties: false, required: ["trajectoryId", "region", "parameters", "fieldNorm", "peakResponse"],
            properties: {
              id: { type: "string", minLength: 1 },
              trajectoryId: { type: "string", minLength: 1 },
              region: { type: "string", minLength: 1 },
              parameters: { type: "object", minProperties: 1, maxProperties: 100, additionalProperties: { type: "number" } },
              fieldNorm: { type: "number", exclusiveMinimum: 0 },
              peakResponse: { type: "number", exclusiveMinimum: 0 },
              romFieldNorm: { type: "number", exclusiveMinimum: 0 },
              romPeakResponse: { type: "number", exclusiveMinimum: 0 },
              loadingRegime: { type: "string", minLength: 1 },
              meshId: { type: "string", minLength: 1 },
            },
          },
        },
        partition: {
          type: "object", additionalProperties: false, required: ["holdoutTrajectories"],
          properties: {
            holdoutTrajectories: { type: "array", maxItems: 5000, items: { type: "string", minLength: 1 } },
            trainingTrajectories: { type: "array", maxItems: 5000, items: { type: "string", minLength: 1 } },
          },
        },
        queries: {
          type: "array", maxItems: 1000,
          items: {
            type: "object", additionalProperties: false, required: ["parameters"],
            properties: {
              id: { type: "string", minLength: 1 },
              parameters: { type: "object", minProperties: 1, maxProperties: 100, additionalProperties: { type: "number" } },
              loadingRegime: { type: "string", minLength: 1 },
              meshId: { type: "string", minLength: 1 },
            },
          },
        },
        costs: {
          type: "object", additionalProperties: false, required: ["offlineSeconds", "onlineSecondsPerQuery", "fullOrderSecondsPerQuery"],
          properties: {
            offlineSeconds: { type: "number", minimum: 0 },
            onlineSecondsPerQuery: { type: "number", exclusiveMinimum: 0 },
            fullOrderSecondsPerQuery: { type: "number", exclusiveMinimum: 0 },
            queryCount: { type: "integer", minimum: 1 },
          },
        },
      },
    },
    invoke: async (args) => evaluateRomValidity(args as unknown as RomValidityOptions),
  };
}
