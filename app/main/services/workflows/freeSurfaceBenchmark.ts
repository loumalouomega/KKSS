/**
 * Free-surface and inundation benchmark validation (pure, Electron-free).
 *
 * Evaluates explicit lake-at-rest and dam-break histories for shallow-water
 * and two-fluid formulations: declares each formulation's wetting threshold
 * and reconstruction method, checks lake level/wet-area/volume preservation,
 * detects gauge front arrivals against the applicable analytical window
 * before reflected waves return (excluding later times explicitly), tracks
 * dam-break wet-area evolution and volume drift, and reports threshold
 * sensitivity and cross-case comparison findings. Nothing is solved or written.
 */
import type { AppTool } from "../chat/appTools";

export type FreeSurfaceFormulation = "shallow-water" | "two-fluid";

export interface LakeAtRestSnapshotInput {
  time: number;
  level: number;
  wetArea: number;
  volume: number;
}
export interface FreeSurfaceGaugeSampleInput {
  time: number;
  level: number;
}
export interface FreeSurfaceGaugeInput {
  id?: string;
  location: number;
  samples: FreeSurfaceGaugeSampleInput[];
}
export interface DamBreakSnapshotInput {
  time: number;
  wetArea: number;
  volume: number;
}
export interface ThresholdSensitivityInput {
  threshold: number;
  wetArea: number;
  volume: number;
  frontArrivalTime?: number;
}
export interface FreeSurfaceCaseInput {
  id?: string;
  formulation: FreeSurfaceFormulation;
  wettingThreshold: number;
  reconstruction: string;
  meshSize?: number;
  arrivalThreshold?: number;
  lakeAtRest: { snapshots: LakeAtRestSnapshotInput[] };
  damBreak: {
    gauges: FreeSurfaceGaugeInput[];
    analyticalInterval: { min: number; max: number };
    reflectionTime: number;
    snapshots: DamBreakSnapshotInput[];
    thresholdSensitivity?: ThresholdSensitivityInput[];
  };
}
export interface FreeSurfaceBenchmarkOptions {
  cases: FreeSurfaceCaseInput[];
  timeTolerance?: number;
  tolerances?: {
    level?: number;
    lakeAtRestWetAreaPercent?: number;
    lakeAtRestVolumePercent?: number;
    damBreakVolumePercent?: number;
  };
}

export interface LakeAtRestResult {
  snapshotCount: number;
  initialLevel: number;
  initialWetArea: number;
  initialVolume: number;
  maxLevelDrift: number;
  maxWetAreaDriftPercent: number;
  maxVolumeDriftPercent: number;
  levelWithinTolerance: boolean;
  wetAreaWithinTolerance: boolean;
  volumeWithinTolerance: boolean;
  preserved: boolean;
  snapshots: Array<{ time: number; level: number; wetArea: number; volume: number; levelDrift: number; wetAreaDriftPercent: number; volumeDriftPercent: number }>;
  findings: string[];
}

export interface GaugeArrivalResult {
  id: string;
  location: number;
  arrivalThreshold: number;
  arrivalTime: number | null;
  rawCrossingTime: number | null;
  status: "within-window" | "too-early" | "too-late" | "excluded-after-reflection" | "not-arrived";
  withinAnalyticalInterval: boolean | null;
  reason?: string;
  excludedSampleCount: number;
  excludedTimeRange: { from: number; to: number } | null;
}

export interface ThresholdSensitivityRow {
  threshold: number;
  wetArea: number;
  volume: number;
  frontArrivalTime: number | null;
  wetAreaChangePercent: number | null;
  volumeChangePercent: number | null;
  frontArrivalShift: number | null;
  reason?: string;
}

export interface ThresholdSensitivityResult {
  available: boolean;
  reason?: string;
  rows: ThresholdSensitivityRow[];
  maxAbsoluteWetAreaChangePercent: number | null;
  maxAbsoluteVolumeChangePercent: number | null;
}

export interface DamBreakResult {
  analyticalInterval: { min: number; max: number };
  reflectionTime: number;
  gauges: GaugeArrivalResult[];
  frontArrival: {
    gaugeCount: number;
    withinWindowCount: number;
    allWithinAnalyticalInterval: boolean;
    earliestArrivalTime: number | null;
    latestArrivalTime: number | null;
    excludedGaugeCount: number;
    excludedSampleCount: number;
    reason?: string;
  };
  snapshots: Array<{ time: number; wetArea: number; volume: number; volumeDriftPercent: number }>;
  volumeDriftPercentMax: number;
  volumeDriftPercentFinal: number;
  volumeConserved: boolean;
  wetAreaInitial: number;
  wetAreaFinal: number;
  wetAreaMin: number;
  wetAreaMax: number;
  wetAreaChangePercentFinal: number | null;
  wetAreaChangePercentMax: number | null;
  thresholdSensitivity: ThresholdSensitivityResult;
}

export interface FreeSurfaceCaseResult {
  id: string;
  formulation: FreeSurfaceFormulation;
  wettingThreshold: number;
  reconstruction: string;
  meshSize: number | null;
  arrivalThreshold: number;
  lakeAtRest: LakeAtRestResult;
  damBreak: DamBreakResult;
  findings: string[];
}

export interface FreeSurfaceComparison {
  formulation: FreeSurfaceFormulation;
  caseIds: string[];
  wettingThresholds: number[];
  reconstructions: string[];
  meshSizes: Array<number | null>;
  thresholdsConsistent: boolean;
  reconstructionsConsistent: boolean;
  allLakeAtRestPreserved: boolean;
  allDamBreakVolumeConserved: boolean;
  wetAreaFinalMin: number | null;
  wetAreaFinalMax: number | null;
  wetAreaFinalSpreadPercent: number | null;
  volumeDriftPercentMaxMin: number | null;
  volumeDriftPercentMaxMax: number | null;
  findings: string[];
}

