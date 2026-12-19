/**
 * Design limits and governing events over sampled case histories (pure,
 * Electron-free).
 *
 * Evaluates signed maxima, signed minima, absolute maxima, two-sided bands,
 * duration-based excursion rules and logical combinations (`all`/`any`) with
 * declared units and time/location/case applicability ranges. Every verdict
 * carries the exact sampled values that produced it (`firstCrossing`,
 * `worstSample`, `violatingSamples` with source/case/location/time/value/
 * margin/sampleRef), reports the first crossing, worst normalized margin and
 * governing case/time/location, and compares optional higher-frequency probe
 * samples against saved frames (showing bracketing saved frames when a probe
 * finds a more severe event between them). Missing field values and incomplete
 * runs are marked indeterminate whenever no definite sampled violation was
 * observed; a sampled violation remains a fail with `complete: false` and an
 * explicit note. Applicability time ranges and locations exclude samples
 * outside them; rules with no applicable sample are `not-applicable`. Nothing
 * is solved or written.
 */
import type { AppTool } from "../chat/appTools";

export type RuleStatus = "pass" | "fail" | "indeterminate" | "not-applicable";
export type DurationMetric = "above" | "below" | "absAbove";
export interface RuleApplicabilityInput {
  startTime?: number;
  endTime?: number;
  locations?: string[];
  cases?: string[];
}
interface RuleBase {
  id?: string;
  appliesTo?: RuleApplicabilityInput;
}
export interface MaxRuleInput extends RuleBase {
  type: "max";
  field: string;
  limit: number;
  unit?: string;
}
export interface MinRuleInput extends RuleBase {
  type: "min";
  field: string;
  limit: number;
  unit?: string;
}
export interface AbsMaxRuleInput extends RuleBase {
  type: "absMax";
  field: string;
  limit: number;
  unit?: string;
}
export interface BandRuleInput extends RuleBase {
  type: "band";
  field: string;
  lower: number;
  upper: number;
  unit?: string;
}
export interface DurationRuleInput extends RuleBase {
  type: "duration";
  field: string;
  metric: DurationMetric;
  threshold: number;
  maxDurationSeconds: number;
  unit?: string;
}
export interface CombinedRuleInput extends RuleBase {
  type: "combined";
  mode: "all" | "any";
  rules: RuleInput[];
}
export type PrimitiveRuleInput = MaxRuleInput | MinRuleInput | AbsMaxRuleInput | BandRuleInput | DurationRuleInput;
export type RuleInput = PrimitiveRuleInput | CombinedRuleInput;

export interface DesignSampleInput {
  time: number;
  location?: string;
  values: Record<string, number | null | undefined>;
}
export interface DesignCaseInput {
  id: string;
  complete?: boolean;
  samples: DesignSampleInput[];
  probeSamples?: DesignSampleInput[];
}
export interface DesignLimitsOptions {
  cases: DesignCaseInput[];
  rules: RuleInput[];
  units?: Record<string, string>;
}

