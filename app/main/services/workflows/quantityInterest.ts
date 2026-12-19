/**
 * Reusable quantities of interest over explicit region/sample datasets (pure,
 * Electron-free).
 *
 * Stores a measurement definition (logical region, coordinate frame, field
 * name/component, target unit, spatial reduction, time window and time
 * interpolation method) and replays it over one or more mesh datasets whose
 * logical regions may carry different mesh entity ids. Converts declared
 * linear units, applies weighted/unweighted/min/max/integral spatial
 * reductions, time-interpolates frame values by linear/nearest/exact rules,
 * and blocks cross-mesh comparisons with explicit reasons when a region is
 * missing, dimensions conflict or units are incompatible. Returns formulas,
 * inputs, exclusions and SI values; never reads files, solves or writes.
 */
import type { AppTool } from "../chat/appTools";

export type QuantityInterestFrame = "reference" | "deformed";
export type QuantityInterestReduction = "mean" | "weightedMean" | "integral" | "min" | "max";
export type QuantityInterestInterpolation = "linear" | "nearest" | "exact";

export interface QuantityInterestDefinitionInput {
  id: string;
  name?: string;
  region: string;
  frame: QuantityInterestFrame;
  dimensions: 2 | 3;
  field: string;
  component?: string;
  unit: string;
  reduction: QuantityInterestReduction;
  timeWindow: { start: number; end: number; includeStart?: boolean; includeEnd?: boolean };
  interpolation: QuantityInterestInterpolation;
}
export interface QuantityRegionInput {
  name: string;
  entityId: string | number;
}
export interface QuantitySampleInput {
  value: number;
  weight?: number;
}
export interface QuantityFieldRegionInput {
  region: string;
  samples: QuantitySampleInput[];
}
export interface QuantityFieldInput {
  name: string;
  component?: string;
  unit: string;
  frame?: QuantityInterestFrame;
  regions: QuantityFieldRegionInput[];
}
export interface QuantityFrameInput {
  time: number;
  fields: QuantityFieldInput[];
}
export interface QuantityDatasetInput {
  id: string;
  dimensions: 2 | 3;
  regions: QuantityRegionInput[];
  frames: QuantityFrameInput[];
}
export interface QuantityComparisonInput {
  definitionId: string;
  datasets: [string, string];
  tolerancePercent?: number;
}
export interface QuantityInterestOptions {
  definitions: QuantityInterestDefinitionInput[];
  datasets: QuantityDatasetInput[];
  comparisons?: QuantityComparisonInput[];
  timeTolerance?: number;
}

/** Linear unit conversions; temperature is deliberately excluded (affine offset). */
const UNITS: Record<string, { dimension: string; factor: number }> = {
  "1": { dimension: "dimensionless", factor: 1 },
  dimensionless: { dimension: "dimensionless", factor: 1 },
  "-": { dimension: "dimensionless", factor: 1 },
  Pa: { dimension: "pressure", factor: 1 },
  kPa: { dimension: "pressure", factor: 1e3 },
  MPa: { dimension: "pressure", factor: 1e6 },
  GPa: { dimension: "pressure", factor: 1e9 },
  bar: { dimension: "pressure", factor: 1e5 },
  "m/s": { dimension: "velocity", factor: 1 },
  "mm/s": { dimension: "velocity", factor: 1e-3 },
  "cm/s": { dimension: "velocity", factor: 1e-2 },
  m: { dimension: "length", factor: 1 },
  cm: { dimension: "length", factor: 1e-2 },
  mm: { dimension: "length", factor: 1e-3 },
  N: { dimension: "force", factor: 1 },
  kN: { dimension: "force", factor: 1e3 },
  MN: { dimension: "force", factor: 1e6 },
  "m^2": { dimension: "area", factor: 1 },
  "cm^2": { dimension: "area", factor: 1e-4 },
  "mm^2": { dimension: "area", factor: 1e-6 },
  "m^3": { dimension: "volume", factor: 1 },
  "cm^3": { dimension: "volume", factor: 1e-6 },
  "mm^3": { dimension: "volume", factor: 1e-9 },
};