export interface FreeSurfaceBenchmarkReport {
  version: 1;
  cases: FreeSurfaceCaseResult[];
  comparisons: FreeSurfaceComparison[];
  tolerances: {
    timeTolerance: number;
    level: number;
    lakeAtRestWetAreaPercent: number;
    lakeAtRestVolumePercent: number;
    damBreakVolumePercent: number;
  };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const positive = (value: unknown): value is number => finite(value) && value > 0;
const FORMULATIONS: FreeSurfaceFormulation[] = ["shallow-water", "two-fluid"];

function parseString(value: unknown, path: string, maxLength = 140): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 140): string | null {
  if (value === undefined) return null;
  return parseString(value, path, maxLength);
}

function crossingTime(samples: Array<{ time: number; level: number }>, threshold: number): number | null {
  for (let index = 0; index < samples.length; index++) {
    const sample = samples[index];
    if (sample.level < threshold) continue;
    if (index === 0) return sample.time;
    const previous = samples[index - 1];
    if (previous.level >= threshold) return previous.time;
    const span = sample.level - previous.level;
    if (span <= 0) return sample.time;
    const fraction = (threshold - previous.level) / span;
    return previous.time + fraction * (sample.time - previous.time);
  }
  return null;
}

export function evaluateFreeSurfaceBenchmark(options: FreeSurfaceBenchmarkOptions): FreeSurfaceBenchmarkReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Free-surface benchmark arguments must be an object.");
  const timeTolerance = options.timeTolerance === undefined ? 1e-6 : options.timeTolerance;
  if (!nonNegative(timeTolerance)) throw new Error("timeTolerance must be a non-negative finite number.");
  const rawTolerances = (options.tolerances ?? {}) as unknown as Record<string, unknown>;
  if (!rawTolerances || typeof rawTolerances !== "object" || Array.isArray(rawTolerances)) throw new Error("tolerances must be an object when given.");
  const levelTolerance = rawTolerances.level === undefined ? 1e-9 : rawTolerances.level;
  if (!nonNegative(levelTolerance)) throw new Error("tolerances.level must be a non-negative finite number.");
  const lakeWetAreaTolerance = rawTolerances.lakeAtRestWetAreaPercent === undefined ? 1e-6 : rawTolerances.lakeAtRestWetAreaPercent;
  if (!nonNegative(lakeWetAreaTolerance)) throw new Error("tolerances.lakeAtRestWetAreaPercent must be a non-negative finite number.");
  const lakeVolumeTolerance = rawTolerances.lakeAtRestVolumePercent === undefined ? 1e-6 : rawTolerances.lakeAtRestVolumePercent;
  if (!nonNegative(lakeVolumeTolerance)) throw new Error("tolerances.lakeAtRestVolumePercent must be a non-negative finite number.");
  const damBreakVolumeTolerance = rawTolerances.damBreakVolumePercent === undefined ? 1 : rawTolerances.damBreakVolumePercent;
  if (!nonNegative(damBreakVolumeTolerance)) throw new Error("tolerances.damBreakVolumePercent must be a non-negative finite number.");

  if (!Array.isArray(options.cases) || options.cases.length < 1) throw new Error("cases needs at least one case.");
  if (options.cases.length > 50) throw new Error("cases is limited to 50 entries.");
  const caseIds = new Set<string>();
  const caseResults: FreeSurfaceCaseResult[] = [];
  const globalFindings: string[] = [];

  for (let cIndex = 0; cIndex < options.cases.length; cIndex++) {
    const rawCase = options.cases[cIndex];
    const path = `cases[${cIndex}]`;
    if (!rawCase || typeof rawCase !== "object" || Array.isArray(rawCase)) throw new Error(`${path} must be an object.`);
    const record = rawCase as unknown as Record<string, unknown>;
    const id = parseOptionalString(record.id, `${path}.id`, 80) ?? `case-${cIndex + 1}`;
    if (caseIds.has(id)) throw new Error(`Duplicate case id "${id}".`);
    caseIds.add(id);
    if (!FORMULATIONS.includes(record.formulation as FreeSurfaceFormulation)) throw new Error(`${path}.formulation must be shallow-water or two-fluid.`);
    const formulation = record.formulation as FreeSurfaceFormulation;
    if (!positive(record.wettingThreshold)) throw new Error(`${path}.wettingThreshold must be a positive finite number.`);
    const wettingThreshold = record.wettingThreshold as number;
    const reconstruction = parseString(record.reconstruction, `${path}.reconstruction`, 140);
    let meshSize: number | null = null;
    if (record.meshSize !== undefined) {
      if (!positive(record.meshSize)) throw new Error(`${path}.meshSize must be a positive finite number when given.`);
      meshSize = record.meshSize as number;
    }
    let arrivalThreshold = wettingThreshold;
    if (record.arrivalThreshold !== undefined) {
      if (!positive(record.arrivalThreshold)) throw new Error(`${path}.arrivalThreshold must be a positive finite number when given.`);
      arrivalThreshold = record.arrivalThreshold as number;
    }

    const caseFindings: string[] = [];
    caseFindings.push(`Case ${id}: formulation ${formulation}, wetting threshold ${round(wettingThreshold)}, reconstruction "${reconstruction}"${meshSize === null ? "" : `, meshSize ${round(meshSize)}`}; front-arrival threshold ${round(arrivalThreshold)}.`);

    // Lake at rest.
    const rawLake = record.lakeAtRest as unknown;
    if (!rawLake || typeof rawLake !== "object" || Array.isArray(rawLake)) throw new Error(`${path}.lakeAtRest must be an object.`);
    const rawLakeSnapshots = (rawLake as Record<string, unknown>).snapshots;
    if (!Array.isArray(rawLakeSnapshots) || rawLakeSnapshots.length < 2) throw new Error(`${path}.lakeAtRest.snapshots needs at least two snapshots.`);
    if (rawLakeSnapshots.length > 100000) throw new Error(`${path}.lakeAtRest.snapshots is limited to 100000 entries.`);
    let previousLakeTime: number | null = null;
    const lakeSnapshots = rawLakeSnapshots.map((raw, index) => {
      const sPath = `${path}.lakeAtRest.snapshots[${index}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${sPath} must be an object.`);
      const s = raw as Record<string, unknown>;
      for (const key of ["time", "level", "wetArea", "volume"] as const) {
        if (!finite(s[key])) throw new Error(`${sPath}.${key} must be a finite number.`);
      }
      if (previousLakeTime !== null && (s.time as number) <= previousLakeTime) throw new Error(`${path}.lakeAtRest.snapshots times must be strictly increasing.`);
      previousLakeTime = s.time as number;
      if (!positive(s.wetArea)) throw new Error(`${sPath}.wetArea must be a positive finite number.`);
      if (!positive(s.volume)) throw new Error(`${sPath}.volume must be a positive finite number.`);
      return { time: s.time as number, level: s.level as number, wetArea: s.wetArea as number, volume: s.volume as number };
    });
    const lakeInitial = lakeSnapshots[0];
    const lakeRows = lakeSnapshots.map(snapshot => {
      const levelDrift = Math.abs(snapshot.level - lakeInitial.level);
      const wetAreaDriftPercent = (Math.abs(snapshot.wetArea - lakeInitial.wetArea) / lakeInitial.wetArea) * 100;
      const volumeDriftPercent = (Math.abs(snapshot.volume - lakeInitial.volume) / lakeInitial.volume) * 100;
      return {
        time: round(snapshot.time), level: round(snapshot.level), wetArea: round(snapshot.wetArea), volume: round(snapshot.volume),
        levelDrift: round(levelDrift), wetAreaDriftPercent: round(wetAreaDriftPercent), volumeDriftPercent: round(volumeDriftPercent),
      };
    });
    const maxLevelDrift = Math.max(...lakeRows.map(row => Math.abs(row.level - lakeInitial.level)));
    const maxLakeWetAreaDriftPercent = Math.max(...lakeRows.map(row => (Math.abs(row.wetArea - lakeInitial.wetArea) / lakeInitial.wetArea) * 100));
    const maxLakeVolumeDriftPercent = Math.max(...lakeRows.map(row => (Math.abs(row.volume - lakeInitial.volume) / lakeInitial.volume) * 100));
    const levelWithin = maxLevelDrift <= levelTolerance;
    const lakeWetAreaWithin = maxLakeWetAreaDriftPercent <= lakeWetAreaTolerance;
    const lakeVolumeWithin = maxLakeVolumeDriftPercent <= lakeVolumeTolerance;
    const lakePreserved = levelWithin && lakeWetAreaWithin && lakeVolumeWithin;
    const lakeFindings: string[] = [];
    if (lakePreserved) {
      lakeFindings.push(`Lake at rest preserved for ${id}: max level drift ${round(maxLevelDrift)}, wet-area drift ${round(maxLakeWetAreaDriftPercent)}% (tolerance ${lakeWetAreaTolerance}%), volume drift ${round(maxLakeVolumeDriftPercent)}% (tolerance ${lakeVolumeTolerance}%).`);
    } else {
      const reasons: string[] = [];
      if (!levelWithin) reasons.push(`level drift ${round(maxLevelDrift)} exceeds ${levelTolerance}`);
      if (!lakeWetAreaWithin) reasons.push(`wet-area drift ${round(maxLakeWetAreaDriftPercent)}% exceeds ${lakeWetAreaTolerance}%`);
      if (!lakeVolumeWithin) reasons.push(`volume drift ${round(maxLakeVolumeDriftPercent)}% exceeds ${lakeVolumeTolerance}%`);
      lakeFindings.push(`Lake at rest not preserved for ${id}: ${reasons.join("; ")}.`);
    }
    caseFindings.push(...lakeFindings);
    const lakeAtRest: LakeAtRestResult = {
      snapshotCount: lakeSnapshots.length,
      initialLevel: round(lakeInitial.level), initialWetArea: round(lakeInitial.wetArea), initialVolume: round(lakeInitial.volume),
      maxLevelDrift: round(maxLevelDrift), maxWetAreaDriftPercent: round(maxLakeWetAreaDriftPercent), maxVolumeDriftPercent: round(maxLakeVolumeDriftPercent),
      levelWithinTolerance: levelWithin, wetAreaWithinTolerance: lakeWetAreaWithin, volumeWithinTolerance: lakeVolumeWithin,
      preserved: lakePreserved, snapshots: lakeRows, findings: lakeFindings,
    };

    // Dam break.
    const rawDam = record.damBreak as unknown;
    if (!rawDam || typeof rawDam !== "object" || Array.isArray(rawDam)) throw new Error(`${path}.damBreak must be an object.`);
    const dam = rawDam as Record<string, unknown>;
    if (!dam.analyticalInterval || typeof dam.analyticalInterval !== "object" || Array.isArray(dam.analyticalInterval)) throw new Error(`${path}.damBreak.analyticalInterval must be an object.`);
    const intervalRaw = dam.analyticalInterval as Record<string, unknown>;
    if (!nonNegative(intervalRaw.min)) throw new Error(`${path}.damBreak.analyticalInterval.min must be a non-negative finite number.`);
    if (!nonNegative(intervalRaw.max)) throw new Error(`${path}.damBreak.analyticalInterval.max must be a non-negative finite number.`);
    if ((intervalRaw.max as number) < (intervalRaw.min as number)) throw new Error(`${path}.damBreak.analyticalInterval.max must be >= min.`);
    const analyticalInterval = { min: intervalRaw.min as number, max: intervalRaw.max as number };
    if (!positive(dam.reflectionTime)) throw new Error(`${path}.damBreak.reflectionTime must be a positive finite number.`);
    const reflectionTime = dam.reflectionTime as number;
    if (!Array.isArray(dam.gauges) || dam.gauges.length < 1) throw new Error(`${path}.damBreak.gauges needs at least one gauge.`);
    if (dam.gauges.length > 200) throw new Error(`${path}.damBreak.gauges is limited to 200 entries.`);
    const gaugeIds = new Set<string>();
    const gauges: GaugeArrivalResult[] = [];
    for (let gIndex = 0; gIndex < dam.gauges.length; gIndex++) {
      const rawGauge = dam.gauges[gIndex];
      const gPath = `${path}.damBreak.gauges[${gIndex}]`;
      if (!rawGauge || typeof rawGauge !== "object" || Array.isArray(rawGauge)) throw new Error(`${gPath} must be an object.`);
      const g = rawGauge as Record<string, unknown>;
      const gaugeId = parseOptionalString(g.id, `${gPath}.id`, 80) ?? `gauge-${gIndex + 1}`;
      if (gaugeIds.has(gaugeId)) throw new Error(`${path}.damBreak.gauges repeats id "${gaugeId}".`);
      gaugeIds.add(gaugeId);
      if (!finite(g.location)) throw new Error(`${gPath}.location must be a finite number.`);
      const location = g.location as number;
      if (!Array.isArray(g.samples) || g.samples.length < 2) throw new Error(`${gPath}.samples needs at least two samples.`);
      if (g.samples.length > 100000) throw new Error(`${gPath}.samples is limited to 100000 entries.`);
      let previousTime: number | null = null;
      const samples = g.samples.map((rawSample, sIndex) => {
        const sPath = `${gPath}.samples[${sIndex}]`;
        if (!rawSample || typeof rawSample !== "object" || Array.isArray(rawSample)) throw new Error(`${sPath} must be an object.`);
        const s = rawSample as Record<string, unknown>;
        if (!finite(s.time)) throw new Error(`${sPath}.time must be a finite number.`);
        if (!finite(s.level)) throw new Error(`${sPath}.level must be a finite number.`);
        if (previousTime !== null && (s.time as number) <= previousTime) throw new Error(`${gPath}.samples times must be strictly increasing.`);
        previousTime = s.time as number;
        return { time: s.time as number, level: s.level as number };
      });
      const rawCrossing = crossingTime(samples, arrivalThreshold);
      const included = samples.filter(sample => sample.time <= reflectionTime + timeTolerance);
      const excluded = samples.filter(sample => sample.time > reflectionTime + timeTolerance);
      const excludedSampleCount = excluded.length;
      const excludedTimeRange = excluded.length > 0 ? { from: round(excluded[0].time), to: round(excluded[excluded.length - 1].time) } : null;
      const validCrossing = crossingTime(included, arrivalThreshold);
      let arrivalTime: number | null = null;
      let status: GaugeArrivalResult["status"];
      let withinAnalyticalInterval: boolean | null = null;
      let reason: string | undefined;
      if (validCrossing !== null) {
        arrivalTime = validCrossing;
        if (validCrossing < analyticalInterval.min - timeTolerance) {
          status = "too-early";
          withinAnalyticalInterval = false;
          reason = `Front arrived at ${round(validCrossing)} before analytical interval min ${round(analyticalInterval.min)}.`;
        } else if (validCrossing > analyticalInterval.max + timeTolerance) {
          status = "too-late";
          withinAnalyticalInterval = false;
          reason = `Front arrived at ${round(validCrossing)} after analytical interval max ${round(analyticalInterval.max)}.`;
        } else {
          status = "within-window";
          withinAnalyticalInterval = true;
        }
      } else if (rawCrossing !== null && rawCrossing > reflectionTime + timeTolerance) {
        status = "excluded-after-reflection";
        withinAnalyticalInterval = null;
        reason = `Front crossing ${round(rawCrossing)} occurs after the reflected-wave cutoff ${round(reflectionTime)} and is excluded.`;
      } else {
        status = "not-arrived";
        withinAnalyticalInterval = null;
        reason = `Gauge level did not reach arrival threshold ${round(arrivalThreshold)} before the reflected-wave cutoff ${round(reflectionTime)}.`;
      }
      if (status === "excluded-after-reflection" || status === "not-arrived") {
        if (excludedSampleCount > 0 && status === "excluded-after-reflection") {
          reason = `${reason ?? ""} ${excludedSampleCount} sample(s) after reflection were excluded (${round(excluded[0].time)}–${round(excluded[excluded.length - 1].time)}).`;
        }
      }
      gauges.push({
        id: gaugeId, location: round(location), arrivalThreshold: round(arrivalThreshold),
        arrivalTime: arrivalTime === null ? null : round(arrivalTime),
        rawCrossingTime: rawCrossing === null ? null : round(rawCrossing),
        status, withinAnalyticalInterval,
        ...(reason ? { reason } : {}),
        excludedSampleCount, excludedTimeRange,
      });
    }
    const withinWindow = gauges.filter(gauge => gauge.withinAnalyticalInterval === true);
    const arrivals = gauges.map(gauge => gauge.arrivalTime).filter((value): value is number => value !== null);
    const excludedGaugeCount = gauges.filter(gauge => gauge.status === "excluded-after-reflection").length;
    const excludedSampleCount = gauges.reduce((sum, gauge) => sum + gauge.excludedSampleCount, 0);
    const allWithin = withinWindow.length === gauges.length;
    const frontFindings: string[] = [];
    if (allWithin) {
      frontFindings.push(`Front arrivals for ${id}: all ${gauges.length} gauge(s) within analytical interval [${round(analyticalInterval.min)}, ${round(analyticalInterval.max)}] before reflection cutoff ${round(reflectionTime)}${arrivals.length > 0 ? `; arrivals ${round(Math.min(...arrivals))}–${round(Math.max(...arrivals))}` : ""}.`);
    } else {
      const bad = gauges.filter(gauge => gauge.withinAnalyticalInterval !== true).map(gauge => `${gauge.id}(${gauge.status}${gauge.reason ? `: ${gauge.reason}` : ""})`);
      frontFindings.push(`Front arrivals for ${id} not all within analytical interval [${round(analyticalInterval.min)}, ${round(analyticalInterval.max)}]: ${bad.join("; ")}.`);
    }
    if (excludedSampleCount > 0) frontFindings.push(`Excluded ${excludedSampleCount} gauge sample(s) at times after reflection cutoff ${round(reflectionTime)} for case ${id}.`);
    const frontArrival: DamBreakResult["frontArrival"] = {
      gaugeCount: gauges.length, withinWindowCount: withinWindow.length, allWithinAnalyticalInterval: allWithin,
      earliestArrivalTime: arrivals.length > 0 ? round(Math.min(...arrivals)) : null,
      latestArrivalTime: arrivals.length > 0 ? round(Math.max(...arrivals)) : null,
      excludedGaugeCount, excludedSampleCount,
      ...(allWithin ? {} : { reason: gauges.filter(gauge => gauge.withinAnalyticalInterval !== true).map(gauge => `${gauge.id}: ${gauge.status}`).join("; ") }),
    };
    caseFindings.push(...frontFindings);

    if (!Array.isArray(dam.snapshots) || dam.snapshots.length < 2) throw new Error(`${path}.damBreak.snapshots needs at least two snapshots.`);
    if (dam.snapshots.length > 100000) throw new Error(`${path}.damBreak.snapshots is limited to 100000 entries.`);
    let previousDamTime: number | null = null;
    const damSnapshots = dam.snapshots.map((raw, index) => {
      const sPath = `${path}.damBreak.snapshots[${index}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${sPath} must be an object.`);
      const s = raw as Record<string, unknown>;
      for (const key of ["time", "wetArea", "volume"] as const) {
        if (!finite(s[key])) throw new Error(`${sPath}.${key} must be a finite number.`);
      }
      if (previousDamTime !== null && (s.time as number) <= previousDamTime) throw new Error(`${path}.damBreak.snapshots times must be strictly increasing.`);
      previousDamTime = s.time as number;
      if (!nonNegative(s.wetArea)) throw new Error(`${sPath}.wetArea must be a non-negative finite number.`);
      if (!positive(s.volume)) throw new Error(`${sPath}.volume must be a positive finite number.`);
      return { time: s.time as number, wetArea: s.wetArea as number, volume: s.volume as number };
    });
    const damInitial = damSnapshots[0];
    const damRows = damSnapshots.map(snapshot => {
      const drift = (Math.abs(snapshot.volume - damInitial.volume) / damInitial.volume) * 100;
      return { time: round(snapshot.time), wetArea: round(snapshot.wetArea), volume: round(snapshot.volume), volumeDriftPercent: round(drift) };
    });
    const volumeDriftPercentMax = Math.max(...damRows.map(row => Math.abs(row.volume - damInitial.volume) / damInitial.volume * 100));
    const volumeDriftPercentFinal = Math.abs(damSnapshots[damSnapshots.length - 1].volume - damInitial.volume) / damInitial.volume * 100;
    const volumeConserved = volumeDriftPercentMax <= damBreakVolumeTolerance;
    const wetAreaValues = damSnapshots.map(snapshot => snapshot.wetArea);
    const wetAreaInitial = damInitial.wetArea;
    const wetAreaFinal = damSnapshots[damSnapshots.length - 1].wetArea;
    const wetAreaMin = Math.min(...wetAreaValues);
    const wetAreaMax = Math.max(...wetAreaValues);
    const wetAreaChangePercentFinal = wetAreaInitial > 0 ? ((wetAreaFinal - wetAreaInitial) / wetAreaInitial) * 100 : null;
    const wetAreaChangePercentMax = wetAreaInitial > 0 ? Math.max(...wetAreaValues.map(value => Math.abs(value - wetAreaInitial) / wetAreaInitial * 100)) : null;
    const damFindings: string[] = [];
    if (volumeConserved) damFindings.push(`Dam-break volume conserved for ${id}: max drift ${round(volumeDriftPercentMax)}% (tolerance ${damBreakVolumeTolerance}%), final drift ${round(volumeDriftPercentFinal)}%.`);
    else damFindings.push(`Dam-break volume drift for ${id}: max ${round(volumeDriftPercentMax)}% exceeds tolerance ${damBreakVolumeTolerance}% (final drift ${round(volumeDriftPercentFinal)}%).`);
    if (wetAreaChangePercentFinal === null) damFindings.push(`Dam-break wet-area history for ${id}: initial wet area is zero; relative change from initial is undefined; final ${round(wetAreaFinal)}, range ${round(wetAreaMin)}–${round(wetAreaMax)}.`);
    else damFindings.push(`Dam-break wet area for ${id}: initial ${round(wetAreaInitial)}, final ${round(wetAreaFinal)} (${round(wetAreaChangePercentFinal)}% vs initial), range ${round(wetAreaMin)}–${round(wetAreaMax)}, max change from initial ${round(wetAreaChangePercentMax ?? 0)}%.`);
    caseFindings.push(...damFindings);

    // Threshold sensitivity.
    let thresholdSensitivity: ThresholdSensitivityResult;
    if (dam.thresholdSensitivity === undefined) {
      thresholdSensitivity = {
        available: false, reason: `No thresholdSensitivity rows were supplied for case ${id}; threshold sensitivity is unavailable.`,
        rows: [], maxAbsoluteWetAreaChangePercent: null, maxAbsoluteVolumeChangePercent: null,
      };
    } else {
      if (!Array.isArray(dam.thresholdSensitivity)) throw new Error(`${path}.damBreak.thresholdSensitivity must be an array when given.`);
      if (dam.thresholdSensitivity.length > 100) throw new Error(`${path}.damBreak.thresholdSensitivity is limited to 100 entries.`);
      if (dam.thresholdSensitivity.length < 1) {
        thresholdSensitivity = {
          available: false, reason: `thresholdSensitivity for case ${id} is empty; threshold sensitivity is unavailable.`,
          rows: [], maxAbsoluteWetAreaChangePercent: null, maxAbsoluteVolumeChangePercent: null,
        };
      } else {
        const seenThresholds = new Set<number>();
        const rows = dam.thresholdSensitivity.map((raw, index) => {
          const tPath = `${path}.damBreak.thresholdSensitivity[${index}]`;
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${tPath} must be an object.`);
          const t = raw as Record<string, unknown>;
          if (!positive(t.threshold)) throw new Error(`${tPath}.threshold must be a positive finite number.`);
          const threshold = t.threshold as number;
          if (seenThresholds.has(threshold)) throw new Error(`${path}.damBreak.thresholdSensitivity repeats threshold ${threshold}.`);
          seenThresholds.add(threshold);
          if (!nonNegative(t.wetArea)) throw new Error(`${tPath}.wetArea must be a non-negative finite number.`);
          if (!positive(t.volume)) throw new Error(`${tPath}.volume must be a positive finite number.`);
          let frontArrivalTime: number | null = null;
          if (t.frontArrivalTime !== undefined) {
            if (!nonNegative(t.frontArrivalTime)) throw new Error(`${tPath}.frontArrivalTime must be a non-negative finite number when given.`);
            frontArrivalTime = t.frontArrivalTime as number;
          }
          const wetAreaChangePercent = wetAreaFinal > 0 ? ((t.wetArea as number) - wetAreaFinal) / wetAreaFinal * 100 : null;
          const volumeChangePercent = ((t.volume as number) - damSnapshots[damSnapshots.length - 1].volume) / damSnapshots[damSnapshots.length - 1].volume * 100;
          const baselineArrival = frontArrival.earliestArrivalTime;
          const frontArrivalShift = frontArrivalTime !== null && baselineArrival !== null ? frontArrivalTime - baselineArrival : null;
          const reasons: string[] = [];
          if (wetAreaChangePercent === null) reasons.push("Nominal final wet area is zero; wet-area change percent is undefined.");
          if (frontArrivalTime !== null && baselineArrival === null) reasons.push("No valid nominal gauge arrival is available; front-arrival shift is unavailable.");
          if (frontArrivalTime === null) reasons.push("frontArrivalTime was not supplied for this threshold row.");
          return {
            threshold: round(threshold), wetArea: round(t.wetArea as number), volume: round(t.volume as number),
            frontArrivalTime: frontArrivalTime === null ? null : round(frontArrivalTime),
            wetAreaChangePercent: wetAreaChangePercent === null ? null : round(wetAreaChangePercent),
            volumeChangePercent: round(volumeChangePercent),
            frontArrivalShift: frontArrivalShift === null ? null : round(frontArrivalShift),
            ...(reasons.length ? { reason: reasons.join(" ") } : {}),
          };
        });
        const wetChanges = rows.map(row => row.wetAreaChangePercent).filter((value): value is number => value !== null);
        const volumeChanges = rows.map(row => row.volumeChangePercent);
        const maxWet = wetChanges.length > 0 ? Math.max(...wetChanges.map(value => Math.abs(value))) : null;
        const maxVol = volumeChanges.length > 0 ? Math.max(...volumeChanges.map(value => Math.abs(value))) : null;
        thresholdSensitivity = {
          available: true, rows,
          maxAbsoluteWetAreaChangePercent: maxWet === null ? null : round(maxWet),
          maxAbsoluteVolumeChangePercent: maxVol === null ? null : round(maxVol),
        };
        const sensitivityFinding = `Threshold sensitivity for ${id}: ${rows.length} threshold(s) (${rows.map(row => round(row.threshold)).join(", ")}) vs nominal threshold ${round(wettingThreshold)}; max |wet-area change| ${maxWet === null ? "n/a" : `${round(maxWet)}%`}${maxVol === null ? "" : `, max |volume change| ${round(maxVol)}%`}; reconstruction "${reconstruction}".`;
        damFindings.push(sensitivityFinding);
        caseFindings.push(sensitivityFinding);
      }
    }
    if (!thresholdSensitivity.available && thresholdSensitivity.reason) {
      damFindings.push(thresholdSensitivity.reason);
      caseFindings.push(thresholdSensitivity.reason);
    }

    const damBreak: DamBreakResult = {
      analyticalInterval: { min: round(analyticalInterval.min), max: round(analyticalInterval.max) },
      reflectionTime: round(reflectionTime), gauges, frontArrival, snapshots: damRows,
      volumeDriftPercentMax: round(volumeDriftPercentMax), volumeDriftPercentFinal: round(volumeDriftPercentFinal),
      volumeConserved,
      wetAreaInitial: round(wetAreaInitial), wetAreaFinal: round(wetAreaFinal), wetAreaMin: round(wetAreaMin), wetAreaMax: round(wetAreaMax),
      wetAreaChangePercentFinal: wetAreaChangePercentFinal === null ? null : round(wetAreaChangePercentFinal),
      wetAreaChangePercentMax: wetAreaChangePercentMax === null ? null : round(wetAreaChangePercentMax),
      thresholdSensitivity,
    };
    caseResults.push({
      id, formulation, wettingThreshold: round(wettingThreshold), reconstruction, meshSize: meshSize === null ? null : round(meshSize),
      arrivalThreshold: round(arrivalThreshold), lakeAtRest, damBreak,
      findings: [...new Set(caseFindings)],
    });
    globalFindings.push(...caseFindings);
  }

  // Cross-case comparisons by formulation.
  const formulationsPresent = FORMULATIONS.filter(formulation => caseResults.some(item => item.formulation === formulation));
  const comparisons: FreeSurfaceComparison[] = formulationsPresent.map(formulation => {
    const group = caseResults.filter(item => item.formulation === formulation);
    const thresholds = [...new Set(group.map(item => item.wettingThreshold))];
    const reconstructions = [...new Set(group.map(item => item.reconstruction))];
    const meshSizes = group.map(item => item.meshSize);
    const wetAreaFinals = group.map(item => item.damBreak.wetAreaFinal);
    const wetAreaFinalMin = Math.min(...wetAreaFinals);
    const wetAreaFinalMax = Math.max(...wetAreaFinals);
    const wetAreaMean = wetAreaFinals.reduce((sum, value) => sum + value, 0) / wetAreaFinals.length;
    const wetAreaFinalSpreadPercent = wetAreaMean > 0 ? ((wetAreaFinalMax - wetAreaFinalMin) / wetAreaMean) * 100 : null;
    const volumeDrifts = group.map(item => item.damBreak.volumeDriftPercentMax);
    const volumeDriftMin = Math.min(...volumeDrifts);
    const volumeDriftMax = Math.max(...volumeDrifts);
    const thresholdsConsistent = thresholds.length <= 1;
    const reconstructionsConsistent = reconstructions.length <= 1;
    const allLakePreserved = group.every(item => item.lakeAtRest.preserved);
    const allVolumeConserved = group.every(item => item.damBreak.volumeConserved);
    const groupFindings: string[] = [];
    groupFindings.push(`Formulation ${formulation}: ${group.length} case(s) (${group.map(item => item.id).join(", ")}); wetting threshold(s) ${[...new Set(group.map(item => round(item.wettingThreshold)))].join(", ")}; reconstruction(s) ${reconstructions.map(value => `"${value}"`).join(", ")}; final wet-area spread ${wetAreaFinalSpreadPercent === null ? "n/a" : `${round(wetAreaFinalSpreadPercent)}%`} (${round(wetAreaFinalMin)}–${round(wetAreaFinalMax)}); max volume-drift range ${round(volumeDriftMin)}%–${round(volumeDriftMax)}%.`);
    if (!thresholdsConsistent || !reconstructionsConsistent) {
      groupFindings.push(`Cases for ${formulation} differ in wetting threshold and/or reconstruction method; wet-area and volume-drift differences may reflect threshold/reconstruction sensitivity rather than mesh dependence alone.`);
    }
    if (group.length > 1 && new Set(meshSizes.filter((value): value is number => value !== null)).size > 1 && thresholdsConsistent && reconstructionsConsistent) {
      groupFindings.push(`Cases for ${formulation} share one wetting threshold and reconstruction with multiple mesh sizes; final wet-area spread is ${wetAreaFinalSpreadPercent === null ? "n/a" : `${round(wetAreaFinalSpreadPercent)}%`} across meshes.`);
    } else if (group.length > 1 && new Set(meshSizes.filter((value): value is number => value !== null)).size <= 1) {
      groupFindings.push(`Cases for ${formulation} do not provide multiple distinct mesh sizes; mesh dependence is not assessed beyond the supplied case histories.`);
    } else if (group.length === 1) {
      groupFindings.push(`Only one case is supplied for ${formulation}; cross-case threshold and mesh comparisons are unavailable beyond its own history.`);
    }
    globalFindings.push(...groupFindings);
    return {
      formulation, caseIds: group.map(item => item.id), wettingThresholds: thresholds, reconstructions, meshSizes,
      thresholdsConsistent, reconstructionsConsistent, allLakeAtRestPreserved: allLakePreserved, allDamBreakVolumeConserved: allVolumeConserved,
      wetAreaFinalMin: round(wetAreaFinalMin), wetAreaFinalMax: round(wetAreaFinalMax),
      wetAreaFinalSpreadPercent: wetAreaFinalSpreadPercent === null ? null : round(wetAreaFinalSpreadPercent),
      volumeDriftPercentMaxMin: round(volumeDriftMin), volumeDriftPercentMaxMax: round(volumeDriftMax),
      findings: groupFindings,
    };
  });

  return {
    version: 1,
    cases: caseResults,
    comparisons,
    tolerances: {
      timeTolerance: round(timeTolerance), level: round(levelTolerance),
      lakeAtRestWetAreaPercent: round(lakeWetAreaTolerance), lakeAtRestVolumePercent: round(lakeVolumeTolerance),
      damBreakVolumePercent: round(damBreakVolumeTolerance),
    },
    findings: [...new Set(globalFindings)],
    formula: "Lake-at-rest drift: levelDrift = |level(t) - level(0)|; wet-area drift percent = 100 × |A_wet(t) - A_wet(0)|/A_wet(0); volume drift percent = 100 × |V(t) - V(0)|/V(0). A lake is preserved only when every snapshot is within level, wet-area and volume tolerances. Front arrival at a gauge is the first linear-interpolated time when level reaches arrivalThreshold (default wettingThreshold); only samples with time ≤ reflectionTime + timeTolerance are used, and times after reflectionTime are excluded explicitly. A valid arrival is within the analytical interval when min - timeTolerance ≤ arrivalTime ≤ max + timeTolerance. Dam-break volume drift percent = 100 × |V(t) - V(0)|/V(0) over snapshots; wet-area change percent = 100 × (A_wet(t) - A_wet(0))/A_wet(0) (null with reason when initial wet area is zero). Threshold sensitivity compares each supplied threshold row against the nominal final wet area and volume and reports front-arrival shifts against the earliest valid nominal gauge arrival.",
    assumptions: [
      "Shallow-water and two-fluid cases are described by explicit caller-supplied snapshots and gauge histories; each case states its formulation, positive wetting threshold, reconstruction method and optional arrival threshold and meshSize.",
      "Front arrival is detected from gauge level crossing arrivalThreshold (linear interpolation between the bracketing samples). Samples strictly after reflectionTime + timeTolerance are excluded from arrival detection and counted with their excluded time range; a crossing only visible after the cutoff is reported as excluded-after-reflection rather than accepted.",
      "The analytical front-arrival interval [min, max] is applicable only before reflected waves return at reflectionTime; a valid arrival compares with timeTolerance, and gauges that never arrive or arrive after reflection produce no within-interval claim.",
      "Lake-at-rest snapshots and dam-break snapshots are explicit histories with strictly increasing times. Lake preservation uses the first snapshot as reference and requires level, wet-area and volume drift within declared tolerances; dam-break volume conservation uses drift relative to the first snapshot within its own tolerance.",
      "Threshold sensitivity rows are alternative-threshold outputs for the same nominal case; wet-area/volume changes are reported relative to the nominal final snapshot, and arrival shifts relative to the earliest valid nominal gauge arrival, with missing values left null and reasons stated.",
      "Cross-case formulation comparisons are descriptive: wet-area and volume-drift spreads are reported with per-case thresholds, reconstruction methods and mesh sizes, and differing threshold/reconstruction settings are flagged before attributing differences to mesh dependence.",
    ],
    exclusions: [
      "No shallow-water, two-fluid, wetting/drying threshold, reconstruction or time integrator is run; no lake-at-rest or dam-break solution is computed from geometry or initial conditions.",
      "Wetting thresholds and reconstruction methods are declared labels used to report sensitivity and comparability; the tool does not re-threshold fields, reconstruct interfaces or infer thresholds from snapshots.",
      "Reflected-wave arrivals after reflectionTime are excluded rather than compared with the pre-reflection analytical interval; no wave-reflection model, gauge placement optimizer or analytical front-arrival formula is solved.",
      "Wet-area and volume histories are evaluated only at supplied snapshots; missing intermediate frames are not interpolated, and mesh dependence is limited to comparing supplied cases with different meshSize labels.",
      "Threshold sensitivity requires supplied alternative-threshold rows; when absent the result says unavailable instead of inventing threshold behavior. Nondimensional units are caller-supplied and are not converted.",
    ],
  };
}

export function freeSurfaceBenchmarkTool(): AppTool {
  return {
    name: "app__run_free_surface_benchmark",
    description:
      "Read-only free-surface and inundation benchmark validation for explicit shallow-water/two-fluid cases. Records each case's formulation, wetting threshold, reconstruction method and meshSize; checks lake-at-rest level/wet-area/volume drift preservation; detects gauge front arrivals by threshold crossing against an analytical interval while explicitly excluding samples after the reflected-wave cutoff; reports dam-break wet/volume history, volume drift, threshold-sensitivity rows and cross-case/formulation comparisons. Returns findings, formula, assumptions and exclusions; never solves, reconstructs fields or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["cases"],
      properties: {
        timeTolerance: { type: "number", minimum: 0 },
        tolerances: {
          type: "object", additionalProperties: false,
          properties: {
            level: { type: "number", minimum: 0 },
            lakeAtRestWetAreaPercent: { type: "number", minimum: 0 },
            lakeAtRestVolumePercent: { type: "number", minimum: 0 },
            damBreakVolumePercent: { type: "number", minimum: 0 },
          },
        },
        cases: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["formulation", "wettingThreshold", "reconstruction", "lakeAtRest", "damBreak"],
            properties: {
              id: { type: "string", minLength: 1 },
              formulation: { type: "string", enum: ["shallow-water", "two-fluid"] },
              wettingThreshold: { type: "number", exclusiveMinimum: 0 },
              reconstruction: { type: "string", minLength: 1 },
              meshSize: { type: "number", exclusiveMinimum: 0 },
              arrivalThreshold: { type: "number", exclusiveMinimum: 0 },
              lakeAtRest: {
                type: "object", additionalProperties: false, required: ["snapshots"],
                properties: {
                  snapshots: {
                    type: "array", minItems: 2, maxItems: 100000,
                    items: {
                      type: "object", additionalProperties: false, required: ["time", "level", "wetArea", "volume"],
                      properties: {
                        time: { type: "number" }, level: { type: "number" },
                        wetArea: { type: "number", exclusiveMinimum: 0 }, volume: { type: "number", exclusiveMinimum: 0 },
                      },
                    },
                  },
                },
              },
              damBreak: {
                type: "object", additionalProperties: false, required: ["gauges", "analyticalInterval", "reflectionTime", "snapshots"],
                properties: {
                  gauges: {
                    type: "array", minItems: 1, maxItems: 200,
                    items: {
                      type: "object", additionalProperties: false, required: ["location", "samples"],
                      properties: {
                        id: { type: "string", minLength: 1 },
                        location: { type: "number" },
                        samples: {
                          type: "array", minItems: 2, maxItems: 100000,
                          items: {
                            type: "object", additionalProperties: false, required: ["time", "level"],
                            properties: { time: { type: "number" }, level: { type: "number" } },
                          },
                        },
                      },
                    },
                  },
                  analyticalInterval: {
                    type: "object", additionalProperties: false, required: ["min", "max"],
                    properties: { min: { type: "number", minimum: 0 }, max: { type: "number", minimum: 0 } },
                  },
                  reflectionTime: { type: "number", exclusiveMinimum: 0 },
                  snapshots: {
                    type: "array", minItems: 2, maxItems: 100000,
                    items: {
                      type: "object", additionalProperties: false, required: ["time", "wetArea", "volume"],
                      properties: {
                        time: { type: "number" }, wetArea: { type: "number", minimum: 0 }, volume: { type: "number", exclusiveMinimum: 0 },
                      },
                    },
                  },
                  thresholdSensitivity: {
                    type: "array", maxItems: 100,
                    items: {
                      type: "object", additionalProperties: false, required: ["threshold", "wetArea", "volume"],
                      properties: {
                        threshold: { type: "number", exclusiveMinimum: 0 }, wetArea: { type: "number", minimum: 0 },
                        volume: { type: "number", exclusiveMinimum: 0 }, frontArrivalTime: { type: "number", minimum: 0 },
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
    invoke: async (args) => evaluateFreeSurfaceBenchmark(args as unknown as FreeSurfaceBenchmarkOptions),
  };
}
