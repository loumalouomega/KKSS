/**
 * Experimental sensor CSV alignment against a simulation series (pure,
 * Electron-free).
 *
 * Imports a two-or-more-column CSV (time, value, optional uncertainty),
 * applies linear calibration, converts declared units and time origin,
 * transforms a probe location between frames, resamples the sensor onto the
 * simulation's timestamps inside their shared time support, and reports
 * residuals (sensor - simulation) only over that support. Missing gaps and
 * reviewed exclusion intervals are reported, never hidden.
 */
import type { AppTool } from "../chat/appTools";
import { sensorCsvKernel } from "./kkssCore";

export interface SensorCsvRow {
  time: number;
  value: number;
  uncertainty?: number;
}

export interface AlignmentInterval {
  from: number;
  to: number;
  reason?: string;
}

export interface ProbeTransform {
  rotationDeg?: [number, number, number];
  translation?: [number, number, number];
  translationUnit?: string;
}

export interface ExperimentalAlignmentOptions {
  sensor: {
    csv: string;
    unit: string;
    timeUnit?: string;
    calibration?: { gain?: number; offset?: number };
    /** Additional constant standard uncertainty in calibrated sensor units. */
    uncertainty?: number;
    /** Sensor clock offset subtracted before converting to seconds. */
    timeOrigin?: number;
    probe?: [number, number, number];
    probeUnit?: string;
    coordinateTransform?: ProbeTransform;
  };
  simulation: {
    samples: Array<{ time: number; value: number }>;
    unit: string;
    timeUnit?: string;
    probe?: [number, number, number];
    probeUnit?: string;
  };
  /** Intervals in aligned seconds to exclude from both series (user-reviewed). */
  exclusions?: AlignmentInterval[];
  /** Sensor/simulation gaps longer than this many seconds are missing intervals; default 5 x median sensor step. */
  maxGap?: number;
}

export interface AlignedPoint {
  time: number;
  sensor: number;
  simulation: number;
  uncertainty: number;
  residual: number;
  interpolated: boolean;
}

export interface ExperimentalAlignment {
  version: 1;
  available: boolean;
  reason?: string;
  sharedSupport: { from: number; to: number; duration: number; unit: "s" };
  resampling: {
    sensorSamples: number;
    simulationSamples: number;
    targetSamples: number;
    aligned: number;
    exact: number;
    interpolated: number;
    skippedGap: number;
    skippedOutsideSensorRange: number;
    skippedExcluded: number;
    maxGapSeconds: number;
    missingIntervals: { source: "sensor" | "simulation"; from: number; to: number; duration: number; reason: string }[];
  };
  excluded: {
    intervals: Required<AlignmentInterval>[];
    sensorSamples: number;
    simulationSamples: number;
    targetSamples: number;
  };
  residual: {
    count: number;
    unit: string;
    meanOffset: number | null;
    rmse: number | null;
    maxAbsResidual: number | null;
    standardErrorOffset: number | null;
    meanUncertainty: number | null;
    withinOneSigmaFraction: number | null;
    points: AlignedPoint[];
    pointsTruncated: boolean;
  };
  probe: {
    sensorInput: [number, number, number];
    sensorUnit: string;
    sensorPositionM: [number, number, number];
    rotationDeg: [number, number, number];
    translationM: [number, number, number];
    transformedM: [number, number, number];
    transformed: [number, number, number];
    outputUnit: string;
    simulationInput?: [number, number, number];
    simulationUnit?: string;
    simulationPositionM?: [number, number, number];
    distance: number | null;
    distanceUnit?: string;
    distanceUnavailableReason?: string;
  } | null;
  probeUnavailableReason?: string;
  formula: string;
  inputs: {
    calibration: { gain: number; offset: number; constantUncertainty: number };
    sensorUnit: string;
    simulationUnit: string;
    valueConversion: number;
    timeOrigin: number;
    sensorTimeUnit: string;
    simulationTimeUnit: string;
    maxGapOption?: number;
  };
  assumptions: string[];
  exclusions: string[];
  findings: string[];
  suggestedExclusions: Required<AlignmentInterval>[];
}

const TIME_UNITS: Record<string, number> = { s: 1, ms: 0.001, min: 60 };