export interface EvidenceSample {
  sampleRef: string;
  ruleId: string;
  source: "saved" | "probe";
  caseId: string;
  location: string;
  time: number;
  field: string;
  value: number;
  unit: string | null;
  margin: number;
  normalizedMargin: number;
  violation: boolean;
}
export interface BracketingFrame {
  time: number;
  value: number | null;
  sampleRef: string;
}
export interface ProbeComparison {
  hasProbe: true;
  savedStatus: RuleStatus;
  combinedStatus: RuleStatus;
  savedWorstSample: EvidenceSample | null;
  combinedWorstSample: EvidenceSample | null;
  savedFirstCrossing: EvidenceSample | null;
  combinedFirstCrossing: EvidenceSample | null;
  detectedBeyondSaved: boolean;
  bracketingSavedFrames: { before: BracketingFrame | null; after: BracketingFrame | null } | null;
}
export interface DurationExcursion {
  location: string;
  source: "saved" | "probe" | "mixed";
  startTime: number;
  endTime: number;
  durationSeconds: number;
  activeSampleCount: number;
  exceedsLimit: boolean;
  sampleRefs: string[];
}
export interface DurationCaseSummary {
  metric: DurationMetric;
  threshold: number;
  maxDurationSeconds: number;
  maxObservedDurationSeconds: number | null;
  excursions: DurationExcursion[];
  excursionsTruncated: boolean;
  exceeds: boolean;
}
export interface CaseRuleResult {
  caseId: string;
  status: RuleStatus;
  complete: boolean;
  runComplete: boolean;
  field: string | null;
  unit: string | null;
  evaluatedSamples: number;
  savedSampleCount: number;
  probeSampleCount: number;
  missingSamples: number;
  missingSampleRefs: string[];
  outsideApplicability: number;
  violations: number;
  violatingSamples: EvidenceSample[];
  violatingSamplesTruncated: boolean;
  firstCrossing: EvidenceSample | null;
  worstSample: EvidenceSample | null;
  worstMargin: number | null;
  worstNormalizedMargin: number | null;
  duration?: DurationCaseSummary;
  probeComparison?: ProbeComparison;
  reasons: string[];
}
export interface RuleResult {
  id: string;
  type: RuleInput["type"];
  mode?: "all" | "any";
  field: string | null;
  unit: string | null;
  status: RuleStatus;
  complete: boolean;
  caseResults: CaseRuleResult[];
  firstCrossing: EvidenceSample | null;
  worstSample: EvidenceSample | null;
  worstMargin: number | null;
  worstNormalizedMargin: number | null;
  governing: {
    caseId: string;
    time: number;
    location: string;
    source: "saved" | "probe";
    field: string;
    value: number;
    unit: string | null;
    margin: number;
    normalizedMargin: number;
    status: RuleStatus;
    sampleRef: string;
  } | null;
  children?: RuleResult[];
  reasons: string[];
}
export interface GoverningEvent {
  ruleId: string;
  leafRuleId: string;
  caseId: string;
  time: number;
  location: string;
  source: "saved" | "probe";
  field: string;
  value: number;
  unit: string | null;
  margin: number;
  normalizedMargin: number;
  status: RuleStatus;
  sampleRef: string;
}
export interface DesignLimitsReport {
  version: 1;
  cases: Array<{ id: string; runComplete: boolean; savedSampleCount: number; probeSampleCount: number; locations: string[] }>;
  settings: { unitDeclarations: Record<string, string>; ruleCount: number };
  rules: RuleResult[];
  summary: { status: RuleStatus; pass: number; fail: number; indeterminate: number; notApplicable: number };
  governing: GoverningEvent | null;
  firstCrossing: EvidenceSample | null;
  temporalResolution: {
    probeUsed: boolean;
    probeDetectedBeyondSaved: boolean;
    affectedRules: Array<{ ruleId: string; caseId: string; probeSample: EvidenceSample | null; bracketingSavedFrames: ProbeComparison["bracketingSavedFrames"] }>;
  };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const MAX_VIOLATIONS_RETURNED = 500;
const MAX_MISSING_REFS = 25;
const MAX_EXCURSIONS_RETURNED = 500;

interface InternalSample {
  source: "saved" | "probe";
  caseId: string;
  location: string;
  time: number;
  values: Record<string, number | null | undefined>;
  sampleRef: string;
}
interface CaseData {
  id: string;
  complete: boolean;
  saved: InternalSample[];
  probe: InternalSample[];
  locations: string[];
  byLocationSaved: Map<string, InternalSample[]>;
}
interface NormalizedPrimitive {
  id: string;
  type: PrimitiveRuleInput["type"];
  field: string;
  unit: string | null;
  appliesTo: RuleApplicabilityInput;
  limit?: number;
  lower?: number;
  upper?: number;
  metric?: DurationMetric;
  threshold?: number;
  maxDurationSeconds?: number;
}
interface NormalizedCombined {
  id: string;
  type: "combined";
  mode: "all" | "any";
  appliesTo: RuleApplicabilityInput;
  rules: NormalizedRule[];
}
type NormalizedRule = NormalizedPrimitive | NormalizedCombined;

function validateApplicability(raw: unknown, path: string, allowTimeLocation: boolean): RuleApplicabilityInput {
  if (raw === undefined) return {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path}.appliesTo must be an object when given.`);
  const record = raw as Record<string, unknown>;
  const out: RuleApplicabilityInput = {};
  if (record.startTime !== undefined) {
    if (!allowTimeLocation) throw new Error(`${path}.appliesTo: combined rules support cases only; put startTime/endTime/locations on child rules.`);
    if (!finite(record.startTime)) throw new Error(`${path}.appliesTo.startTime must be a finite number.`);
    out.startTime = record.startTime;
  }
  if (record.endTime !== undefined) {
    if (!allowTimeLocation) throw new Error(`${path}.appliesTo: combined rules support cases only; put startTime/endTime/locations on child rules.`);
    if (!finite(record.endTime)) throw new Error(`${path}.appliesTo.endTime must be a finite number.`);
    out.endTime = record.endTime;
  }
  if (out.startTime !== undefined && out.endTime !== undefined && out.endTime < out.startTime) {
    throw new Error(`${path}.appliesTo.endTime must be >= startTime.`);
  }
  if (record.locations !== undefined) {
    if (!allowTimeLocation) throw new Error(`${path}.appliesTo: combined rules support cases only; put startTime/endTime/locations on child rules.`);
    if (!Array.isArray(record.locations) || record.locations.length < 1) throw new Error(`${path}.appliesTo.locations must be a non-empty array of strings when given.`);
    out.locations = record.locations.map((value, index) => {
      if (typeof value !== "string" || !value.trim() || value.length > 120) throw new Error(`${path}.appliesTo.locations[${index}] must be a non-empty string up to 120 characters.`);
      return value.trim();
    });
  }
  if (record.cases !== undefined) {
    if (!Array.isArray(record.cases) || record.cases.length < 1) throw new Error(`${path}.appliesTo.cases must be a non-empty array of strings when given.`);
    out.cases = record.cases.map((value, index) => {
      if (typeof value !== "string" || !value.trim() || value.length > 80) throw new Error(`${path}.appliesTo.cases[${index}] must be a non-empty string up to 80 characters.`);
      return value.trim();
    });
  }
  return out;
}

function resolveUnit(rule: { field: string; unit?: string }, units: Record<string, string>, path: string): string | null {
  if (rule.unit !== undefined && (typeof rule.unit !== "string" || !rule.unit.trim() || rule.unit.length > 40)) {
    throw new Error(`${path}.unit must be a non-empty string up to 40 characters when given.`);
  }
  const declared = units[rule.field];
  if (declared !== undefined && rule.unit !== undefined && declared !== rule.unit.trim()) {
    throw new Error(`Unit mismatch for field "${rule.field}" at ${path}: rule declares "${rule.unit}" but units["${rule.field}"] is "${declared}".`);
  }
  return declared ?? (rule.unit === undefined ? null : rule.unit.trim());
}

function validateRules(raw: unknown, units: Record<string, string>, path: string, ids: Set<string>, depth: number): NormalizedRule[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error(`${path} must be a non-empty array of rules.`);
  if (raw.length > 100) throw new Error(`${path} is limited to 100 rules.`);
  if (depth > 5) throw new Error(`${path} nested combined rules exceed depth 5.`);
  return raw.map((item, index): NormalizedRule => {
    const nodePath = `${path}[${index}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${nodePath} must be an object.`);
    const record = item as unknown as Record<string, unknown>;
    const pathIndices = path === "rules" ? [] : [...path.matchAll(/\[(\d+)\]/g)].map(match => Number(match[1]) + 1);
    const autoId = pathIndices.length === 0 ? `rule-${index + 1}` : `rule-${pathIndices.join(".")}.${index + 1}`;
    const rawId: unknown = record.id === undefined ? autoId : record.id;
    if (typeof rawId !== "string" || !rawId.trim() || rawId.length > 120) throw new Error(`${nodePath}.id must be a non-empty string up to 120 characters when given.`);
    const id = rawId.trim();
    if (ids.has(id)) throw new Error(`Duplicate rule id "${id}".`);
    ids.add(id);
    const type = record.type;
    if (type !== "max" && type !== "min" && type !== "absMax" && type !== "band" && type !== "duration" && type !== "combined") {
      throw new Error(`${nodePath}.type must be max, min, absMax, band, duration or combined.`);
    }
    if (type === "combined") {
      if (record.mode !== "all" && record.mode !== "any") throw new Error(`${nodePath}.mode must be "all" or "any".`);
      const appliesTo = validateApplicability(record.appliesTo, nodePath, false);
      const rules = validateRules(record.rules, units, `${nodePath}.rules`, ids, depth + 1);
      return { id, type: "combined", mode: record.mode, appliesTo, rules };
    }
    if (typeof record.field !== "string" || !record.field.trim() || record.field.length > 120) throw new Error(`${nodePath}.field must be a non-empty string up to 120 characters.`);
    const field = record.field.trim();
    const appliesTo = validateApplicability(record.appliesTo, nodePath, true);
    const unit = resolveUnit({ field, unit: record.unit as string | undefined }, units, nodePath);
    if (type === "max" || type === "min" || type === "absMax") {
      if (!finite(record.limit)) throw new Error(`${nodePath}.limit must be a finite number.`);
      if (type === "absMax" && record.limit < 0) throw new Error(`${nodePath}.limit must be non-negative for absMax.`);
      return { id, type, field, unit, appliesTo, limit: record.limit };
    }
    if (type === "band") {
      if (!finite(record.lower) || !finite(record.upper)) throw new Error(`${nodePath}.lower and .upper must be finite numbers.`);
      if (record.lower > record.upper) throw new Error(`${nodePath}.lower must be <= upper.`);
      return { id, type: "band", field, unit, appliesTo, lower: record.lower, upper: record.upper };
    }
    if (record.metric !== "above" && record.metric !== "below" && record.metric !== "absAbove") {
      throw new Error(`${nodePath}.metric must be above, below or absAbove.`);
    }
    if (!finite(record.threshold)) throw new Error(`${nodePath}.threshold must be a finite number.`);
    if (!finite(record.maxDurationSeconds) || !(record.maxDurationSeconds > 0)) throw new Error(`${nodePath}.maxDurationSeconds must be a positive finite number.`);
    return {
      id, type: "duration", field, unit, appliesTo,
      metric: record.metric, threshold: record.threshold, maxDurationSeconds: record.maxDurationSeconds,
    };
  });
}

function validateCases(raw: unknown): CaseData[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error("cases needs at least one case.");
  if (raw.length > 200) throw new Error("cases is limited to 200 entries.");
  const seenIds = new Set<string>();
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`cases[${index}] must be an object.`);
    const record = item as unknown as Record<string, unknown>;
    if (typeof record.id !== "string" || !record.id.trim() || record.id.length > 80) throw new Error(`cases[${index}].id must be a non-empty string up to 80 characters.`);
    const id = record.id.trim();
    if (seenIds.has(id)) throw new Error(`Duplicate case id "${id}".`);
    seenIds.add(id);
    if (record.complete !== undefined && typeof record.complete !== "boolean") throw new Error(`cases[${index}].complete must be a boolean when given.`);
    const parseSamples = (rawSamples: unknown, source: "saved" | "probe"): InternalSample[] => {
      if (rawSamples === undefined) {
        if (source === "probe") return [];
        throw new Error(`cases[${index}].samples is required.`);
      }
      if (!Array.isArray(rawSamples)) throw new Error(`cases[${index}].${source === "saved" ? "samples" : "probeSamples"} must be an array.`);
      if (rawSamples.length > 50000) throw new Error(`cases[${index}].${source === "saved" ? "samples" : "probeSamples"} is limited to 50000 entries.`);
      const lastTimeByLocation = new Map<string, number>();
      return rawSamples.map((sample, sampleIndex) => {
        const samplePath = `cases[${index}].${source === "saved" ? "samples" : "probeSamples"}[${sampleIndex}]`;
        if (!sample || typeof sample !== "object" || Array.isArray(sample)) throw new Error(`${samplePath} must be an object.`);
        const row = sample as unknown as Record<string, unknown>;
        if (!finite(row.time)) throw new Error(`${samplePath}.time must be a finite number.`);
        const location = row.location === undefined ? "global" : row.location;
        if (typeof location !== "string" || !location.trim() || location.length > 120) throw new Error(`${samplePath}.location must be a non-empty string up to 120 characters when given.`);
        const normalizedLocation = location.trim();
        const previous = lastTimeByLocation.get(normalizedLocation);
        if (previous !== undefined && !(row.time > previous)) throw new Error(`${samplePath}: times must be strictly increasing within location "${normalizedLocation}" (${previous} -> ${row.time}).`);
        lastTimeByLocation.set(normalizedLocation, row.time);
        if (!row.values || typeof row.values !== "object" || Array.isArray(row.values)) throw new Error(`${samplePath}.values must be an object of field values.`);
        const values: Record<string, number | null | undefined> = {};
        for (const [field, value] of Object.entries(row.values as Record<string, unknown>)) {
          if (value === null || value === undefined) values[field] = value as null | undefined;
          else if (!finite(value)) throw new Error(`${samplePath}.values["${field}"] must be a finite number or null.`);
          else values[field] = value;
        }
        return {
          source, caseId: id, location: normalizedLocation, time: row.time,
          values, sampleRef: `${source}:${id}:${normalizedLocation}@${round(row.time)}`,
        };
      });
    };
    const saved = parseSamples(record.samples, "saved");
    const probe = parseSamples(record.probeSamples, "probe");
    const savedKeys = new Set(saved.map(sample => `${sample.location}@${sample.time}`));
    for (const sample of probe) {
      if (savedKeys.has(`${sample.location}@${sample.time}`)) {
        throw new Error(`cases[${index}].probeSamples repeats saved sample time ${sample.time} at location "${sample.location}"; probe samples must be additional higher-frequency times.`);
      }
    }
    const locations = [...new Set([...saved, ...probe].map(sample => sample.location))].sort();
    const byLocationSaved = new Map<string, InternalSample[]>();
    for (const sample of [...saved].sort((a, b) => a.time - b.time)) {
      if (!byLocationSaved.has(sample.location)) byLocationSaved.set(sample.location, []);
      byLocationSaved.get(sample.location)!.push(sample);
    }
    return { id, complete: record.complete !== false, saved, probe, locations, byLocationSaved };
  });
}

interface CoreResult {
  status: RuleStatus;
  complete: boolean;
  runComplete: boolean;
  field: string | null;
  unit: string | null;
  evaluatedSamples: number;
  missingSamples: number;
  missingSampleRefs: string[];
  outsideApplicability: number;
  violations: number;
  violatingSamples: EvidenceSample[];
  violatingSamplesTruncated: boolean;
  firstCrossing: EvidenceSample | null;
  worstSample: EvidenceSample | null;
  worstMargin: number | null;
  worstNormalizedMargin: number | null;
  duration?: DurationCaseSummary;
  reasons: string[];
}

function chooseWorst(a: EvidenceSample | null, b: EvidenceSample): EvidenceSample {
  if (!a) return b;
  if (b.normalizedMargin < a.normalizedMargin - 1e-15 * Math.max(1, Math.abs(a.normalizedMargin))) return b;
  if (Math.abs(b.normalizedMargin - a.normalizedMargin) <= 1e-15 * Math.max(1, Math.abs(a.normalizedMargin))) {
    if (b.time < a.time) return b;
    if (b.time === a.time && b.location < a.location) return b;
    if (b.time === a.time && b.location === a.location && b.source === "saved" && a.source === "probe") return b;
  }
  return a;
}

function chooseEarliestCrossing(a: EvidenceSample | null, b: EvidenceSample | null): EvidenceSample | null {
  if (!a) return b;
  if (!b) return a;
  if (b.time < a.time) return b;
  if (b.time > a.time) return a;
  if (b.caseId < a.caseId) return b;
  if (b.location < a.location) return b;
  if (b.source === "saved" && a.source === "probe") return b;
  return a;
}

function bracketSaved(saved: InternalSample[], probeSample: EvidenceSample, field: string): ProbeComparison["bracketingSavedFrames"] {
  const locationSaved = saved.filter(sample => sample.location === probeSample.location).sort((a, b) => a.time - b.time);
  let before: BracketingFrame | null = null;
  let after: BracketingFrame | null = null;
  for (const sample of locationSaved) {
    const raw = sample.values[field];
    const value = typeof raw === "number" && Number.isFinite(raw) ? round(raw) : null;
    const frame: BracketingFrame = { time: round(sample.time), value, sampleRef: sample.sampleRef };
    if (sample.time < probeSample.time) {
      if (!before || sample.time > before.time) before = frame;
    } else if (sample.time > probeSample.time) {
      if (!after || sample.time < after.time) after = frame;
    }
  }
  return { before, after };
}

function evaluatePrimitive(
  samples: InternalSample[],
  rule: NormalizedPrimitive,
  caseComplete: boolean,
  outsideApplicability: number,
): CoreResult {
  const runComplete = caseComplete;
  let missingSamples = 0;
  let evaluatedSamples = 0;
  const missingSampleRefs: string[] = [];
  const violatingSamples: EvidenceSample[] = [];
  let violatingSamplesTruncated = false;
  let firstCrossing: EvidenceSample | null = null;
  let worstSample: EvidenceSample | null = null;
  const violations = { count: 0 };

  if (rule.type === "duration") {
    const maxDuration = rule.maxDurationSeconds!;
    const tolerance = 1e-12 * Math.max(1, maxDuration);
    const byLocation = new Map<string, InternalSample[]>();
    for (const sample of [...samples].sort((a, b) => a.time - b.time || a.location.localeCompare(b.location))) {
      if (!byLocation.has(sample.location)) byLocation.set(sample.location, []);
      byLocation.get(sample.location)!.push(sample);
    }
    interface RawExcursion { location: string; samples: InternalSample[]; exceeds: boolean; }
    const rawExcursions: RawExcursion[] = [];
    let durationViolationCount = 0;
    const earliestActive: { value: { sample: InternalSample; excursion: RawExcursion; evidence: EvidenceSample } | null } = { value: null };
    for (const [location, locationSamples] of byLocation) {
      let current: { samples: InternalSample[]; location: string } | null = null;
      const finalize = (): void => {
        if (!current || current.samples.length === 0) {
          current = null;
          return;
        }
        const first = current.samples[0], last = current.samples[current.samples.length - 1];
        const duration = Math.max(0, last.time - first.time);
        const exceeds = duration > maxDuration + tolerance;
        const excursion: RawExcursion = { location: current.location, samples: current.samples, exceeds };
        rawExcursions.push(excursion);
        if (exceeds) {
          durationViolationCount += current.samples.length;
          const margin = round(maxDuration - duration);
          const normalized = round(margin / Math.max(maxDuration, duration, 1e-12));
          for (const sample of current.samples) {
            const value = sample.values[rule.field] as number;
            if (violatingSamples.length < MAX_VIOLATIONS_RETURNED) {
              violatingSamples.push({
                sampleRef: sample.sampleRef, ruleId: rule.id, source: sample.source, caseId: sample.caseId,
                location: sample.location, time: round(sample.time), field: rule.field, value: round(value),
                unit: rule.unit, margin, normalizedMargin: normalized, violation: true,
              });
            } else violatingSamplesTruncated = true;
          }
        }
        if (!earliestActive.value || first.time < earliestActive.value.sample.time || (first.time === earliestActive.value.sample.time && first.location < earliestActive.value.sample.location)) {
          earliestActive.value = {
            sample: first, excursion,
            evidence: {
              sampleRef: first.sampleRef, ruleId: rule.id, source: first.source, caseId: first.caseId,
              location: first.location, time: round(first.time), field: rule.field, value: round(first.values[rule.field] as number),
              unit: rule.unit, margin: round(maxDuration - duration),
              normalizedMargin: round((maxDuration - duration) / Math.max(maxDuration, duration, 1e-12)),
              violation: exceeds,
            },
          };
        }
        current = null;
      };
      for (const sample of locationSamples) {
        const raw = sample.values[rule.field];
        if (raw === undefined || raw === null) {
          missingSamples++;
          if (missingSampleRefs.length < MAX_MISSING_REFS) missingSampleRefs.push(sample.sampleRef);
          finalize();
          continue;
        }
        evaluatedSamples++;
        const value = raw as number;
        const active = rule.metric === "above" ? value > rule.threshold! : rule.metric === "below" ? value < rule.threshold! : Math.abs(value) > rule.threshold!;
        if (active) {
          if (!current) current = { samples: [], location: sample.location };
          current.samples.push(sample);
        } else {
          finalize();
        }
      }
      finalize();
    }
    const exceedsAny = rawExcursions.some(excursion => excursion.exceeds);
    let worstExcursion: RawExcursion | null = null;
    let maxObservedDuration: number | null = null;
    for (const excursion of rawExcursions) {
      const first = excursion.samples[0], last = excursion.samples[excursion.samples.length - 1];
      const duration = Math.max(0, last.time - first.time);
      if (maxObservedDuration === null || duration > maxObservedDuration) maxObservedDuration = duration;
      if (!worstExcursion) worstExcursion = excursion;
      else {
        const worstFirst = worstExcursion.samples[0], worstLast = worstExcursion.samples[worstExcursion.samples.length - 1];
        const worstDuration = Math.max(0, worstLast.time - worstFirst.time);
        if (duration > worstDuration || (duration === worstDuration && first.time < worstFirst.time)) worstExcursion = excursion;
      }
    }
    let margin: number;
    let normalized: number;
    if (maxObservedDuration === null) {
      margin = round(maxDuration);
      normalized = 1;
    } else {
      margin = round(maxDuration - maxObservedDuration);
      normalized = round(margin / Math.max(maxDuration, maxObservedDuration, 1e-12));
    }
    if (worstExcursion) {
      const last = worstExcursion.samples[worstExcursion.samples.length - 1];
      const first = worstExcursion.samples[0];
      worstSample = {
        sampleRef: last.sampleRef, ruleId: rule.id, source: last.source, caseId: last.caseId,
        location: last.location, time: round(last.time), field: rule.field, value: round(last.values[rule.field] as number),
        unit: rule.unit, margin, normalizedMargin: normalized,
        violation: worstExcursion.exceeds,
      };
    } else if (evaluatedSamples > 0) {
      // No threshold excursion: cite the sampled value closest to the threshold.
      let best: InternalSample | null = null;
      let bestScore = -Infinity;
      for (const sample of samples) {
        const raw = sample.values[rule.field];
        if (typeof raw !== "number") continue;
        const score = rule.metric === "above" ? raw : rule.metric === "below" ? -raw : Math.abs(raw);
        if (score > bestScore) { bestScore = score; best = sample; }
      }
      if (best) {
        const raw = best.values[rule.field] as number;
        worstSample = {
          sampleRef: best.sampleRef, ruleId: rule.id, source: best.source, caseId: best.caseId,
          location: best.location, time: round(best.time), field: rule.field, value: round(raw),
          unit: rule.unit, margin, normalizedMargin: normalized, violation: false,
        };
      }
    }
    const excursions: DurationExcursion[] = rawExcursions.slice(0, MAX_EXCURSIONS_RETURNED).map(excursion => {
      const first = excursion.samples[0], last = excursion.samples[excursion.samples.length - 1];
      const sources = new Set(excursion.samples.map(sample => sample.source));
      return {
        location: excursion.location,
        source: sources.size > 1 ? "mixed" : excursion.samples[0].source,
        startTime: round(first.time), endTime: round(last.time),
        durationSeconds: round(Math.max(0, last.time - first.time)),
        activeSampleCount: excursion.samples.length,
        exceedsLimit: excursion.exceeds,
        sampleRefs: excursion.samples.map(sample => sample.sampleRef),
      };
    });
    const duration: DurationCaseSummary = {
      metric: rule.metric!, threshold: rule.threshold!, maxDurationSeconds: maxDuration,
      maxObservedDurationSeconds: maxObservedDuration === null ? null : round(maxObservedDuration),
      excursions, excursionsTruncated: rawExcursions.length > MAX_EXCURSIONS_RETURNED, exceeds: exceedsAny,
    };
    const reasons: string[] = [];
    if (durationViolationCount > 0) reasons.push(`${durationViolationCount} sample(s) lie in an excursion exceeding ${maxDuration} s.`);
    if (missingSamples > 0) reasons.push(`Field "${rule.field}" is missing on ${missingSamples} applicable sample(s); duration continuity is uncertain.`);
    if (!runComplete) reasons.push("Case is marked incomplete; acceptance cannot be confirmed.");
    firstCrossing = earliestActive.value ? earliestActive.value.evidence : null;
    let status: RuleStatus;
    if (durationViolationCount > 0) status = "fail";
    else if (missingSamples > 0 || !runComplete) status = "indeterminate";
    else if (evaluatedSamples > 0) status = "pass";
    else status = "indeterminate";
    if (status === "pass") reasons.push(`No sampled excursion beyond the ${rule.metric} threshold ${rule.threshold} exceeded ${maxDuration} s.`);
    return {
      status, complete: runComplete && missingSamples === 0, runComplete, field: rule.field, unit: rule.unit,
      evaluatedSamples, missingSamples, missingSampleRefs, outsideApplicability,
      violations: durationViolationCount, violatingSamples, violatingSamplesTruncated,
      firstCrossing, worstSample, worstMargin: worstSample ? margin : null, worstNormalizedMargin: worstSample ? normalized : null,
      duration, reasons,
    };
  }

  for (const sample of samples) {
    const raw = sample.values[rule.field];
    if (raw === undefined || raw === null) {
      missingSamples++;
      if (missingSampleRefs.length < MAX_MISSING_REFS) missingSampleRefs.push(sample.sampleRef);
      continue;
    }
    evaluatedSamples++;
    const value = raw as number;
    let margin: number;
    let scale: number;
    let violation: boolean;
    switch (rule.type) {
      case "max":
        margin = rule.limit! - value;
        scale = Math.max(Math.abs(rule.limit!), Math.abs(value), 1e-12);
        violation = value > rule.limit!;
        break;
      case "min":
        margin = value - rule.limit!;
        scale = Math.max(Math.abs(rule.limit!), Math.abs(value), 1e-12);
        violation = value < rule.limit!;
        break;
      case "absMax":
        margin = rule.limit! - Math.abs(value);
        scale = Math.max(rule.limit!, Math.abs(value), 1e-12);
        violation = Math.abs(value) > rule.limit!;
        break;
      case "band":
        margin = Math.min(value - rule.lower!, rule.upper! - value);
        scale = Math.max(Math.abs(rule.lower!), Math.abs(rule.upper!), 1e-12);
        violation = value < rule.lower! || value > rule.upper!;
        break;
      default:
        throw new Error(`Unsupported primitive rule type ${rule.type}.`);
    }
    const normalizedMargin = margin / scale;
    const evidence: EvidenceSample = {
      sampleRef: sample.sampleRef, ruleId: rule.id, source: sample.source, caseId: sample.caseId,
      location: sample.location, time: round(sample.time), field: rule.field, value: round(value),
      unit: rule.unit, margin: round(margin), normalizedMargin: round(normalizedMargin), violation,
    };
    if (violation) {
      violations.count++;
      if (violatingSamples.length < MAX_VIOLATIONS_RETURNED) violatingSamples.push(evidence);
      else violatingSamplesTruncated = true;
      firstCrossing = chooseEarliestCrossing(firstCrossing, evidence);
    }
    worstSample = chooseWorst(worstSample, evidence);
  }
  const reasons: string[] = [];
  if (violations.count > 0) reasons.push(`Rule violated by ${violations.count} sampled value(s).`);
  if (missingSamples > 0) reasons.push(`Field "${rule.field}" is missing on ${missingSamples} applicable sample(s).`);
  if (!runComplete) reasons.push("Case is marked incomplete; acceptance cannot be confirmed.");
  let status: RuleStatus;
  if (violations.count > 0) status = "fail";
  else if (missingSamples > 0 || !runComplete) status = "indeterminate";
  else if (evaluatedSamples > 0) status = "pass";
  else status = "indeterminate";
  if (status === "pass") reasons.push(`All ${evaluatedSamples} sampled value(s) satisfy the ${rule.type} rule.`);
  if (status === "indeterminate" && reasons.length === 0) reasons.push(`No sampled value of "${rule.field}" is available inside the applicability range.`);
  if (status === "indeterminate" && evaluatedSamples === 0 && missingSamples === 0) reasons.push(`No sampled value of "${rule.field}" is available inside the applicability range.`);
  return {
    status, complete: runComplete && missingSamples === 0, runComplete, field: rule.field, unit: rule.unit,
    evaluatedSamples, missingSamples, missingSampleRefs, outsideApplicability,
    violations: violations.count, violatingSamples, violatingSamplesTruncated,
    firstCrossing, worstSample,
    worstMargin: worstSample ? round(worstSample.margin) : null,
    worstNormalizedMargin: worstSample ? round(worstSample.normalizedMargin) : null,
    reasons,
  };
}

function coreToCaseResult(caseData: CaseData, core: CoreResult, probeComparison?: ProbeComparison): CaseRuleResult {
  const base: CaseRuleResult = {
    caseId: caseData.id, status: core.status, complete: core.complete, runComplete: core.runComplete,
    field: core.field, unit: core.unit, evaluatedSamples: core.evaluatedSamples,
    savedSampleCount: caseData.saved.length, probeSampleCount: caseData.probe.length,
    missingSamples: core.missingSamples, missingSampleRefs: core.missingSampleRefs,
    outsideApplicability: core.outsideApplicability, violations: core.violations,
    violatingSamples: core.violatingSamples, violatingSamplesTruncated: core.violatingSamplesTruncated,
    firstCrossing: core.firstCrossing, worstSample: core.worstSample,
    worstMargin: core.worstMargin, worstNormalizedMargin: core.worstNormalizedMargin,
    ...(core.duration ? { duration: core.duration } : {}),
    ...(probeComparison ? { probeComparison } : {}),
    reasons: core.reasons,
  };
  return base;
}

function notApplicableCaseResult(caseData: CaseData, rule: NormalizedRule, reason: string, outside = 0): CaseRuleResult {
  return {
    caseId: caseData.id, status: "not-applicable", complete: caseData.complete, runComplete: caseData.complete,
    field: rule.type === "combined" ? null : rule.field, unit: rule.type === "combined" ? null : rule.unit,
    evaluatedSamples: 0, savedSampleCount: caseData.saved.length, probeSampleCount: caseData.probe.length,
    missingSamples: 0, missingSampleRefs: [], outsideApplicability: outside, violations: 0,
    violatingSamples: [], violatingSamplesTruncated: false, firstCrossing: null, worstSample: null,
    worstMargin: null, worstNormalizedMargin: null, reasons: [reason],
  };
}

function evaluatePrimitiveRule(rule: NormalizedPrimitive, cases: CaseData[]): RuleResult {
  const caseResults: CaseRuleResult[] = [];
  for (const caseData of cases) {
    if (rule.appliesTo.cases && !rule.appliesTo.cases.includes(caseData.id)) {
      caseResults.push(notApplicableCaseResult(caseData, rule, `Rule applies only to case(s) ${rule.appliesTo.cases.join(", ")}.`));
      continue;
    }
    const allSamples = [...caseData.saved, ...caseData.probe];
    const matchesApplicability = (sample: InternalSample): boolean =>
      (rule.appliesTo.locations === undefined || rule.appliesTo.locations.includes(sample.location))
      && (rule.appliesTo.startTime === undefined || sample.time >= rule.appliesTo.startTime)
      && (rule.appliesTo.endTime === undefined || sample.time <= rule.appliesTo.endTime);
    const applicable = allSamples.filter(matchesApplicability).sort((a, b) => a.time - b.time || a.location.localeCompare(b.location));
    const outside = allSamples.length - applicable.length;
    if (applicable.length === 0) {
      caseResults.push(notApplicableCaseResult(caseData, rule, "No sample lies inside the rule's time/location applicability range.", outside));
      continue;
    }
    const savedApplicable = applicable.filter(sample => sample.source === "saved");
    const probeApplicable = applicable.filter(sample => sample.source === "probe");
    const combinedCore = evaluatePrimitive(applicable, rule, caseData.complete, outside);
    const savedCore = evaluatePrimitive(savedApplicable, rule, caseData.complete, outside);
    let probeComparison: ProbeComparison | undefined;
    if (probeApplicable.length > 0) {
      const combinedNorm = combinedCore.worstNormalizedMargin;
      const savedNorm = savedCore.worstNormalizedMargin;
      const probeMoreSevere = combinedNorm !== null && (savedNorm === null || combinedNorm < savedNorm - 1e-12 * Math.max(1, Math.abs(savedNorm)));
      const detectedBeyondSaved = combinedCore.status === "fail" && (savedCore.status !== "fail" || probeMoreSevere);
      const probeSourceWorst = combinedCore.worstSample && combinedCore.worstSample.source === "probe" ? combinedCore.worstSample : null;
      probeComparison = {
        hasProbe: true,
        savedStatus: savedCore.status,
        combinedStatus: combinedCore.status,
        savedWorstSample: savedCore.worstSample,
        combinedWorstSample: combinedCore.worstSample,
        savedFirstCrossing: savedCore.firstCrossing,
        combinedFirstCrossing: combinedCore.firstCrossing,
        detectedBeyondSaved,
        bracketingSavedFrames: probeSourceWorst ? bracketSaved(caseData.saved, probeSourceWorst, rule.field) : null,
      };
    }
    caseResults.push(coreToCaseResult(caseData, combinedCore, probeComparison));
  }
  const result = summarizeRuleResult(rule.id, rule.type, undefined, rule.field, rule.unit, caseResults);
  return result;
}

function combineStatuses(mode: "all" | "any", statuses: RuleStatus[]): RuleStatus {
  const applicable = statuses.filter(status => status !== "not-applicable");
  if (applicable.length === 0) return "not-applicable";
  if (mode === "all") {
    if (applicable.includes("fail")) return "fail";
    if (applicable.includes("indeterminate")) return "indeterminate";
    return "pass";
  }
  if (applicable.includes("indeterminate")) return "indeterminate";
  if (applicable.includes("pass")) return "pass";
  return "fail";
}

function summarizeRuleResult(
  id: string,
  type: RuleInput["type"],
  mode: "all" | "any" | undefined,
  field: string | null,
  unit: string | null,
  caseResults: CaseRuleResult[],
  children?: RuleResult[],
): RuleResult {
  const statuses = caseResults.map(result => result.status);
  const status: RuleStatus = statuses.includes("fail") ? "fail"
    : statuses.includes("indeterminate") ? "indeterminate"
      : statuses.includes("pass") ? "pass" : "not-applicable";
  const complete = caseResults.every(result => result.status === "not-applicable" || result.complete);
  let worstSample: EvidenceSample | null = null;
  let worstCase: CaseRuleResult | null = null;
  for (const caseResult of caseResults) {
    if (caseResult.worstSample && (caseResult.status === "fail" || caseResult.status === "pass" || caseResult.status === "indeterminate")) {
      const candidate = caseResult.worstSample;
      if (!worstSample || candidate.normalizedMargin < worstSample.normalizedMargin - 1e-15 * Math.max(1, Math.abs(worstSample.normalizedMargin))) {
        worstSample = candidate;
        worstCase = caseResult;
      }
    }
  }
  let firstCrossing: EvidenceSample | null = null;
  const primary = status === "fail"
    ? caseResults.filter(result => result.status === "fail")
    : status === "pass"
      ? caseResults.filter(result => result.status === "pass")
      : status === "indeterminate"
        ? caseResults.filter(result => result.status === "indeterminate")
        : [];
  for (const caseResult of primary) firstCrossing = chooseEarliestCrossing(firstCrossing, caseResult.firstCrossing);
  if (!firstCrossing) {
    for (const caseResult of caseResults) firstCrossing = chooseEarliestCrossing(firstCrossing, caseResult.firstCrossing);
  }
  const reasons: string[] = [];
  const counts = { pass: 0, fail: 0, indeterminate: 0, "not-applicable": 0 };
  for (const caseResult of caseResults) counts[caseResult.status]++;
  if (status === "fail") reasons.push(`Rule ${id} fails in ${counts.fail} case(s).`);
  else if (status === "indeterminate") reasons.push(`Rule ${id} is indeterminate in ${counts.indeterminate} case(s).`);
  else if (status === "pass") reasons.push(`Rule ${id} passes in ${counts.pass} case(s).`);
  else reasons.push(`Rule ${id} is not applicable to any supplied case.`);
  const governing = worstSample && worstCase ? {
    caseId: worstSample.caseId, time: worstSample.time, location: worstSample.location, source: worstSample.source,
    field: worstSample.field, value: worstSample.value, unit: worstSample.unit,
    margin: worstSample.margin, normalizedMargin: worstSample.normalizedMargin,
    status: worstCase.status, sampleRef: worstSample.sampleRef,
  } : null;
  return {
    id, type, ...(mode ? { mode } : {}), field, unit, status, complete, caseResults,
    firstCrossing, worstSample,
    worstMargin: worstSample ? worstSample.margin : null,
    worstNormalizedMargin: worstSample ? worstSample.normalizedMargin : null,
    governing,
    ...(children ? { children } : {}),
    reasons,
  };
}

function evaluateCombinedRule(rule: NormalizedCombined, cases: CaseData[]): RuleResult {
  const childResults = rule.rules.map(child => evaluateRule(child, cases));
  const caseResults: CaseRuleResult[] = [];
  for (const caseData of cases) {
    if (rule.appliesTo.cases && !rule.appliesTo.cases.includes(caseData.id)) {
      caseResults.push(notApplicableCaseResult(caseData, rule, `Rule applies only to case(s) ${rule.appliesTo.cases.join(", ")}.`));
      continue;
    }
    const childCases = childResults.map(child => child.caseResults.find(result => result.caseId === caseData.id)!);
    const applicableChildren = childCases.filter(child => child.status !== "not-applicable");
    const status = combineStatuses(rule.mode, childCases.map(child => child.status));
    if (status === "not-applicable" || applicableChildren.length === 0) {
      caseResults.push(notApplicableCaseResult(caseData, rule, `No child rule applies to case "${caseData.id}" for combined mode ${rule.mode}.`));
      continue;
    }
    const governingChildren = status === "fail"
      ? applicableChildren.filter(child => child.status === "fail")
      : status === "indeterminate"
        ? applicableChildren.filter(child => child.status === "indeterminate")
        : applicableChildren.filter(child => child.status === "pass");
    let worstChild: CaseRuleResult = (governingChildren.length > 0 ? governingChildren : applicableChildren)[0];
    for (const child of (governingChildren.length > 0 ? governingChildren : applicableChildren)) {
      if (child.worstSample && (!worstChild.worstSample || child.worstSample.normalizedMargin < worstChild.worstSample.normalizedMargin - 1e-15)) worstChild = child;
    }
    let firstCrossing: EvidenceSample | null = null;
    const crossingChildren = status === "fail"
      ? applicableChildren.filter(child => child.status === "fail")
      : status === "indeterminate"
        ? applicableChildren.filter(child => child.status === "indeterminate")
        : [];
    for (const child of crossingChildren) firstCrossing = chooseEarliestCrossing(firstCrossing, child.firstCrossing);
    if (!firstCrossing && status === "fail") {
      for (const child of applicableChildren) firstCrossing = chooseEarliestCrossing(firstCrossing, child.firstCrossing);
    }
    const violationChildren = status === "fail" ? applicableChildren.filter(child => child.status === "fail") : [];
    const violations = violationChildren.reduce((sum, child) => sum + child.violations, 0);
    const violatingSamples: EvidenceSample[] = [];
    let violatingSamplesTruncated = false;
    for (const child of violationChildren) {
      for (const sample of child.violatingSamples) {
        if (violatingSamples.length < MAX_VIOLATIONS_RETURNED) violatingSamples.push(sample);
        else { violatingSamplesTruncated = true; break; }
      }
      if (violatingSamplesTruncated) break;
    }
    if (violationChildren.some(child => child.violatingSamplesTruncated)) violatingSamplesTruncated = true;
    const missingSamples = applicableChildren.reduce((sum, child) => sum + child.missingSamples, 0);
    const evaluatedSamples = applicableChildren.reduce((sum, child) => sum + child.evaluatedSamples, 0);
    const missingSampleRefs = [...new Set(applicableChildren.flatMap(child => child.missingSampleRefs))].slice(0, MAX_MISSING_REFS);
    const complete = applicableChildren.every(child => child.complete);
    const reasons: string[] = [
      `Combined ${rule.mode}: ${applicableChildren.map((child, index) => `${childResults[index]?.id ?? `child-${index + 1}`}=${child.status}`).join(", ")}.`,
    ];
    for (const child of applicableChildren) {
      if (child.status === "fail") reasons.push(...child.reasons.slice(0, 2));
      if (child.status === "indeterminate" && (status === "indeterminate" || rule.mode === "all")) reasons.push(...child.reasons.slice(0, 1));
    }
    const probeChildren = applicableChildren.filter(child => child.probeComparison);
    let probeComparison: ProbeComparison | undefined;
    if (probeChildren.length > 0) {
      const savedStatus = combineStatuses(rule.mode, probeChildren.map(child => child.probeComparison!.savedStatus));
      const combinedStatus = combineStatuses(rule.mode, probeChildren.map(child => child.probeComparison!.combinedStatus));
      let savedWorst: EvidenceSample | null = null;
      for (const child of probeChildren) {
        const candidate = child.probeComparison!.savedWorstSample;
        if (candidate && (!savedWorst || candidate.normalizedMargin < savedWorst.normalizedMargin)) savedWorst = candidate;
      }
      let savedFirst: EvidenceSample | null = null;
      for (const child of probeChildren) savedFirst = chooseEarliestCrossing(savedFirst, child.probeComparison!.savedFirstCrossing);
      const detectedBeyondSaved = probeChildren.some(child => child.probeComparison!.detectedBeyondSaved)
        || (combinedStatus === "fail" && savedStatus === "fail"
          && worstChild.worstSample !== null && worstChild.worstSample.source === "probe"
          && (savedWorst === null || worstChild.worstSample.normalizedMargin < savedWorst.normalizedMargin - 1e-12));
      const probeSourceWorst = worstChild.worstSample && worstChild.worstSample.source === "probe" ? worstChild.worstSample : null;
      probeComparison = {
        hasProbe: true, savedStatus, combinedStatus,
        savedWorstSample: savedWorst, combinedWorstSample: worstChild.worstSample,
        savedFirstCrossing: savedFirst, combinedFirstCrossing: firstCrossing,
        detectedBeyondSaved,
        bracketingSavedFrames: probeSourceWorst ? bracketSaved(caseData.saved, probeSourceWorst, probeSourceWorst.field) : null,
      };
    }
    caseResults.push({
      caseId: caseData.id, status, complete, runComplete: caseData.complete,
      field: null, unit: null, evaluatedSamples,
      savedSampleCount: caseData.saved.length, probeSampleCount: caseData.probe.length,
      missingSamples, missingSampleRefs,
      outsideApplicability: applicableChildren.reduce((sum, child) => sum + child.outsideApplicability, 0),
      violations, violatingSamples, violatingSamplesTruncated, firstCrossing,
      worstSample: worstChild.worstSample, worstMargin: worstChild.worstMargin, worstNormalizedMargin: worstChild.worstNormalizedMargin,
      ...(probeComparison ? { probeComparison } : {}), reasons,
    });
  }
  return summarizeRuleResult(rule.id, "combined", rule.mode, null, null, caseResults, childResults);
}

function evaluateRule(rule: NormalizedRule, cases: CaseData[]): RuleResult {
  return rule.type === "combined" ? evaluateCombinedRule(rule, cases) : evaluatePrimitiveRule(rule, cases);
}

function collectRules(results: RuleResult[]): RuleResult[] {
  const out: RuleResult[] = [];
  for (const result of results) {
    out.push(result);
    if (result.children) out.push(...collectRules(result.children));
  }
  return out;
}

export function evaluateDesignLimits(options: DesignLimitsOptions): DesignLimitsReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Design limits arguments must be an object.");
  const unitsRaw = options.units === undefined ? {} : options.units;
  if (!unitsRaw || typeof unitsRaw !== "object" || Array.isArray(unitsRaw)) throw new Error("units must be an object mapping field names to unit strings when given.");
  const units: Record<string, string> = {};
  for (const [field, unit] of Object.entries(unitsRaw as Record<string, unknown>)) {
    if (typeof unit !== "string" || !unit.trim() || unit.length > 40) throw new Error(`units["${field}"] must be a non-empty string up to 40 characters.`);
    units[field] = unit.trim();
  }
  const cases = validateCases(options.cases);
  const ruleIds = new Set<string>();
  const topRules = validateRules(options.rules, units, "rules", ruleIds, 0);
  const results = topRules.map(rule => evaluateRule(rule, cases));
  const allRules = collectRules(results);
  const counts = { pass: 0, fail: 0, indeterminate: 0, notApplicable: 0 };
  for (const result of results) {
    if (result.status === "pass") counts.pass++;
    else if (result.status === "fail") counts.fail++;
    else if (result.status === "indeterminate") counts.indeterminate++;
    else counts.notApplicable++;
  }
  const summaryStatus: RuleStatus = counts.fail > 0 ? "fail"
    : counts.indeterminate > 0 ? "indeterminate"
      : counts.pass > 0 ? "pass" : "not-applicable";

  let governing: GoverningEvent | null = null;
  for (const result of results) {
    const candidate = result.worstSample;
    if (!candidate) continue;
    if (!governing || candidate.normalizedMargin < governing.normalizedMargin - 1e-15 * Math.max(1, Math.abs(governing.normalizedMargin))) {
      const caseStatus = result.caseResults.find(item => item.caseId === candidate.caseId)?.status ?? result.status;
      governing = {
        ruleId: result.id, leafRuleId: candidate.ruleId, caseId: candidate.caseId,
        time: candidate.time, location: candidate.location, source: candidate.source,
        field: candidate.field, value: candidate.value, unit: candidate.unit,
        margin: candidate.margin, normalizedMargin: candidate.normalizedMargin,
        status: caseStatus, sampleRef: candidate.sampleRef,
      };
    }
  }
  let firstCrossing: EvidenceSample | null = null;
  for (const result of results) {
    for (const caseResult of result.caseResults) {
      if (caseResult.firstCrossing) firstCrossing = chooseEarliestCrossing(firstCrossing, caseResult.firstCrossing);
    }
  }
  const affectedRules: DesignLimitsReport["temporalResolution"]["affectedRules"] = [];
  const findings: string[] = [];
  let probeUsed = false;
  for (const caseData of cases) if (caseData.probe.length > 0) probeUsed = true;
  for (const result of allRules) {
    for (const caseResult of result.caseResults) {
      if (caseResult.probeComparison?.detectedBeyondSaved) {
        affectedRules.push({
          ruleId: result.id, caseId: caseResult.caseId,
          probeSample: caseResult.probeComparison.combinedWorstSample?.source === "probe" ? caseResult.probeComparison.combinedWorstSample : null,
          bracketingSavedFrames: caseResult.probeComparison.bracketingSavedFrames,
        });
        const frames = caseResult.probeComparison.bracketingSavedFrames;
        const bracketText = frames && (frames.before || frames.after)
          ? ` between saved frame${frames.before ? ` t=${frames.before.time}${frames.before.value === null ? "" : ` (${frames.before.value})`}` : " none before"} and${frames.after ? ` t=${frames.after.time}${frames.after.value === null ? "" : ` (${frames.after.value})`}` : " none after"}`
          : "";
        const worst = caseResult.probeComparison.combinedWorstSample;
        findings.push(`Rule ${result.id}, case ${caseResult.caseId}: higher-frequency probe detected a more severe event than saved frames (saved ${caseResult.probeComparison.savedStatus} → combined ${caseResult.probeComparison.combinedStatus})${worst ? ` at t=${worst.time} (${worst.sampleRef}, ${worst.source})` : ""}${bracketText}; report the probe sample separately from either neighbouring saved frame.`);
      }
    }
  }
  if (probeUsed && affectedRules.length === 0) findings.push("Higher-frequency probe samples were supplied but did not change any verdict or worsen any worst margin relative to saved frames.");
  if (governing) findings.push(`Governing event: rule ${governing.ruleId} (leaf ${governing.leafRuleId}) case ${governing.caseId} at t=${governing.time}, location ${governing.location} (${governing.source}), value ${governing.value}${governing.unit ? ` ${governing.unit}` : ""}, margin ${governing.margin}, normalized margin ${governing.normalizedMargin}, status ${governing.status}.`);
  if (firstCrossing) findings.push(`First limit crossing: rule ${firstCrossing.ruleId}, case ${firstCrossing.caseId} at t=${firstCrossing.time}, location ${firstCrossing.location} (${firstCrossing.sampleRef}), value ${firstCrossing.value}${firstCrossing.unit ? ` ${firstCrossing.unit}` : ""}.`);
  const seenFindings = new Set<string>();
  for (const result of allRules) {
    for (const caseResult of result.caseResults) {
      if (caseResult.missingSamples > 0 || (caseResult.status === "indeterminate" && !caseResult.reasons.some(reason => reason.includes("missing") || reason.includes("incomplete")))) {
        const note = `Rule ${result.id}, case ${caseResult.caseId}: ${caseResult.status}${caseResult.missingSamples > 0 ? ` (${caseResult.missingSamples} missing field value(s))` : ""}${caseResult.complete ? "" : " (incomplete evidence)"}.`;
        if (!seenFindings.has(note)) { seenFindings.add(note); findings.push(note); }
      }
      if (!caseResult.runComplete && caseResult.status !== "not-applicable") {
        const note = `Case ${caseResult.caseId} is marked incomplete; rule ${result.id} cannot pass on incomplete evidence (status ${caseResult.status}).`;
        if (!seenFindings.has(note)) { seenFindings.add(note); findings.push(note); }
      }
    }
  }
  if (summaryStatus === "indeterminate") findings.push("Overall status is indeterminate because at least one rule has missing fields or an incomplete run without a definite sampled violation.");

  return {
    version: 1,
    cases: cases.map(caseData => ({
      id: caseData.id, runComplete: caseData.complete,
      savedSampleCount: caseData.saved.length, probeSampleCount: caseData.probe.length,
      locations: caseData.locations,
    })),
    settings: { unitDeclarations: units, ruleCount: topRules.length },
    rules: results,
    summary: { status: summaryStatus, ...counts },
    governing, firstCrossing,
    temporalResolution: {
      probeUsed, probeDetectedBeyondSaved: affectedRules.length > 0,
      affectedRules,
    },
    findings: [...new Set(findings)],
    formula: "For max, pass when x <= limit and margin = limit − x. For min, pass when x >= limit and margin = x − limit. For absMax (limit >= 0), pass when |x| <= limit and margin = limit − |x|. For band, pass when lower <= x <= upper and margin = min(x − lower, upper − x). normalizedMargin = margin / scale with scale = max(|limit|, |x|, 1e-12) (absMax uses max(limit, |x|, 1e-12); band uses max(|lower|, |upper|, 1e-12)); smaller normalizedMargin is worse and crosses zero at the limit. For duration rules, samples are active when x > threshold (above), x < threshold (below) or |x| > threshold (absAbove); consecutive active samples at one location form an excursion with observed duration = lastActiveTime − firstActiveTime and margin = maxDurationSeconds − longestObservedDuration; exceedance is duration > maxDurationSeconds. Combined rules combine per-case child statuses: all fails if any child fails, is indeterminate if any child is indeterminate, else passes when all applicable children pass; any passes if any child passes, else is indeterminate if any child is indeterminate, else fails when all applicable children fail. A verdict is fail if any sampled violation exists; else indeterminate if a required field value is missing or the run is marked incomplete; else pass when at least one applicable value was evaluated. Higher-frequency probe samples are additional times merged with saved frames for the combined verdict; probeComparison reports saved-only versus combined status and the closest saved frames bracketing a probe worst sample. The governing event is the sample with the smallest normalizedMargin; the first crossing is the earliest violating sample by time.",
    assumptions: [
      "Signed max and min rules define one-sided acceptance limits; absMax limits magnitude symmetrically; band defines two-sided [lower, upper] acceptance; duration rules count the observed contiguous active span measured between the first and last active samples at one location, so a single active sample has observed duration zero.",
      "Missing field values (absent, null or undefined) are counted, never replaced by zero or interpolated; a run is incomplete when complete === false. Pass requires complete evidence; an observed sampled violation fails even when other values are missing or the run is incomplete, with complete:false and reasons stating the missing/incomplete evidence.",
      "A rule with no sample inside its time/location applicability range, or excluded by appliesTo.cases, is not-applicable rather than passed; outsideApplicability counts samples filtered out by time/location. Applicability time bounds are inclusive and locations match exact strings.",
      "When a rule declares unit and units[field] is also declared they must be identical or validation fails; no unit conversion is performed and margins inherit the field unit (duration margins are in seconds).",
      "Only the supplied finite samples are evaluated: peaks, crossings and durations between saved frames are unknowable from saved frames alone, which is why optional higher-frequency probe samples are accepted and compared; the report keeps probe samples labelled source:\"probe\" and saved frames source:\"saved\", never blending them into an unlabeled synthetic frame.",
      "When a probe detects a more severe event than saved frames, probeComparison reports savedStatus, combinedStatus, saved/combined worst samples, first crossings and the nearest saved frames before and after the probe worst sample; the probe sample is reported at its actual time and is not attributed to either frame. Probe times must be additional times (not duplicates of saved location/time pairs) and are validated per location in strictly increasing order.",
      "Combined rules nest child rule outputs logically (all/any) with conservative evidence completeness; child results are retained under children and the parent cites the child with the smallest normalizedMargin. For any, one passing child satisfies the rule regardless of another failing child, while an indeterminate child makes the outcome indeterminate only when no child passes and no child fails decisively.",
      "Equal margins bind deterministically by earliest time, then location, then saved-before-probe; governing events and first crossings cite the exact sampleRef (source:case:location@time), value, location, margin and unit so every verdict is traceable to sampled evidence.",
    ],
    exclusions: [
      "No finite-element solve, interpolation, curve fitting, rainflow counting or time-history resampling is performed; the tool evaluates only the explicitly supplied samples and probe times.",
      "No automatic interpolation between saved frames or probe samples is used to estimate peaks or crossing times, and no hidden sub-frame excursion is invented; values between samples are explicitly unknown.",
      "Unit conversion, material/run validity, solver convergence, solver-run completeness beyond the caller's complete flag, sign-convention derivation and multi-axis vector invariants are not evaluated here.",
      "Duration rules observe only sampled contiguous active spans and cannot detect an unobserved active interval shorter than the sample spacing or lying inside a gap; missing samples break continuity and mark evidence uncertain.",
      "Combined rules operate on whole case histories, not time-synchronized boolean conditions at identical sample times; cross-field temporal coincidence must be represented by a single supplied field or checked separately.",
      "Applicability ranges filter samples by exact location labels and inclusive time bounds only; they do not validate that a location exists in a mesh, that a time range covers the complete physical event, or that case names correspond to actual solver runs.",
    ],
  };
}

export function designLimitsTool(): AppTool {
  return {
    name: "app__run_design_limits",
    description:
      "Read-only design limits and governing events over explicit sampled case histories. Cases carry saved samples [{time, location?, values:{field:number|null}}] plus optional additional higher-frequency probeSamples; rules are signed max, min, absMax, band, duration ({metric:'above'|'below'|'absAbove', threshold, maxDurationSeconds}) and logically combined {type:'combined', mode:'all'|'any', rules} with optional appliesTo {startTime,endTime,locations,cases} and units. Evaluates limits with explicit margins and normalized margins, reports first crossing, worst margin and governing case/time/location/source with exact sampled evidence (violatingSamples, firstCrossing, worstSample, sampleRef, reasons), marks missing fields/incomplete runs indeterminate unless a definite violation is sampled, flags probe detections between saved frames with bracketing saved frames, supports combined rules, applicability ranges and units consistency. Never interpolates hidden samples, solves or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["cases", "rules"],
      properties: {
        units: { type: "object", additionalProperties: { type: "string", minLength: 1 } },
        cases: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "samples"],
            properties: {
              id: { type: "string", minLength: 1 },
              complete: { type: "boolean" },
              samples: {
                type: "array", maxItems: 50000,
                items: {
                  type: "object", additionalProperties: false, required: ["time", "values"],
                  properties: {
                    time: { type: "number" },
                    location: { type: "string", minLength: 1 },
                    values: { type: "object", additionalProperties: { anyOf: [{ type: "number" }, { type: "null" }] } },
                  },
                },
              },
              probeSamples: {
                type: "array", maxItems: 50000,
                items: {
                  type: "object", additionalProperties: false, required: ["time", "values"],
                  properties: {
                    time: { type: "number" },
                    location: { type: "string", minLength: 1 },
                    values: { type: "object", additionalProperties: { anyOf: [{ type: "number" }, { type: "null" }] } },
                  },
                },
              },
            },
          },
        },
        rules: {
          type: "array", minItems: 1, maxItems: 100,
          items: {
            type: "object", required: ["type"],
            properties: {
              id: { type: "string", minLength: 1 },
              type: { type: "string", enum: ["max", "min", "absMax", "band", "duration", "combined"] },
              field: { type: "string", minLength: 1 },
              limit: { type: "number" },
              lower: { type: "number" },
              upper: { type: "number" },
              metric: { type: "string", enum: ["above", "below", "absAbove"] },
              threshold: { type: "number" },
              maxDurationSeconds: { type: "number", exclusiveMinimum: 0 },
              unit: { type: "string", minLength: 1 },
              mode: { type: "string", enum: ["all", "any"] },
              rules: { type: "array", items: { type: "object" } },
              appliesTo: {
                type: "object", additionalProperties: false,
                properties: {
                  startTime: { type: "number" },
                  endTime: { type: "number" },
                  locations: { type: "array", minItems: 1, items: { type: "string", minLength: 1 } },
                  cases: { type: "array", minItems: 1, items: { type: "string", minLength: 1 } },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateDesignLimits(args as unknown as DesignLimitsOptions),
  };
}