export interface QuantityEvaluation {
  definitionId: string;
  datasetId: string;
  available: boolean;
  reason?: string;
  region: { name: string; entityId: string | number } | null;
  dimensions: number | null;
  frame: QuantityInterestFrame;
  field: { name: string; component: string | null; frame: QuantityInterestFrame } | null;
  reduction: QuantityInterestReduction;
  timeWindow: { start: number; end: number; includeStart: boolean; includeEnd: boolean };
  interpolation: QuantityInterestInterpolation;
  result: number | null;
  unit: string;
  siValue: number | null;
  unitConversion: { from: string; to: string; factor: number; dimension: string } | null;
  sourceUnits: string[];
  framesSelected: number;
  framesExcluded: number;
  selectedTimes: number[];
  usedTimes: number[];
  actualTimeRange: { start: number; end: number } | null;
  regionReductionByFrame: Array<{
    time: number;
    sampleCount: number;
    weightSum: number | null;
    sourceValue: number;
    convertedValue: number;
    sourceUnit: string;
    convertedUnit: string;
  }>;
  formula: string;
  inputs: {
    region: string;
    entityId: string | number | null;
    frame: QuantityInterestFrame;
    dimensions: number | null;
    field: string;
    component: string | null;
    sourceUnits: string[];
    targetUnit: string;
    reduction: QuantityInterestReduction;
    timeWindow: { start: number; end: number; includeStart: boolean; includeEnd: boolean };
    interpolation: QuantityInterestInterpolation;
  };
  exclusions: string[];
}
export interface QuantityComparison {
  definitionId: string;
  datasetIds: [string, string];
  available: boolean;
  comparable: boolean;
  blockedReasons: string[];
  tolerancePercent: number;
  values: Array<{
    datasetId: string;
    available: boolean;
    result: number | null;
    unit: string;
    siValue: number | null;
    entityId: string | number | null;
    dimensions: number | null;
  }>;
  difference: number | null;
  absoluteDifference: number | null;
  relativeDifferencePercent: number | null;
  withinTolerance: boolean | null;
  reason?: string;
}
export interface QuantityInterestReport {
  version: 1;
  definitions: Array<{
    id: string; name: string | null; region: string; frame: QuantityInterestFrame;
    dimensions: 2 | 3; field: string; component: string | null; unit: string;
    reduction: QuantityInterestReduction;
    timeWindow: { start: number; end: number; includeStart: boolean; includeEnd: boolean };
    interpolation: QuantityInterestInterpolation;
  }>;
  evaluations: QuantityEvaluation[];
  comparisons: QuantityComparison[];
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;

function parseString(value: unknown, path: string, maxLength = 120): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 120): string | null {
  if (value === undefined || value === null) return null;
  return parseString(value, path, maxLength);
}
function parseUnit(value: unknown, path: string): { unit: string; dimension: string; factor: number } {
  const unit = parseString(value, path, 40);
  const info = UNITS[unit];
  if (!info) throw new Error(`${path} uses unsupported unit "${unit}" (supported: ${Object.keys(UNITS).join(", ")}).`);
  return { unit, dimension: info.dimension, factor: info.factor };
}
function parseEntityId(value: unknown, path: string): string | number {
  if (typeof value === "string") return parseString(value, path, 120);
  if (finite(value)) return value;
  throw new Error(`${path} must be a non-empty string or finite number.`);
}
function parseComponent(value: unknown, path: string): string | null {
  return parseOptionalString(value, path, 120);
}