const VALUE_UNITS: Record<string, { dimension: string; factor: number }> = {
  m: { dimension: "length", factor: 1 },
  cm: { dimension: "length", factor: 0.01 },
  mm: { dimension: "length", factor: 0.001 },
  s: { dimension: "time", factor: 1 },
  ms: { dimension: "time", factor: 0.001 },
  min: { dimension: "time", factor: 60 },
  N: { dimension: "force", factor: 1 },
  kN: { dimension: "force", factor: 1000 },
  MN: { dimension: "force", factor: 1_000_000 },
  Pa: { dimension: "stress", factor: 1 },
  kPa: { dimension: "stress", factor: 1000 },
  MPa: { dimension: "stress", factor: 1_000_000 },
  GPa: { dimension: "stress", factor: 1_000_000_000 },
  kg: { dimension: "mass", factor: 1 },
  g: { dimension: "mass", factor: 0.001 },
  t: { dimension: "mass", factor: 1000 },
  tonne: { dimension: "mass", factor: 1000 },
  "m/s": { dimension: "velocity", factor: 1 },
  "mm/s": { dimension: "velocity", factor: 0.001 },
  "m/s^2": { dimension: "acceleration", factor: 1 },
  "mm/s^2": { dimension: "acceleration", factor: 0.001 },
  W: { dimension: "power", factor: 1 },
  kW: { dimension: "power", factor: 1000 },
  MW: { dimension: "power", factor: 1_000_000 },
  J: { dimension: "energy", factor: 1 },
  kJ: { dimension: "energy", factor: 1000 },
};

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const positive = (value: unknown): value is number => finite(value) && value > 0;

function csvCells(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') { current += '"'; i++; }
        else quoted = false;
      } else current += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { cells.push(current.trim()); current = ""; }
    else current += char;
  }
  if (quoted) throw new Error("Sensor CSV contains an unterminated quoted field.");
  cells.push(current.trim());
  return cells;
}

/** TypeScript oracle/fallback for the sensor CSV parser. */
export function parseSensorCsvTs(csv: string): SensorCsvRow[] {
  if (typeof csv !== "string" || !csv.trim()) throw new Error("sensor.csv must be a non-empty CSV string.");
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length < 2) throw new Error("Sensor CSV needs a header row and at least one data row.");
  if (lines.length > 100_001) throw new Error("Sensor CSV is limited to 100000 data rows.");
  const header = csvCells(lines[0]).map(cell => cell.toLowerCase());
  const timeIndex = header.indexOf("time");
  const valueIndex = header.indexOf("value");
  const uncertaintyIndex = header.indexOf("uncertainty");
  if (timeIndex < 0 || valueIndex < 0) throw new Error("Sensor CSV header needs time and value columns (optional uncertainty).");
  const rows: SensorCsvRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = csvCells(lines[i]);
    if (cells.length <= Math.max(timeIndex, valueIndex)) throw new Error(`Sensor CSV row ${i + 1} is missing a column.`);
    const time = Number(cells[timeIndex]);
    const value = Number(cells[valueIndex]);
    if (!finite(time) || !finite(value)) throw new Error(`Sensor CSV row ${i + 1} needs finite time and value numbers.`);
    let uncertainty: number | undefined;
    if (uncertaintyIndex >= 0) {
      if (cells[uncertaintyIndex] === "" || cells[uncertaintyIndex] === undefined) throw new Error(`Sensor CSV row ${i + 1} is missing uncertainty.`);
      uncertainty = Number(cells[uncertaintyIndex]);
      if (!nonNegative(uncertainty)) throw new Error(`Sensor CSV row ${i + 1} needs a non-negative finite uncertainty.`);
    }
    rows.push({ time, value, ...(uncertainty !== undefined ? { uncertainty } : {}) });
  }
  rows.sort((a, b) => a.time - b.time);
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].time <= rows[i - 1].time) throw new Error("Sensor CSV times must be distinct after sorting.");
  }
  return rows;
}

function parseSensorCsvWasm(csv: string): SensorCsvRow[] | undefined {
  const out = sensorCsvKernel(csv);
  if (!out || out.length === 0 || out.length % 3 !== 0) return undefined;
  const rows: SensorCsvRow[] = [];
  for (let i = 0; i < out.length; i += 3) {
    const time = out[i], value = out[i + 1], uncertainty = out[i + 2];
    rows.push(uncertainty < 0 ? { time, value } : { time, value, uncertainty });
  }
  return rows;
}

/** Parse a sensor CSV with header columns time,value and optional uncertainty. */
export function parseSensorCsv(csv: string): SensorCsvRow[] {
  if (typeof csv === "string" && csv.trim()) {
    const parsed = parseSensorCsvWasm(csv);
    if (parsed) return parsed;
  }
  return parseSensorCsvTs(csv);
}

/** Convert a value between compatible known units; identical unknown labels pass through with factor 1. */
export function convertValueUnit(value: number, from: string, to: string): { value: number; factor: number; dimension: string } {
  const a = from.trim(), b = to.trim();
  if (!a || !b) throw new Error("Units must be non-empty labels.");
  if (a === b) return { value, factor: 1, dimension: VALUE_UNITS[a]?.dimension ?? "unspecified" };
  const source = VALUE_UNITS[a], target = VALUE_UNITS[b];
  if (!source || !target) throw new Error(`Unsupported unit conversion from ${a} to ${b}; use matching known units.`);
  if (source.dimension !== target.dimension) throw new Error(`Units ${a} (${source.dimension}) and ${b} (${target.dimension}) are not compatible.`);
  const factor = source.factor / target.factor;
  return { value: value * factor, factor, dimension: source.dimension };
}

function timeFactor(unit: string): number {
  const factor = TIME_UNITS[unit.trim()];
  if (factor === undefined) throw new Error(`Unsupported time unit ${unit}; use s, ms or min.`);
  return factor;
}

function lengthFactor(unit: string): number {
  const info = VALUE_UNITS[unit.trim()];
  if (!info || info.dimension !== "length") throw new Error(`Unsupported length unit ${unit}; use m, cm or mm.`);
  return info.factor;
}

export function transformProbe(
  probe: [number, number, number],
  probeUnit: string,
  transform: ProbeTransform | undefined,
  outputUnit: string,
): { sensorPositionM: [number, number, number]; rotationDeg: [number, number, number]; translationM: [number, number, number]; transformedM: [number, number, number]; transformed: [number, number, number] } {
  if (!Array.isArray(probe) || probe.length !== 3 || !probe.every(finite)) throw new Error("sensor.probe must be three finite coordinates [x, y, z].");
  const factor = lengthFactor(probeUnit);
  const source: [number, number, number] = [probe[0] * factor, probe[1] * factor, probe[2] * factor];
  const rotationDeg: [number, number, number] = [0, 0, 0];
  const translationM: [number, number, number] = [0, 0, 0];
  if (transform !== undefined) {
    if (!transform || typeof transform !== "object" || Array.isArray(transform)) throw new Error("sensor.coordinateTransform must be an object.");
    if (transform.rotationDeg !== undefined) {
      if (!Array.isArray(transform.rotationDeg) || transform.rotationDeg.length !== 3 || !transform.rotationDeg.every(finite)) throw new Error("coordinateTransform.rotationDeg must be three finite angles [rx, ry, rz].");
      rotationDeg[0] = transform.rotationDeg[0]; rotationDeg[1] = transform.rotationDeg[1]; rotationDeg[2] = transform.rotationDeg[2];
    }
    if (transform.translation !== undefined) {
      if (!Array.isArray(transform.translation) || transform.translation.length !== 3 || !transform.translation.every(finite)) throw new Error("coordinateTransform.translation must be three finite numbers [dx, dy, dz].");
      const unit = transform.translationUnit ?? "m";
      const tFactor = lengthFactor(unit);
      translationM[0] = transform.translation[0] * tFactor;
      translationM[1] = transform.translation[1] * tFactor;
      translationM[2] = transform.translation[2] * tFactor;
    } else if (transform.translationUnit !== undefined) {
      lengthFactor(transform.translationUnit);
    }
  }
  const [rx, ry, rz] = rotationDeg.map(deg => deg * Math.PI / 180) as [number, number, number];
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  // R = Rz * Ry * Rx applied to a column vector.
  const x1 = source[0], y1 = cx * source[1] - sx * source[2], z1 = sx * source[1] + cx * source[2];
  const x2 = cy * x1 + sy * z1, y2 = y1, z2 = -sy * x1 + cy * z1;
  const x3 = cz * x2 - sz * y2, y3 = sz * x2 + cz * y2, z3 = z2;
  const transformedM: [number, number, number] = [x3 + translationM[0], y3 + translationM[1], z3 + translationM[2]];
  const outFactor = lengthFactor(outputUnit);
  const transformed: [number, number, number] = [transformedM[0] / outFactor, transformedM[1] / outFactor, transformedM[2] / outFactor];
  return { sensorPositionM: source, rotationDeg, translationM, transformedM, transformed };
}