export function evaluateQuantityInterest(options: QuantityInterestOptions): QuantityInterestReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Quantity-interest arguments must be an object.");
  const timeTolerance = options.timeTolerance === undefined ? 1e-9 : options.timeTolerance;
  if (!nonNegative(timeTolerance)) throw new Error("timeTolerance must be a non-negative finite number.");

  if (!Array.isArray(options.definitions) || options.definitions.length < 1) throw new Error("definitions needs at least one definition.");
  if (options.definitions.length > 200) throw new Error("definitions is limited to 200 entries.");
  const definitionIds = new Set<string>();
  interface ParsedDefinition {
    id: string; name: string | null; region: string; frame: QuantityInterestFrame;
    dimensions: 2 | 3; field: string; component: string | null; unit: string;
    unitDimension: string; unitFactor: number; reduction: QuantityInterestReduction;
    timeWindow: { start: number; end: number; includeStart: boolean; includeEnd: boolean };
    interpolation: QuantityInterestInterpolation;
  }
  const definitions: ParsedDefinition[] = options.definitions.map((raw, index) => {
    const path = `definitions[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 100);
    if (definitionIds.has(id)) throw new Error(`Duplicate definition id "${id}".`);
    definitionIds.add(id);
    const name = parseOptionalString(record.name, `${path}.name`, 160);
    const region = parseString(record.region, `${path}.region`, 120);
    if (record.frame !== "reference" && record.frame !== "deformed") throw new Error(`${path}.frame must be reference or deformed.`);
    const frame = record.frame as QuantityInterestFrame;
    if (record.dimensions !== 2 && record.dimensions !== 3) throw new Error(`${path}.dimensions must be 2 or 3.`);
    const dimensions = record.dimensions as 2 | 3;
    const field = parseString(record.field, `${path}.field`, 120);
    const component = parseComponent(record.component, `${path}.component`);
    const unitInfo = parseUnit(record.unit, `${path}.unit`);
    if (!["mean", "weightedMean", "integral", "min", "max"].includes(record.reduction as string)) throw new Error(`${path}.reduction must be mean, weightedMean, integral, min or max.`);
    const reduction = record.reduction as QuantityInterestReduction;
    if (!record.timeWindow || typeof record.timeWindow !== "object" || Array.isArray(record.timeWindow)) throw new Error(`${path}.timeWindow must be an object.`);
    const tw = record.timeWindow as unknown as Record<string, unknown>;
    if (!finite(tw.start) || !finite(tw.end) || (tw.start as number) > (tw.end as number)) throw new Error(`${path}.timeWindow requires finite start <= end.`);
    const parseWindowBool = (value: unknown, key: string, fallback: boolean): boolean => {
      if (value === undefined) return fallback;
      if (typeof value !== "boolean") throw new Error(`${path}.timeWindow.${key} must be a boolean when given.`);
      return value;
    };
    const includeStart = parseWindowBool(tw.includeStart, "includeStart", true);
    const includeEnd = parseWindowBool(tw.includeEnd, "includeEnd", true);
    if (!["linear", "nearest", "exact"].includes(record.interpolation as string)) throw new Error(`${path}.interpolation must be linear, nearest or exact.`);
    const interpolation = record.interpolation as QuantityInterestInterpolation;
    return {
      id, name, region, frame, dimensions, field, component, unit: unitInfo.unit,
      unitDimension: unitInfo.dimension, unitFactor: unitInfo.factor, reduction,
      timeWindow: { start: tw.start as number, end: tw.end as number, includeStart, includeEnd },
      interpolation,
    };
  });

  if (!Array.isArray(options.datasets) || options.datasets.length < 1) throw new Error("datasets needs at least one dataset.");
  if (options.datasets.length > 200) throw new Error("datasets is limited to 200 entries.");
  const datasetIds = new Set<string>();
  interface ParsedSample { value: number; weight?: number; }
  interface ParsedField { name: string; component: string | null; unit: string; unitDimension: string; unitFactor: number; frame: QuantityInterestFrame; regions: Map<string, ParsedSample[]>; }
  interface ParsedFrame { time: number; fields: ParsedField[]; }
  interface ParsedDataset { id: string; dimensions: 2 | 3; regions: Map<string, string | number>; frames: ParsedFrame[]; }
  const datasets: ParsedDataset[] = options.datasets.map((raw, index) => {
    const path = `datasets[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 100);
    if (datasetIds.has(id)) throw new Error(`Duplicate dataset id "${id}".`);
    datasetIds.add(id);
    if (record.dimensions !== 2 && record.dimensions !== 3) throw new Error(`${path}.dimensions must be 2 or 3.`);
    const dimensions = record.dimensions as 2 | 3;
    if (!Array.isArray(record.regions) || record.regions.length < 1) throw new Error(`${path}.regions needs at least one region.`);
    if (record.regions.length > 500) throw new Error(`${path}.regions is limited to 500 entries.`);
    const regions = new Map<string, string | number>();
    record.regions.forEach((rawRegion, rIndex) => {
      const rPath = `${path}.regions[${rIndex}]`;
      if (!rawRegion || typeof rawRegion !== "object" || Array.isArray(rawRegion)) throw new Error(`${rPath} must be an object.`);
      const r = rawRegion as unknown as Record<string, unknown>;
      const name = parseString(r.name, `${rPath}.name`, 120);
      if (regions.has(name)) throw new Error(`${path}.regions repeats region name "${name}".`);
      regions.set(name, parseEntityId(r.entityId, `${rPath}.entityId`));
    });
    if (!Array.isArray(record.frames) || record.frames.length < 1) throw new Error(`${path}.frames needs at least one frame.`);
    if (record.frames.length > 2000) throw new Error(`${path}.frames is limited to 2000 entries.`);
    let previousTime: number | null = null;
    const frames: ParsedFrame[] = record.frames.map((rawFrame, fIndex) => {
      const fPath = `${path}.frames[${fIndex}]`;
      if (!rawFrame || typeof rawFrame !== "object" || Array.isArray(rawFrame)) throw new Error(`${fPath} must be an object.`);
      const f = rawFrame as unknown as Record<string, unknown>;
      if (!finite(f.time)) throw new Error(`${fPath}.time must be a finite number.`);
      const time = f.time as number;
      if (previousTime !== null && time <= previousTime) throw new Error(`${path}.frames times must be strictly increasing.`);
      previousTime = time;
      if (!Array.isArray(f.fields) || f.fields.length < 1) throw new Error(`${fPath}.fields needs at least one field.`);
      if (f.fields.length > 100) throw new Error(`${fPath}.fields is limited to 100 entries.`);
      const seenFields = new Set<string>();
      const fields: ParsedField[] = f.fields.map((rawField, fi) => {
        const fieldPath = `${fPath}.fields[${fi}]`;
        if (!rawField || typeof rawField !== "object" || Array.isArray(rawField)) throw new Error(`${fieldPath} must be an object.`);
        const fieldRecord = rawField as unknown as Record<string, unknown>;
        const name = parseString(fieldRecord.name, `${fieldPath}.name`, 120);
        const component = parseComponent(fieldRecord.component, `${fieldPath}.component`);
        const unitInfo = parseUnit(fieldRecord.unit, `${fieldPath}.unit`);
        const frame = fieldRecord.frame === undefined ? "reference" : fieldRecord.frame;
        if (frame !== "reference" && frame !== "deformed") throw new Error(`${fieldPath}.frame must be reference or deformed when given.`);
        const fieldKey = `${name}|${component ?? ""}|${frame}`;
        if (seenFields.has(fieldKey)) throw new Error(`${fPath}.fields repeats field "${name}" (component ${component ?? "none"}, frame ${frame}).`);
        seenFields.add(fieldKey);
        if (!Array.isArray(fieldRecord.regions) || fieldRecord.regions.length < 1) throw new Error(`${fieldPath}.regions needs at least one region entry.`);
        if (fieldRecord.regions.length > 500) throw new Error(`${fieldPath}.regions is limited to 500 entries.`);
        const fieldRegions = new Map<string, ParsedSample[]>();
        fieldRecord.regions.forEach((rawRegion, ri) => {
          const regPath = `${fieldPath}.regions[${ri}]`;
          if (!rawRegion || typeof rawRegion !== "object" || Array.isArray(rawRegion)) throw new Error(`${regPath} must be an object.`);
          const regRecord = rawRegion as unknown as Record<string, unknown>;
          const regionName = parseString(regRecord.region, `${regPath}.region`, 120);
          if (fieldRegions.has(regionName)) throw new Error(`${fieldPath}.regions repeats region "${regionName}".`);
          if (!Array.isArray(regRecord.samples) || regRecord.samples.length < 1) throw new Error(`${regPath}.samples needs at least one sample.`);
          if (regRecord.samples.length > 100000) throw new Error(`${regPath}.samples is limited to 100000 entries.`);
          const samples: ParsedSample[] = regRecord.samples.map((rawSample, si) => {
            const sPath = `${regPath}.samples[${si}]`;
            if (!rawSample || typeof rawSample !== "object" || Array.isArray(rawSample)) throw new Error(`${sPath} must be an object.`);
            const s = rawSample as unknown as Record<string, unknown>;
            if (!finite(s.value)) throw new Error(`${sPath}.value must be a finite number.`);
            let weight: number | undefined;
            if (s.weight !== undefined) {
              if (!finite(s.weight) || (s.weight as number) < 0) throw new Error(`${sPath}.weight must be a non-negative finite number when given.`);
              weight = s.weight as number;
            }
            return { value: s.value as number, ...(weight !== undefined ? { weight } : {}) };
          });
          fieldRegions.set(regionName, samples);
        });
        return { name, component, unit: unitInfo.unit, unitDimension: unitInfo.dimension, unitFactor: unitInfo.factor, frame: frame as QuantityInterestFrame, regions: fieldRegions };
      });
      return { time, fields };
    });
    return { id, dimensions, regions, frames };
  });

  const evaluations: QuantityEvaluation[] = [];
  const evaluationByKey = new Map<string, QuantityEvaluation>();
  const findings: string[] = [];
  for (const definition of definitions) {
    for (const dataset of datasets) {
      const window = definition.timeWindow;
      const formulaBase = `Spatial reduction "${definition.reduction}" over region "${definition.region}" samples of field "${definition.field}"${definition.component ? ` component "${definition.component}"` : ""} in ${definition.frame} frame, converted to ${definition.unit}; then temporal interpolation "${definition.interpolation}" over timeWindow [${window.start}, ${window.end}]${window.includeStart ? " (inclusive start)" : " (exclusive start)"}${window.includeEnd ? " (inclusive end)" : " (exclusive end)"}.`;
      const exclusions: string[] = [];
      const buildUnavailable = (reason: string, regionEntity: { name: string; entityId: string | number } | null = null): QuantityEvaluation => ({
        definitionId: definition.id, datasetId: dataset.id, available: false, reason,
        region: regionEntity, dimensions: dataset.dimensions, frame: definition.frame,
        field: { name: definition.field, component: definition.component, frame: definition.frame },
        reduction: definition.reduction, timeWindow: window, interpolation: definition.interpolation,
        result: null, unit: definition.unit, siValue: null, unitConversion: null, sourceUnits: [],
        framesSelected: 0, framesExcluded: 0, selectedTimes: [], usedTimes: [], actualTimeRange: null,
        regionReductionByFrame: [],
        formula: `${formulaBase} Result is unavailable: ${reason}`,
        inputs: {
          region: definition.region, entityId: regionEntity?.entityId ?? null, frame: definition.frame,
          dimensions: dataset.dimensions, field: definition.field, component: definition.component,
          sourceUnits: [], targetUnit: definition.unit, reduction: definition.reduction,
          timeWindow: window, interpolation: definition.interpolation,
        },
        exclusions: [reason],
      });
      const put = (row: QuantityEvaluation) => {
        evaluations.push(row);
        evaluationByKey.set(`${definition.id}|${dataset.id}`, row);
      };
      if (dataset.dimensions !== definition.dimensions) {
        put(buildUnavailable(`Dataset dimensions ${dataset.dimensions} do not match definition dimensions ${definition.dimensions}.`));
        continue;
      }
      if (!dataset.regions.has(definition.region)) {
        put(buildUnavailable(`Region "${definition.region}" is missing from dataset "${dataset.id}".`));
        continue;
      }
      const regionEntity = { name: definition.region, entityId: dataset.regions.get(definition.region) as string | number };
      const selectedFrames = dataset.frames.filter(frame => {
        const afterStart = window.includeStart ? frame.time >= window.start : frame.time > window.start;
        const beforeEnd = window.includeEnd ? frame.time <= window.end : frame.time < window.end;
        return afterStart && beforeEnd;
      });
      const framesExcluded = dataset.frames.length - selectedFrames.length;
      if (framesExcluded > 0) exclusions.push(`${framesExcluded} frame(s) outside timeWindow [${window.start}, ${window.end}] excluded.`);
      if (selectedFrames.length === 0) {
        const reason = `No frames fall inside timeWindow [${window.start}, ${window.end}] for dataset "${dataset.id}".`;
        const row = buildUnavailable(reason, regionEntity);
        row.framesExcluded = framesExcluded;
        row.exclusions = [...new Set([...exclusions, reason])];
        put(row);
        continue;
      }

      const regionRows: QuantityEvaluation["regionReductionByFrame"] = [];
      const sourceUnits = new Set<string>();
      let unavailableReason: string | null = null;
      const frameValues: Array<{ time: number; convertedValue: number; sourceValue: number; sourceUnit: string; sampleCount: number; weightSum: number | null }> = [];
      for (const frame of selectedFrames) {
        const field = frame.fields.find(entry => entry.name === definition.field && entry.component === definition.component && entry.frame === definition.frame);
        if (!field) {
          exclusions.push(`Frame t=${frame.time} has no field "${definition.field}"${definition.component ? ` component "${definition.component}"` : ""} in ${definition.frame} frame.`);
          continue;
        }
        if (field.unitDimension !== definition.unitDimension) {
          unavailableReason = `Field unit "${field.unit}" (${field.unitDimension}) is incompatible with definition unit "${definition.unit}" (${definition.unitDimension}).`;
          break;
        }
        const samples = field.regions.get(definition.region);
        if (!samples) {
          exclusions.push(`Frame t=${frame.time} field "${definition.field}" has no region "${definition.region}" entry.`);
          continue;
        }
        const needWeights = definition.reduction === "weightedMean" || definition.reduction === "integral";
        let weightSum: number | null = null;
        let rawValue: number;
        if (needWeights) {
          if (samples.some(sample => sample.weight === undefined)) {
            unavailableReason = `Reduction "${definition.reduction}" requires a weight on every sample in frame t=${frame.time} region "${definition.region}".`;
            break;
          }
          weightSum = samples.reduce((sum, sample) => sum + (sample.weight as number), 0);
          if (!(weightSum > 0)) {
            unavailableReason = `Sample weights sum to ${weightSum} (must be > 0) in frame t=${frame.time} region "${definition.region}".`;
            break;
          }
        }
        switch (definition.reduction) {
          case "mean": rawValue = samples.reduce((sum, sample) => sum + sample.value, 0) / samples.length; break;
          case "weightedMean": rawValue = samples.reduce((sum, sample) => sum + sample.value * (sample.weight as number), 0) / (weightSum as number); break;
          case "integral": rawValue = samples.reduce((sum, sample) => sum + sample.value * (sample.weight as number), 0); break;
          case "min": rawValue = Math.min(...samples.map(sample => sample.value)); break;
          case "max": rawValue = Math.max(...samples.map(sample => sample.value)); break;
        }
        const conversion = field.unitFactor / definition.unitFactor;
        const converted = rawValue * conversion;
        sourceUnits.add(field.unit);
        const row = {
          time: round(frame.time), sampleCount: samples.length, weightSum: weightSum === null ? null : round(weightSum),
          sourceValue: round(rawValue), convertedValue: round(converted), sourceUnit: field.unit, convertedUnit: definition.unit,
        };
        regionRows.push(row);
        frameValues.push({ time: frame.time, convertedValue: converted, sourceValue: rawValue, sourceUnit: field.unit, sampleCount: samples.length, weightSum });
      }
      if (unavailableReason) {
        const row = buildUnavailable(unavailableReason, regionEntity);
        row.framesExcluded = framesExcluded;
        row.exclusions = [...new Set([...exclusions, unavailableReason])];
        put(row);
        continue;
      }
      if (frameValues.length === 0) {
        const reason = `No frame inside timeWindow [${window.start}, ${window.end}] contains usable field "${definition.field}"${definition.component ? ` component "${definition.component}"` : ""} in ${definition.frame} frame and region "${definition.region}".`;
        const row = buildUnavailable(reason, regionEntity);
        row.framesExcluded = framesExcluded;
        row.exclusions = [...new Set([...exclusions, reason])];
        put(row);
        continue;
      }
      const sortedFrames = [...frameValues].sort((a, b) => a.time - b.time);
      let resultValue: number;
      let usedTimes: number[];
      const selectedTimes = sortedFrames.map(row => round(row.time));
      if (definition.interpolation === "linear") {
        if (sortedFrames.length === 1) {
          resultValue = sortedFrames[0].convertedValue;
        } else {
          const span = sortedFrames[sortedFrames.length - 1].time - sortedFrames[0].time;
          if (span <= 1e-15) {
            resultValue = sortedFrames.reduce((sum, row) => sum + row.convertedValue, 0) / sortedFrames.length;
          } else {
            let integral = 0;
            for (let i = 0; i < sortedFrames.length - 1; i++) {
              const a = sortedFrames[i];
              const b = sortedFrames[i + 1];
              integral += 0.5 * (a.convertedValue + b.convertedValue) * (b.time - a.time);
            }
            resultValue = integral / span;
          }
        }
        usedTimes = selectedTimes;
      } else if (definition.interpolation === "nearest") {
        const midpoint = (window.start + window.end) / 2;
        let best = sortedFrames[0];
        for (const row of sortedFrames.slice(1)) {
          if (Math.abs(row.time - midpoint) < Math.abs(best.time - midpoint)) best = row;
        }
        resultValue = best.convertedValue;
        usedTimes = [round(best.time)];
        if (sortedFrames.length > 1) exclusions.push(`Nearest interpolation selected frame t=${round(best.time)} closest to window midpoint ${round(midpoint)}; ${sortedFrames.length - 1} other selected frame(s) not used.`);
      } else {
        const startFrame = sortedFrames.find(row => Math.abs(row.time - window.start) <= timeTolerance);
        const endFrame = sortedFrames.find(row => Math.abs(row.time - window.end) <= timeTolerance);
        if (!startFrame || !endFrame) {
          const missing: string[] = [];
          if (!startFrame) missing.push(`start ${window.start}`);
          if (!endFrame) missing.push(`end ${window.end}`);
          const reason = `Interpolation "exact" requires frames at both timeWindow boundaries; missing ${missing.join(" and ")} frame(s) in dataset "${dataset.id}" (tolerance ${timeTolerance}).`;
          const row = buildUnavailable(reason, regionEntity);
          row.framesExcluded = framesExcluded;
          row.exclusions = [...new Set([...exclusions, reason])];
          put(row);
          continue;
        }
        resultValue = Math.abs(window.start - window.end) <= timeTolerance ? startFrame.convertedValue : (startFrame.convertedValue + endFrame.convertedValue) / 2;
        usedTimes = Math.abs(window.start - window.end) <= timeTolerance ? [round(startFrame.time)] : [round(startFrame.time), round(endFrame.time)];
      }
      const uniqueUnits = [...sourceUnits].sort();
      const unitConversion = uniqueUnits.length === 1
        ? {
          from: uniqueUnits[0], to: definition.unit,
          factor: round(UNITS[uniqueUnits[0]].factor / definition.unitFactor),
          dimension: definition.unitDimension,
        }
        : null;
      if (uniqueUnits.length > 1) exclusions.push(`Selected frames used multiple source units (${uniqueUnits.join(", ")}); each frame was converted to ${definition.unit} before temporal interpolation.`);
      const actualTimeRange = usedTimes.length > 0 ? { start: Math.min(...usedTimes), end: Math.max(...usedTimes) } : null;
      const evalRow: QuantityEvaluation = {
        definitionId: definition.id, datasetId: dataset.id, available: true,
        region: regionEntity, dimensions: dataset.dimensions, frame: definition.frame,
        field: { name: definition.field, component: definition.component, frame: definition.frame },
        reduction: definition.reduction, timeWindow: window, interpolation: definition.interpolation,
        result: round(resultValue), unit: definition.unit,
        siValue: round(round(resultValue) * definition.unitFactor),
        unitConversion, sourceUnits: uniqueUnits,
        framesSelected: selectedFrames.length, framesExcluded,
        selectedTimes, usedTimes, actualTimeRange,
        regionReductionByFrame: regionRows,
        formula: `${formulaBase} ${definition.interpolation === "linear" ? (sortedFrames.length <= 1 ? "Linear interpolation with one selected frame returns that frame value." : "Result = trapezoidal time average Σ 0.5(v_i + v_{i+1})(t_{i+1} − t_i) / (t_last − t_first) over selected frames.") : definition.interpolation === "nearest" ? "Nearest interpolation returns the selected frame value closest to the window midpoint (ties earliest)." : "Exact interpolation averages the frame values at the window start and end (or uses the single frame when start=end)."} Unit conversion factor per frame = sourceUnitFactor / targetUnitFactor; SI value = result × targetUnitFactor.`,
        inputs: {
          region: definition.region, entityId: regionEntity.entityId, frame: definition.frame,
          dimensions: dataset.dimensions, field: definition.field, component: definition.component,
          sourceUnits: uniqueUnits, targetUnit: definition.unit, reduction: definition.reduction,
          timeWindow: window, interpolation: definition.interpolation,
        },
        exclusions: [...new Set(exclusions)],
      };
      put(evalRow);
    }
  }

  // Comparisons.
  const comparisonsInput: Array<{ definitionId: string; datasets: [string, string]; tolerancePercent: number }> = [];
  if (options.comparisons === undefined) {
    for (const definition of definitions) {
      for (let i = 0; i < datasets.length; i++) {
        for (let j = i + 1; j < datasets.length; j++) {
          comparisonsInput.push({ definitionId: definition.id, datasets: [datasets[i].id, datasets[j].id], tolerancePercent: 1e-5 });
        }
      }
    }
  } else {
    if (!Array.isArray(options.comparisons)) throw new Error("comparisons must be an array when given.");
    if (options.comparisons.length > 500) throw new Error("comparisons is limited to 500 entries.");
    const seenPairs = new Set<string>();
    options.comparisons.forEach((raw, index) => {
      const path = `comparisons[${index}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
      const record = raw as unknown as Record<string, unknown>;
      const definitionId = parseString(record.definitionId, `${path}.definitionId`, 100);
      if (!definitionIds.has(definitionId)) throw new Error(`${path}.definitionId references unknown definition "${definitionId}".`);
      if (!Array.isArray(record.datasets) || record.datasets.length !== 2) throw new Error(`${path}.datasets must contain exactly two dataset ids.`);
      const a = parseString(record.datasets[0], `${path}.datasets[0]`, 100);
      const b = parseString(record.datasets[1], `${path}.datasets[1]`, 100);
      if (!datasetIds.has(a)) throw new Error(`${path}.datasets references unknown dataset "${a}".`);
      if (!datasetIds.has(b)) throw new Error(`${path}.datasets references unknown dataset "${b}".`);
      if (a === b) throw new Error(`${path}.datasets must reference two distinct datasets.`);
      const pairKey = `${definitionId}|${a}|${b}`;
      if (seenPairs.has(pairKey)) throw new Error(`comparisons repeats definition "${definitionId}" pair (${a}, ${b}).`);
      seenPairs.add(pairKey);
      const tolerancePercent = record.tolerancePercent === undefined ? 1e-5 : record.tolerancePercent;
      if (!nonNegative(tolerancePercent)) throw new Error(`${path}.tolerancePercent must be a non-negative finite number.`);
      comparisonsInput.push({ definitionId, datasets: [a, b], tolerancePercent: tolerancePercent as number });
    });
  }

  const comparisons: QuantityComparison[] = comparisonsInput.map(item => {
    const evalA = evaluationByKey.get(`${item.definitionId}|${item.datasets[0]}`) as QuantityEvaluation;
    const evalB = evaluationByKey.get(`${item.definitionId}|${item.datasets[1]}`) as QuantityEvaluation;
    const blockedReasons: string[] = [];
    if (!evalA.available) blockedReasons.push(`Dataset "${item.datasets[0]}" unavailable: ${evalA.reason}`);
    if (!evalB.available) blockedReasons.push(`Dataset "${item.datasets[1]}" unavailable: ${evalB.reason}`);
    const values = [evalA, evalB].map((row, index) => ({
      datasetId: item.datasets[index], available: row.available, result: row.result,
      unit: row.unit, siValue: row.siValue, entityId: row.region?.entityId ?? null, dimensions: row.dimensions,
    }));
    if (blockedReasons.length > 0) {
      return {
        definitionId: item.definitionId, datasetIds: item.datasets, available: true, comparable: false,
        blockedReasons, tolerancePercent: item.tolerancePercent, values,
        difference: null, absoluteDifference: null, relativeDifferencePercent: null, withinTolerance: null,
        reason: `Comparison blocked: ${blockedReasons.join(" ")}`,
      };
    }
    const a = evalA.result as number;
    const b = evalB.result as number;
    const difference = b - a;
    const absoluteDifference = Math.abs(difference);
    const scale = Math.max(Math.abs(a), Math.abs(b));
    let relativeDifferencePercent: number | null = null;
    let withinTolerance: boolean;
    let reason: string | undefined;
    if (scale <= 1e-12) {
      withinTolerance = absoluteDifference <= 1e-12;
      reason = `Both values are near zero; relative difference is undefined (absolute difference ${round(absoluteDifference)}).`;
    } else {
      relativeDifferencePercent = (difference / scale) * 100;
      withinTolerance = Math.abs(relativeDifferencePercent) <= item.tolerancePercent;
      if (!withinTolerance) reason = `Relative difference |${round(Math.abs(relativeDifferencePercent))}%| exceeds tolerance ${item.tolerancePercent}%.`;
    }
    return {
      definitionId: item.definitionId, datasetIds: item.datasets, available: true, comparable: true,
      blockedReasons: [], tolerancePercent: item.tolerancePercent, values,
      difference: round(difference), absoluteDifference: round(absoluteDifference),
      relativeDifferencePercent: relativeDifferencePercent === null ? null : round(relativeDifferencePercent),
      withinTolerance, ...(reason ? { reason } : {}),
    };
  });

  // Findings.
  for (const item of evaluations) {
    const regionText = item.region ? `region "${item.region.name}" (entityId ${String(item.region.entityId)})` : "region unresolved";
    if (item.available) {
      findings.push(`Definition "${item.definitionId}" on dataset "${item.datasetId}" (${regionText}, dimensions ${item.dimensions}, ${item.frame} frame): reduction ${item.reduction} over ${item.framesSelected} selected frame(s), interpolation ${item.interpolation} -> ${item.result} ${item.unit} (SI ${item.siValue}); used times [${item.usedTimes.join(", ")}]${item.unitConversion ? `, unit conversion ${item.unitConversion.from} -> ${item.unitConversion.to} factor ${item.unitConversion.factor}` : ""}${item.exclusions.length ? `; exclusions: ${item.exclusions.join(" ")}` : "."}`);
    } else {
      findings.push(`Definition "${item.definitionId}" on dataset "${item.datasetId}" unavailable: ${item.reason}`);
    }
  }
  for (const item of comparisons) {
    const valuesText = item.values.map(value => `${value.datasetId}: ${value.result === null ? "unavailable" : `${value.result} ${value.unit} (SI ${value.siValue}, entityId ${String(value.entityId)})`}`).join(" vs ");
    if (!item.comparable) findings.push(`Comparison "${item.definitionId}" ${item.datasetIds[0]} vs ${item.datasetIds[1]} blocked: ${item.blockedReasons.join(" ")}`);
    else if (item.withinTolerance) findings.push(`Comparison "${item.definitionId}" ${item.datasetIds[0]} vs ${item.datasetIds[1]} comparable and within tolerance ${item.tolerancePercent}%: ${valuesText}; difference ${item.difference} ${item.values[0].unit}${item.relativeDifferencePercent === null ? "" : ` (${item.relativeDifferencePercent}%)`}.`);
    else findings.push(`Comparison "${item.definitionId}" ${item.datasetIds[0]} vs ${item.datasetIds[1]} comparable but outside tolerance ${item.tolerancePercent}%: ${valuesText}; difference ${item.difference} ${item.values[0].unit}${item.relativeDifferencePercent === null ? "" : ` (${item.relativeDifferencePercent}%)`}${item.reason ? `; ${item.reason}` : ""}.`);
  }

  return {
    version: 1,
    definitions: definitions.map(definition => ({
      id: definition.id, name: definition.name, region: definition.region, frame: definition.frame,
      dimensions: definition.dimensions, field: definition.field, component: definition.component,
      unit: definition.unit, reduction: definition.reduction, timeWindow: definition.timeWindow,
      interpolation: definition.interpolation,
    })),
    evaluations, comparisons,
    findings: [...new Set(findings)],
    formula: "Spatial reduction per selected frame over region samples (in the frame's source unit): mean = Σ v_i / n; weightedMean = Σ w_i v_i / Σ w_i (weights required on every sample, positive sum); integral = Σ w_i v_i (weights required on every sample, positive sum); min = min v_i; max = max v_i. Unit conversion per frame: value_target = value_source × unitFactor(source) / unitFactor(targetUnit); SI value = result × unitFactor(targetUnit). Temporal combination over frames selected by timeWindow [start, end] with configured inclusive/exclusive bounds: linear = trapezoidal time average Σ 0.5(v_i + v_{i+1})(t_{i+1} − t_i) / (t_last − t_first) over selected frames (single frame = its value); nearest = selected frame value closest to window midpoint (ties earliest); exact = mean of frame values at window start and end within timeTolerance (single frame when start=end). Comparison difference = result_B − result_A; relativeDifferencePercent = 100 × difference / max(|result_A|, |result_B|); withinTolerance when |relativeDifferencePercent| ≤ tolerancePercent (near-zero pair uses absolute difference ≤ 1e-12), blocked with reasons when either evaluation is unavailable.",
    assumptions: [
      "Definitions store the logical region name, coordinate frame, field name/component, target unit, spatial reduction, time window bounds and temporal interpolation method; datasets resolve the logical region to each mesh's own entityId so two meshes with different entity ids can be measured without rewriting the definition.",
      "Region field samples are explicit numeric values (and optional weights) supplied by the caller for each frame; sample weights are dimensionless quadrature weights in the field's unit basis (no separate weight-unit conversion is applied), and weightedMean/integral require a weight on every sample with a positive sum.",
      "Declared linear units are converted from the field's source unit to the definition's target unit per frame before temporal combination; SI value equals the result in target unit times target unitFactor. Unknown units are refused and incompatible known dimensions make that evaluation unavailable with a reason; temperature offsets are not modeled.",
      "Time windows select frames at their supplied times with inclusive/exclusive boundary flags; linear combines only selected frames by trapezoidal time weighting over their actual first/last times (no extrapolation to window edges), nearest picks the selected frame nearest the window midpoint, and exact requires frames at both window boundaries within timeTolerance.",
      "A comparison is comparable only when both dataset evaluations succeed, so missing logical regions, mismatched spatial dimensions, missing fields/regions/samples/weights, incompatible units, missing exact-boundary frames or unavailable interpolation results block it with explicit reasons instead of comparing nulls.",
      "Evaluations are algebraic over supplied samples and never read solver files, interpolate spatially between entities, solve equations or infer missing values; missing frames/regions/samples are reported in exclusions/reasons.",
    ],
    exclusions: [
      "No finite-element or mesh integration is performed: spatial reductions are plain sample statistics over explicitly supplied values and optional weights, not geometric quadrature over mesh entity geometry; entityId values are labels reported for provenance, not used to fetch or reconstruct connectivity.",
      "Spatial interpolation between sample locations, gradient/field reconstruction, coordinate transforms between reference/deformed frames beyond selecting the declared frame label, and mesh-to-mesh field mapping are outside scope; frames and fields must already match the definition's declared frame/component/name.",
      "Time-series interpolation is limited to the declared linear/nearest/exact rules over frames inside the time window; no spline extrapolation, phase/periodic folding, filtering, averaging window beyond the frame span or missing-frame imputation is performed.",
      "Unit conversion covers only the explicit linear unit table (pressure/stress, velocity, length, force, dimensionless, area, volume); compound units, affine temperature offsets, weight-unit conversion and unit strings outside the table are unsupported and refused.",
      "A comparable comparison tests numeric difference within the caller's tolerance only; it does not certify mesh independence, physical validity or correctness of either dataset, and missing outlet/dimension conflicts block comparison rather than producing a substitute value.",
    ],
  };
}

export function quantityInterestTool(): AppTool {
  return {
    name: "app__run_quantity_interest",
    description:
      "Read-only reusable quantities-of-interest evaluator. Stores each definition's logical region, coordinate frame, dimensions, field/component, target unit, spatial reduction (mean, weightedMean, integral, min, max), time window with inclusive/exclusive bounds and temporal interpolation (linear, nearest, exact); replays it across explicit mesh datasets whose logical regions may have different entity ids, converts declared linear units and reports results, SI values, formulas, inputs and exclusions. Cross-dataset comparisons are blocked with reasons when a region is missing, dimensions conflict, fields/units/weights are unavailable or exact-boundary frames are missing. Never reads files, solves or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["definitions", "datasets"],
      properties: {
        timeTolerance: { type: "number", minimum: 0 },
        definitions: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "region", "frame", "dimensions", "field", "unit", "reduction", "timeWindow", "interpolation"],
            properties: {
              id: { type: "string", minLength: 1 }, name: { type: "string", minLength: 1 },
              region: { type: "string", minLength: 1 },
              frame: { type: "string", enum: ["reference", "deformed"] },
              dimensions: { type: "integer", enum: [2, 3] },
              field: { type: "string", minLength: 1 }, component: { type: "string", minLength: 1 },
              unit: { type: "string", minLength: 1 },
              reduction: { type: "string", enum: ["mean", "weightedMean", "integral", "min", "max"] },
              timeWindow: {
                type: "object", additionalProperties: false, required: ["start", "end"],
                properties: {
                  start: { type: "number" }, end: { type: "number" },
                  includeStart: { type: "boolean" }, includeEnd: { type: "boolean" },
                },
              },
              interpolation: { type: "string", enum: ["linear", "nearest", "exact"] },
            },
          },
        },
        datasets: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "dimensions", "regions", "frames"],
            properties: {
              id: { type: "string", minLength: 1 },
              dimensions: { type: "integer", enum: [2, 3] },
              regions: {
                type: "array", minItems: 1, maxItems: 500,
                items: {
                  type: "object", additionalProperties: false, required: ["name", "entityId"],
                  properties: {
                    name: { type: "string", minLength: 1 },
                    entityId: { type: ["string", "number"] },
                  },
                },
              },
              frames: {
                type: "array", minItems: 1, maxItems: 2000,
                items: {
                  type: "object", additionalProperties: false, required: ["time", "fields"],
                  properties: {
                    time: { type: "number" },
                    fields: {
                      type: "array", minItems: 1, maxItems: 100,
                      items: {
                        type: "object", additionalProperties: false, required: ["name", "unit", "regions"],
                        properties: {
                          name: { type: "string", minLength: 1 },
                          component: { type: "string", minLength: 1 },
                          unit: { type: "string", minLength: 1 },
                          frame: { type: "string", enum: ["reference", "deformed"] },
                          regions: {
                            type: "array", minItems: 1, maxItems: 500,
                            items: {
                              type: "object", additionalProperties: false, required: ["region", "samples"],
                              properties: {
                                region: { type: "string", minLength: 1 },
                                samples: {
                                  type: "array", minItems: 1, maxItems: 100000,
                                  items: {
                                    type: "object", additionalProperties: false, required: ["value"],
                                    properties: {
                                      value: { type: "number" },
                                      weight: { type: "number", minimum: 0 },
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
        },
        comparisons: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["definitionId", "datasets"],
            properties: {
              definitionId: { type: "string", minLength: 1 },
              datasets: { type: "array", minItems: 2, maxItems: 2, items: { type: "string", minLength: 1 } },
              tolerancePercent: { type: "number", minimum: 0 },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateQuantityInterest(args as unknown as QuantityInterestOptions),
  };
}