function filterIntervals(samples: Array<{ time: number; value: number; uncertainty?: number }>, intervals: AlignmentInterval[]): { kept: typeof samples; removed: number } {
  const kept = samples.filter(sample => !intervals.some(interval => sample.time >= interval.from && sample.time <= interval.to));
  return { kept, removed: samples.length - kept.length };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function missingIntervals(times: number[], source: "sensor" | "simulation", maxGap: number): { source: "sensor" | "simulation"; from: number; to: number; duration: number; reason: string }[] {
  const out: { source: "sensor" | "simulation"; from: number; to: number; duration: number; reason: string }[] = [];
  for (let i = 1; i < times.length; i++) {
    const gap = times[i] - times[i - 1];
    if (gap > maxGap) out.push({ source, from: times[i - 1], to: times[i], duration: gap, reason: `gap of ${gap.toPrecision(5)} s exceeds maxGap ${maxGap.toPrecision(5)} s` });
  }
  return out;
}

function assessExperimentalAlignmentWith(
  options: ExperimentalAlignmentOptions,
  parseCsv: (csv: string) => SensorCsvRow[],
): ExperimentalAlignment {
  if (!options || typeof options !== "object" || !options.sensor || !options.simulation) throw new Error("sensor and simulation options are required.");
  const rawRows = parseCsv(options.sensor.csv);
  if (typeof options.sensor.unit !== "string" || !options.sensor.unit.trim()) throw new Error("sensor.unit must be a non-empty unit label.");
  if (typeof options.simulation.unit !== "string" || !options.simulation.unit.trim()) throw new Error("simulation.unit must be a non-empty unit label.");
  const sensorTimeUnit = options.sensor.timeUnit ?? "s";
  const simulationTimeUnit = options.simulation.timeUnit ?? "s";
  const sensorTimeFactor = timeFactor(sensorTimeUnit);
  const simulationTimeFactor = timeFactor(simulationTimeUnit);
  const timeOrigin = options.sensor.timeOrigin ?? 0;
  if (!finite(timeOrigin)) throw new Error("sensor.timeOrigin must be finite.");
  const gain = options.sensor.calibration?.gain ?? 1;
  const offset = options.sensor.calibration?.offset ?? 0;
  if (!finite(gain) || !finite(offset)) throw new Error("sensor.calibration gain and offset must be finite.");
  const constantUncertainty = options.sensor.uncertainty ?? 0;
  if (!nonNegative(constantUncertainty)) throw new Error("sensor.uncertainty must be a non-negative finite number.");
  const conversion = convertValueUnit(1, options.sensor.unit, options.simulation.unit);
  const valueFactor = conversion.factor;

  if (!Array.isArray(options.simulation.samples) || options.simulation.samples.length < 2) throw new Error("simulation.samples needs at least two {time, value} points.");
  if (options.simulation.samples.length > 100_000) throw new Error("simulation.samples is limited to 100000 points.");
  const simRaw = options.simulation.samples.map((sample, index) => {
    if (!sample || typeof sample !== "object" || Array.isArray(sample)) throw new Error(`simulation.samples[${index}] must be {time, value}.`);
    if (!finite(sample.time) || !finite(sample.value)) throw new Error(`simulation.samples[${index}] needs finite time and value.`);
    return { time: sample.time * simulationTimeFactor, value: sample.value };
  }).sort((a, b) => a.time - b.time);
  for (let i = 1; i < simRaw.length; i++) if (simRaw[i].time <= simRaw[i - 1].time) throw new Error("simulation sample times must be distinct after conversion.");

  const calibrationRows = rawRows.map(row => {
    const rawUncertainty = row.uncertainty ?? 0;
    const uncertainty = Math.sqrt((rawUncertainty * gain) ** 2 + constantUncertainty ** 2);
    return {
      time: (row.time - timeOrigin) * sensorTimeFactor,
      value: (gain * row.value + offset) * valueFactor,
      uncertainty: uncertainty * Math.abs(valueFactor),
    };
  }).sort((a, b) => a.time - b.time);
  for (let i = 1; i < calibrationRows.length; i++) if (calibrationRows[i].time <= calibrationRows[i - 1].time) throw new Error("Sensor sample times must be distinct after time-origin conversion.");

  const intervalsRaw = options.exclusions ?? [];
  if (!Array.isArray(intervalsRaw)) throw new Error("exclusions must be an array of {from, to, reason?} intervals.");
  if (intervalsRaw.length > 200) throw new Error("exclusions is limited to 200 intervals.");
  const intervals: Required<AlignmentInterval>[] = intervalsRaw.map((interval, index) => {
    if (!interval || typeof interval !== "object" || Array.isArray(interval)) throw new Error(`exclusions[${index}] must be an interval object.`);
    if (!finite(interval.from) || !finite(interval.to) || !(interval.from < interval.to)) throw new Error(`exclusions[${index}] needs finite from < to.`);
    if (interval.reason !== undefined && (typeof interval.reason !== "string" || interval.reason.length > 240)) throw new Error(`exclusions[${index}].reason must be at most 240 characters.`);
    return { from: interval.from, to: interval.to, reason: interval.reason?.trim() || "user-reviewed exclusion" };
  });

  const sensorFiltered = filterIntervals(calibrationRows, intervals);
  const simulationRemoved = simRaw.filter(sample => intervals.some(interval => sample.time >= interval.from && sample.time <= interval.to)).length;
  const simulation = simRaw.filter(sample => !intervals.some(interval => sample.time >= interval.from && sample.time <= interval.to));
  if (!sensorFiltered.kept.length) throw new Error("No sensor samples remain after calibration, time-origin conversion and exclusions.");
  if (!simulation.length) throw new Error("No simulation samples remain after exclusions.");
  const sensor = sensorFiltered.kept;
  const sensorTimes = sensor.map(row => row.time);
  const sensorMin = sensorTimes[0], sensorMax = sensorTimes[sensorTimes.length - 1];
  const simTimes = simulation.map(row => row.time);
  const simMin = simTimes[0], simMax = simTimes[simTimes.length - 1];
  const supportFrom = Math.max(sensorMin, simMin);
  const supportTo = Math.min(sensorMax, simMax);
  if (!(supportFrom < supportTo)) throw new Error("Sensor and simulation time ranges do not overlap after time-origin and exclusion handling.");

  const medianSensorStep = median(sensorTimes.slice(1).map((time, index) => time - sensorTimes[index]));
  const maxGapOption = options.maxGap;
  if (maxGapOption !== undefined && (!finite(maxGapOption) || maxGapOption <= 0)) throw new Error("maxGap must be a positive finite number of seconds.");
  const maxGap = maxGapOption ?? (medianSensorStep > 0 ? 5 * medianSensorStep : supportTo - supportFrom);

  const missing = [
    ...missingIntervals(sensorTimes, "sensor", maxGap).filter(gap => gap.to >= supportFrom && gap.from <= supportTo),
    ...missingIntervals(simTimes, "simulation", maxGap).filter(gap => gap.to >= supportFrom && gap.from <= supportTo),
  ];

  const points: AlignedPoint[] = [];
  let exact = 0, interpolated = 0, skippedGap = 0, skippedOutsideSensorRange = 0;
  const skippedExcluded = simRaw.filter(sample => sample.time >= supportFrom && sample.time <= supportTo && intervals.some(interval => sample.time >= interval.from && sample.time <= interval.to)).length;
  let sensorCursor = 0;
  for (const sample of simulation) {
    if (sample.time < supportFrom || sample.time > supportTo) continue;
    if (intervals.some(interval => sample.time >= interval.from && sample.time <= interval.to)) continue;
    if (!sensorTimes.length) { skippedOutsideSensorRange++; continue; }
    const eps = 1e-12 * Math.max(1, Math.abs(sample.time));
    while (sensorCursor + 1 < sensorTimes.length && sensorTimes[sensorCursor + 1] <= sample.time + eps) sensorCursor++;
    const left = sensor[sensorCursor];
    if (!left) { skippedOutsideSensorRange++; continue; }
    if (Math.abs(left.time - sample.time) <= eps) {
      points.push({ time: sample.time, sensor: left.value, simulation: sample.value, uncertainty: left.uncertainty ?? 0, residual: left.value - sample.value, interpolated: false });
      exact++;
      continue;
    }
    const right = sensor[sensorCursor + 1];
    if (!right || sample.time < left.time || sample.time > right.time) { skippedOutsideSensorRange++; continue; }
    const span = right.time - left.time;
    if (!(span > 0)) { skippedOutsideSensorRange++; continue; }
    if (span > maxGap) { skippedGap++; continue; }
    const fraction = (sample.time - left.time) / span;
    const sensorValue = left.value + fraction * (right.value - left.value);
    const uncertainty = Math.sqrt(((left.uncertainty ?? 0) * (1 - fraction)) ** 2 + ((right.uncertainty ?? 0) * fraction) ** 2);
    points.push({ time: sample.time, sensor: sensorValue, simulation: sample.value, uncertainty, residual: sensorValue - sample.value, interpolated: true });
    interpolated++;
  }

  const n = points.length;
  let residualStats: ExperimentalAlignment["residual"];
  if (n === 0) {
    residualStats = { count: 0, unit: options.simulation.unit, meanOffset: null, rmse: null, maxAbsResidual: null, standardErrorOffset: null, meanUncertainty: null, withinOneSigmaFraction: null, points: [], pointsTruncated: false };
  } else {
    const residuals = points.map(point => point.residual);
    const mean = residuals.reduce((sum, value) => sum + value, 0) / n;
    const variance = n > 1 ? residuals.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1) : null;
    const rmse = Math.sqrt(residuals.reduce((sum, value) => sum + value * value, 0) / n);
    const maxAbs = Math.max(...residuals.map(value => Math.abs(value)));
    const meanUncertainty = points.reduce((sum, point) => sum + point.uncertainty, 0) / n;
    const within = meanUncertainty > 0 ? points.filter(point => Math.abs(point.residual) <= point.uncertainty).length / n : null;
    residualStats = {
      count: n,
      unit: options.simulation.unit,
      meanOffset: mean,
      rmse,
      maxAbsResidual: maxAbs,
      standardErrorOffset: variance === null ? null : Math.sqrt(variance / n),
      meanUncertainty,
      withinOneSigmaFraction: within,
      points: points.slice(0, 5000),
      pointsTruncated: n > 5000,
    };
  }

  let probe: ExperimentalAlignment["probe"] = null;
  let probeUnavailableReason: string | undefined;
  if (options.sensor.probe === undefined) probeUnavailableReason = "sensor.probe was not supplied.";
  else {
    const sensorProbeUnit = options.sensor.probeUnit ?? "m";
    const outputUnit = options.simulation.probeUnit ?? "m";
    const transformed = transformProbe(options.sensor.probe, sensorProbeUnit, options.sensor.coordinateTransform, outputUnit);
    let simulationPositionM: [number, number, number] | undefined;
    let distance: number | null = null;
    let distanceUnavailableReason: string | undefined;
    if (options.simulation.probe !== undefined) {
      if (!Array.isArray(options.simulation.probe) || options.simulation.probe.length !== 3 || !options.simulation.probe.every(finite)) throw new Error("simulation.probe must be three finite coordinates [x, y, z].");
      const simUnit = options.simulation.probeUnit ?? "m";
      if (!VALUE_UNITS[simUnit.trim()] || VALUE_UNITS[simUnit.trim()].dimension !== "length") throw new Error(`Unsupported length unit ${simUnit}; use m, cm or mm.`);
      const simFactor = VALUE_UNITS[simUnit.trim()].factor;
      simulationPositionM = [options.simulation.probe[0] * simFactor, options.simulation.probe[1] * simFactor, options.simulation.probe[2] * simFactor];
      distance = Math.hypot(transformed.transformedM[0] - simulationPositionM[0], transformed.transformedM[1] - simulationPositionM[1], transformed.transformedM[2] - simulationPositionM[2]) / lengthFactor(outputUnit);
    } else {
      distanceUnavailableReason = "simulation.probe was not supplied; only the transformed sensor probe is reported.";
    }
    probe = {
      sensorInput: [...options.sensor.probe] as [number, number, number],
      sensorUnit: sensorProbeUnit,
      sensorPositionM: transformed.sensorPositionM,
      rotationDeg: transformed.rotationDeg,
      translationM: transformed.translationM,
      transformedM: transformed.transformedM,
      transformed: transformed.transformed,
      outputUnit,
      ...(options.simulation.probe !== undefined ? { simulationInput: [...options.simulation.probe] as [number, number, number], simulationUnit: options.simulation.probeUnit ?? "m" } : {}),
      ...(simulationPositionM ? { simulationPositionM } : {}),
      distance,
      distanceUnit: outputUnit,
      ...(distanceUnavailableReason ? { distanceUnavailableReason } : {}),
    };
  }

  const findings: string[] = [];
  if (n === 0) findings.push("No aligned points remained inside the shared support after exclusions and gap checks; residuals are unavailable.");
  if (missing.length) findings.push(`${missing.length} missing interval(s) exceed maxGap ${maxGap.toPrecision(5)} s; their spans were excluded from interpolation.`);
  if (intervals.length) findings.push(`${intervals.length} reviewed exclusion interval(s) removed ${sensorFiltered.removed} sensor and ${simulationRemoved} simulation sample(s).`);
  if (points.some(point => point.interpolated) && n > 0) findings.push(`${interpolated} aligned point(s) were linearly interpolated from sensor samples; no smoothing was applied.`);
  if (residualStats.count > 0 && residualStats.meanOffset !== null) findings.push(`Mean offset (sensor - simulation) is ${residualStats.meanOffset.toPrecision(6)} ${options.simulation.unit} over ${residualStats.count} aligned point(s) inside the shared support.`);
  if (residualStats.withinOneSigmaFraction === null && n > 0) findings.push("No uncertainty was supplied, so the within-one-sigma fraction is unavailable.");
  if (skippedOutsideSensorRange > 0) findings.push(`${skippedOutsideSensorRange} simulation target(s) inside shared support could not be bracketed by sensor samples.`);

  const suggestedExclusions: Required<AlignmentInterval>[] = missing.map(gap => ({
    from: gap.from,
    to: gap.to,
    reason: `${gap.source} gap: ${gap.reason}`,
  })).slice(0, 50);

  return {
    version: 1,
    available: n > 0,
    ...(n === 0 ? { reason: "No aligned points remain inside the shared support." } : {}),
    sharedSupport: { from: supportFrom, to: supportTo, duration: supportTo - supportFrom, unit: "s" },
    resampling: {
      sensorSamples: calibrationRows.length,
      simulationSamples: simRaw.length,
      targetSamples: simRaw.filter(sample => sample.time >= supportFrom && sample.time <= supportTo).length,
      aligned: n,
      exact,
      interpolated,
      skippedGap,
      skippedOutsideSensorRange,
      skippedExcluded,
      maxGapSeconds: maxGap,
      missingIntervals: missing,
    },
    excluded: {
      intervals,
      sensorSamples: sensorFiltered.removed,
      simulationSamples: simulationRemoved,
      targetSamples: skippedExcluded,
    },
    residual: residualStats,
    probe,
    ...(probeUnavailableReason ? { probeUnavailableReason } : {}),
    formula: "alignedTime_s = (rawTime - timeOrigin) * timeFactor; calibrated = gain * rawValue + offset; value_converted = calibrated * unitFactor; sensor at each simulation time inside the shared support is exact or linear interpolation between bracketing sensor samples when their span <= maxGap; residual = sensor - simulation; meanOffset = mean(residual); RMSE = sqrt(mean(residual^2)); standardError = sampleStdDev / sqrt(N).",
    inputs: {
      calibration: { gain, offset, constantUncertainty },
      sensorUnit: options.sensor.unit,
      simulationUnit: options.simulation.unit,
      valueConversion: valueFactor,
      timeOrigin,
      sensorTimeUnit,
      simulationTimeUnit,
      ...(maxGapOption !== undefined ? { maxGapOption } : {}),
    },
    assumptions: [
      "Sensor calibration is linear (gain * raw + offset) before unit conversion; no nonlinear calibration is inferred.",
      "Time is converted to seconds and sensor timeOrigin is subtracted before alignment; both series are assumed to share the same aligned clock after that shift.",
      "Sensor resampling is linear interpolation between bracketing samples only inside their shared support and only when the bracketing span does not exceed maxGap; no extrapolation, smoothing or filtering is applied.",
      "Probe coordinates use an active rotation Rz * Ry * Rx in degrees about the origin, then translation; lengths are converted through explicit units.",
      "Uncertainty is combined in quadrature from optional CSV uncertainty scaled by calibration gain and the constant sensor uncertainty; it is never inferred from residuals.",
    ],
    exclusions: [
      "Residuals are reported only over the shared support of the two time series.",
      "Missing intervals longer than maxGap skip interpolation rather than bridging the gap.",
      "Reviewed exclusion intervals are applied to both series before resampling; points outside the shared support are reported only by count.",
      "No unit is inferred from an unknown unit label; identical unit labels are treated as the same scale.",
    ],
    findings,
    suggestedExclusions,
  };
}

export function assessExperimentalAlignment(options: ExperimentalAlignmentOptions): ExperimentalAlignment {
  return assessExperimentalAlignmentWith(options, parseSensorCsv);
}

/** Oracle/fallback path using only the TypeScript CSV parser. */
export function assessExperimentalAlignmentTs(options: ExperimentalAlignmentOptions): ExperimentalAlignment {
  return assessExperimentalAlignmentWith(options, parseSensorCsvTs);
}

export function experimentalAlignmentTool(): AppTool {
  return {
    name: "app__run_experimental_alignment",
    description:
      "Read-only alignment of an experimental sensor CSV against a simulation {time, value} series. Imports CSV columns time,value,optional uncertainty; applies linear calibration and optional constant uncertainty, converts sensor/simulation value units and time units/timeOrigin, linearly resamples the sensor onto simulation timestamps only over their shared support inside maxGap (optional reviewed exclusions in aligned seconds), reports missing intervals and skipped points, transforms probe coordinates between frames (rotationDeg [rx,ry,rz] as Rz*Ry*Rx plus translation) and distance to an optional simulation probe, and computes residual mean offset (sensor - simulation), RMSE, max absolute residual, standard error and within-one-sigma fraction only over aligned points. Never extrapolates, smooths, filters or writes. Returns formula, assumptions, exclusions, findings and suggested exclusions for review.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["sensor", "simulation"],
      properties: {
        sensor: {
          type: "object", additionalProperties: false, required: ["csv", "unit"],
          properties: {
            csv: { type: "string", minLength: 1, description: "CSV text with header time,value and optional uncertainty; at most 100000 rows." },
            unit: { type: "string", minLength: 1, description: "Calibrated sensor value unit (e.g. N, kN, MPa, m, mm); matching unknown labels pass through." },
            timeUnit: { type: "string", enum: ["s", "ms", "min"] },
            calibration: {
              type: "object", additionalProperties: false,
              properties: { gain: { type: "number" }, offset: { type: "number" } },
            },
            uncertainty: { type: "number", minimum: 0, description: "Constant standard uncertainty in calibrated sensor units, combined in quadrature with any CSV uncertainty." },
            timeOrigin: { type: "number", description: "Sensor clock offset subtracted from raw time before converting to seconds." },
            probe: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
            probeUnit: { type: "string", description: "Length unit of probe (m, cm or mm); default m." },
            coordinateTransform: {
              type: "object", additionalProperties: false,
              properties: {
                rotationDeg: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                translation: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                translationUnit: { type: "string", description: "Length unit of translation (m, cm or mm); default m." },
              },
            },
          },
        },
        simulation: {
          type: "object", additionalProperties: false, required: ["samples", "unit"],
          properties: {
            samples: {
              type: "array", minItems: 2, maxItems: 100000,
              items: { type: "object", additionalProperties: false, required: ["time", "value"], properties: { time: { type: "number" }, value: { type: "number" } } },
            },
            unit: { type: "string", minLength: 1 },
            timeUnit: { type: "string", enum: ["s", "ms", "min"] },
            probe: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
            probeUnit: { type: "string", description: "Length unit of probe (m, cm or mm); default m." },
          },
        },
        exclusions: {
          type: "array", maxItems: 200,
          items: { type: "object", additionalProperties: false, required: ["from", "to"], properties: { from: { type: "number" }, to: { type: "number" }, reason: { type: "string" } } },
          description: "Reviewed exclusion intervals in aligned seconds; applied to both series before resampling.",
        },
        maxGap: { type: "number", exclusiveMinimum: 0, description: "Maximum interpolation span in seconds; default 5 x median sensor step." },
      },
    },
    invoke: async (args) => assessExperimentalAlignment(args as unknown as ExperimentalAlignmentOptions),
  };
}
