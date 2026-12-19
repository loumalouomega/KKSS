/**
 * Benchmark cards with independent replay checks (pure, Electron-free).
 *
 * A card attaches a reference calculation, target unit, named sampling point,
 * load-case inputs, tolerances and pinned solver version to a starter. Replay
 * records are checked against the card: solver/build identity, unchanged load
 * inputs (a changed load invalidates the old comparison), named point, unit
 * conversion, tolerance comparison and raw-result provenance. Failed, missing
 * and invalid checks retain reasons and raw-result references; accepted
 * reproductions record who reproduced the card and on which build. No solver
 * is run and nothing is written.
 */
import type { AppTool } from "../chat/appTools";

export interface BenchmarkCardInput {
  id: string;
  starter: string;
  title?: string;
  solver: { name: string; version: string };
  reference: {
    value: number;
    unit: string;
    calculation: string;
    samplingRule: string;
    location: string;
    inputs: Record<string, number>;
    tolerances: { relativePercent?: number; absolute?: number };
  };
}
export interface BenchmarkRawResultInput {
  path: string;
  revision?: string;
}
export interface BenchmarkReplayBuildInput {
  solverName: string;
  solverVersion: string;
  appVersion?: string;
  platform?: string;
  revision?: string;
}
export interface BenchmarkReplayInput {
  id?: string;
  cardId: string;
  reproducedBy: string;
  build: BenchmarkReplayBuildInput;
  inputs: Record<string, number>;
  observed: {
    value: number | null;
    unit: string;
    location: string;
    rawResults?: BenchmarkRawResultInput[];
  };
}
export interface BenchmarkCardOptions {
  cards: BenchmarkCardInput[];
  replays: BenchmarkReplayInput[];
}

const UNITS: Record<string, { dimension: string; factor: number }> = {
  "1": { dimension: "dimensionless", factor: 1 },
  dimensionless: { dimension: "dimensionless", factor: 1 },
  m: { dimension: "length", factor: 1 },
  cm: { dimension: "length", factor: 1e-2 },
  mm: { dimension: "length", factor: 1e-3 },
  Pa: { dimension: "pressure", factor: 1 },
  kPa: { dimension: "pressure", factor: 1e3 },
  MPa: { dimension: "pressure", factor: 1e6 },
  GPa: { dimension: "pressure", factor: 1e9 },
  N: { dimension: "force", factor: 1 },
  kN: { dimension: "force", factor: 1e3 },
  "m/s": { dimension: "velocity", factor: 1 },
  "mm/s": { dimension: "velocity", factor: 1e-3 },
};

export type BenchmarkCheckStatus =
  | "passed"
  | "failed"
  | "missing-observation"
  | "location-mismatch"
  | "invalid-load-case"
  | "solver-version-mismatch"
  | "unit-mismatch";

export interface BenchmarkCheckResult {
  replayId: string;
  cardId: string;
  reproducedBy: string;
  build: BenchmarkReplayBuildInput;
  solverMatches: boolean;
  inputsMatch: boolean;
  inputDifferences: Array<{ key: string; reference: number | null; replay: number | null }>;
  locationMatches: boolean;
  unitCompatible: boolean;
  unitConversion: { from: string; to: string; factor: number } | null;
  observedValue: number | null;
  observedConvertedValue: number | null;
  observedUnit: string;
  referenceValue: number;
  referenceUnit: string;
  difference: number | null;
  absoluteDifference: number | null;
  relativeDifferencePercent: number | null;
  withinRelativeTolerance: boolean | null;
  withinAbsoluteTolerance: boolean | null;
  withinTolerance: boolean | null;
  tolerances: { relativePercent: number | null; absolute: number | null };
  status: BenchmarkCheckStatus;
  passed: boolean;
  reasons: string[];
  rawResults: Array<{ path: string; revision: string | null }>;
  rawResultSummary: string;
}
export interface BenchmarkCardReport {
  version: 1;
  cards: Array<{
    id: string;
    starter: string;
    title: string | null;
    solver: { name: string; version: string };
    reference: {
      value: number; unit: string; calculation: string; samplingRule: string; location: string;
      inputs: Record<string, number>;
      tolerances: { relativePercent: number | null; absolute: number | null };
    };
    status: "reproduced" | "failed-checks" | "not-reproduced";
    replayIds: string[];
    passedReplayIds: string[];
    failedOrInvalidReplayIds: string[];
    missingObservationReplayIds: string[];
    reproductions: Array<{
      replayId: string; reproducedBy: string; build: BenchmarkReplayBuildInput;
      observedValue: number; observedUnit: string; referenceValue: number; referenceUnit: string;
      rawResults: Array<{ path: string; revision: string | null }>;
    }>;
    findings: string[];
  }>;
  checks: BenchmarkCheckResult[];
  summary: {
    cardCount: number; replayCount: number;
    reproducedCards: number; failedCards: number; unreproducedCards: number;
    passedReplays: number; failedReplays: number;
    statusCounts: Record<BenchmarkCheckStatus, number>;
  };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;

function parseString(value: unknown, path: string, maxLength = 160): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 160): string | null {
  if (value === undefined || value === null) return null;
  return parseString(value, path, maxLength);
}
function parseUnit(value: unknown, path: string): { unit: string; dimension: string; factor: number } {
  const unit = parseString(value, path, 40);
  const info = UNITS[unit];
  if (!info) throw new Error(`${path} uses unsupported unit "${unit}" (supported: ${Object.keys(UNITS).join(", ")}).`);
  return { unit, dimension: info.dimension, factor: info.factor };
}
function parseInputs(raw: unknown, path: string): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be a non-empty object of finite numbers.`);
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length < 1) throw new Error(`${path} must contain at least one input.`);
  if (entries.length > 200) throw new Error(`${path} is limited to 200 entries.`);
  const out: Record<string, number> = {};
  for (const [key, value] of entries) {
    if (!key.trim() || key.length > 120) throw new Error(`${path} has an invalid key "${key}".`);
    if (!finite(value)) throw new Error(`${path}["${key}"] must be a finite number.`);
    out[key.trim()] = value;
  }
  return out;
}

export function evaluateBenchmarkCard(options: BenchmarkCardOptions): BenchmarkCardReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Benchmark-card arguments must be an object.");
  if (!Array.isArray(options.cards) || options.cards.length < 1) throw new Error("cards needs at least one card.");
  if (options.cards.length > 200) throw new Error("cards is limited to 200 entries.");
  const cardIds = new Set<string>();
  const cards = options.cards.map((raw, index) => {
    const path = `cards[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 100);
    if (cardIds.has(id)) throw new Error(`Duplicate card id "${id}".`);
    cardIds.add(id);
    const starter = parseString(record.starter, `${path}.starter`, 120);
    const title = parseOptionalString(record.title, `${path}.title`, 160);
    if (!record.solver || typeof record.solver !== "object" || Array.isArray(record.solver)) throw new Error(`${path}.solver must be an object.`);
    const solverRecord = record.solver as unknown as Record<string, unknown>;
    const solver = { name: parseString(solverRecord.name, `${path}.solver.name`, 120), version: parseString(solverRecord.version, `${path}.solver.version`, 80) };
    if (!record.reference || typeof record.reference !== "object" || Array.isArray(record.reference)) throw new Error(`${path}.reference must be an object.`);
    const ref = record.reference as unknown as Record<string, unknown>;
    if (!finite(ref.value)) throw new Error(`${path}.reference.value must be a finite number.`);
    parseUnit(ref.unit, `${path}.reference.unit`);
    const calculation = parseString(ref.calculation, `${path}.reference.calculation`, 300);
    const samplingRule = parseString(ref.samplingRule, `${path}.reference.samplingRule`, 300);
    const location = parseString(ref.location, `${path}.reference.location`, 160);
    const inputs = parseInputs(ref.inputs, `${path}.reference.inputs`);
    if (!ref.tolerances || typeof ref.tolerances !== "object" || Array.isArray(ref.tolerances)) throw new Error(`${path}.reference.tolerances must be an object.`);
    const tolRecord = ref.tolerances as unknown as Record<string, unknown>;
    let relativePercent: number | null = null;
    let absolute: number | null = null;
    if (tolRecord.relativePercent !== undefined) {
      if (!nonNegative(tolRecord.relativePercent)) throw new Error(`${path}.reference.tolerances.relativePercent must be a non-negative finite number when given.`);
      relativePercent = tolRecord.relativePercent as number;
    }
    if (tolRecord.absolute !== undefined) {
      if (!nonNegative(tolRecord.absolute)) throw new Error(`${path}.reference.tolerances.absolute must be a non-negative finite number when given.`);
      absolute = tolRecord.absolute as number;
    }
    if (relativePercent === null && absolute === null) throw new Error(`${path}.reference.tolerances requires relativePercent and/or absolute.`);
    return {
      id, starter, title: title ?? undefined, solver,
      reference: {
        value: ref.value as number, unit: parseUnit(ref.unit, `${path}.reference.unit`).unit,
        unitDimension: parseUnit(ref.unit, `${path}.reference.unit`).dimension,
        calculation, samplingRule, location, inputs,
        tolerances: { relativePercent, absolute },
      },
    };
  });
  const cardById = new Map(cards.map(card => [card.id, card]));

  if (!Array.isArray(options.replays)) throw new Error("replays must be an array.");
  if (options.replays.length > 2000) throw new Error("replays is limited to 2000 entries.");
  const replayIds = new Set<string>();
  const replays = options.replays.map((raw, index) => {
    const path = `replays[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseOptionalString(record.id, `${path}.id`, 100) ?? `replay-${index + 1}`;
    if (replayIds.has(id)) throw new Error(`Duplicate replay id "${id}".`);
    replayIds.add(id);
    const cardId = parseString(record.cardId, `${path}.cardId`, 100);
    if (!cardById.has(cardId)) throw new Error(`${path}.cardId references unknown card "${cardId}".`);
    const reproducedBy = parseString(record.reproducedBy, `${path}.reproducedBy`, 120);
    if (!record.build || typeof record.build !== "object" || Array.isArray(record.build)) throw new Error(`${path}.build must be an object.`);
    const b = record.build as unknown as Record<string, unknown>;
    const build: BenchmarkReplayBuildInput = {
      solverName: parseString(b.solverName, `${path}.build.solverName`, 120),
      solverVersion: parseString(b.solverVersion, `${path}.build.solverVersion`, 80),
      ...(b.appVersion !== undefined ? { appVersion: parseString(b.appVersion, `${path}.build.appVersion`, 80) } : {}),
      ...(b.platform !== undefined ? { platform: parseString(b.platform, `${path}.build.platform`, 80) } : {}),
      ...(b.revision !== undefined ? { revision: parseString(b.revision, `${path}.build.revision`, 120) } : {}),
    };
    const inputs = parseInputs(record.inputs, `${path}.inputs`);
    if (!record.observed || typeof record.observed !== "object" || Array.isArray(record.observed)) throw new Error(`${path}.observed must be an object.`);
    const o = record.observed as unknown as Record<string, unknown>;
    let value: number | null = null;
    if (o.value !== null) {
      if (!finite(o.value)) throw new Error(`${path}.observed.value must be a finite number or null.`);
      value = o.value as number;
    }
    const unit = parseUnit(o.unit, `${path}.observed.unit`).unit;
    const location = parseString(o.location, `${path}.observed.location`, 160);
    const rawResultsInput = o.rawResults === undefined ? [] : o.rawResults;
    if (!Array.isArray(rawResultsInput)) throw new Error(`${path}.observed.rawResults must be an array when given.`);
    if (rawResultsInput.length > 100) throw new Error(`${path}.observed.rawResults is limited to 100 entries.`);
    const seenPaths = new Set<string>();
    const rawResults = rawResultsInput.map((rawResult, ri) => {
      const rPath = `${path}.observed.rawResults[${ri}]`;
      if (!rawResult || typeof rawResult !== "object" || Array.isArray(rawResult)) throw new Error(`${rPath} must be an object.`);
      const r = rawResult as unknown as Record<string, unknown>;
      const resultPath = parseString(r.path, `${rPath}.path`, 200);
      if (seenPaths.has(resultPath)) throw new Error(`${rPath} repeats path "${resultPath}".`);
      seenPaths.add(resultPath);
      return { path: resultPath, revision: parseOptionalString(r.revision, `${rPath}.revision`, 120) };
    });
    return { id, cardId, reproducedBy, build, inputs, observed: { value, unit, location, rawResults } };
  });

  const checks: BenchmarkCheckResult[] = [];
  for (const replay of replays) {
    const card = cardById.get(replay.cardId) as typeof cards[number];
    const reasons: string[] = [];
    const solverMatches = replay.build.solverName === card.solver.name && replay.build.solverVersion === card.solver.version;
    if (!solverMatches) {
      reasons.push(`Build solver "${replay.build.solverName} ${replay.build.solverVersion}" does not match the card's pinned solver "${card.solver.name} ${card.solver.version}".`);
    }
    const inputKeys = [...new Set([...Object.keys(card.reference.inputs), ...Object.keys(replay.inputs)])].sort();
    const inputDifferences: Array<{ key: string; reference: number | null; replay: number | null }> = [];
    for (const key of inputKeys) {
      const refValue = key in card.reference.inputs ? card.reference.inputs[key] : null;
      const replayValue = key in replay.inputs ? replay.inputs[key] : null;
      if (refValue !== replayValue) {
        inputDifferences.push({ key, reference: refValue, replay: replayValue });
        if (refValue === null) reasons.push(`Replay adds input "${key}" (${replayValue}) not declared by the card reference.`);
        else if (replayValue === null) reasons.push(`Replay is missing card input "${key}" (reference ${refValue}).`);
        else reasons.push(`Input "${key}" changed from ${refValue} to ${replayValue}; the reference comparison for the old load case is no longer valid.`);
      }
    }
    const inputsMatch = inputDifferences.length === 0;
    const locationMatches = replay.observed.location === card.reference.location;
    if (!locationMatches) {
      reasons.push(`Named point/location mismatch: reference sampling location "${card.reference.location}" vs observed "${replay.observed.location}".`);
    }
    const observedUnitInfo = UNITS[replay.observed.unit];
    const unitCompatible = observedUnitInfo.dimension === card.reference.unitDimension;
    let unitConversion: { from: string; to: string; factor: number } | null = null;
    let observedConvertedValue: number | null = null;
    if (!unitCompatible) {
      reasons.push(`Observed unit "${replay.observed.unit}" (${observedUnitInfo.dimension}) cannot be converted to reference unit "${card.reference.unit}" (${card.reference.unitDimension}).`);
    } else {
      const factor = observedUnitInfo.factor / UNITS[card.reference.unit].factor;
      unitConversion = { from: replay.observed.unit, to: card.reference.unit, factor: round(factor) };
      if (replay.observed.value !== null) observedConvertedValue = replay.observed.value * factor;
    }
    let difference: number | null = null;
    let absoluteDifference: number | null = null;
    let relativeDifferencePercent: number | null = null;
    let withinRelativeTolerance: boolean | null = null;
    let withinAbsoluteTolerance: boolean | null = null;
    let withinTolerance: boolean | null = null;
    const relativeTol = card.reference.tolerances.relativePercent;
    const absoluteTol = card.reference.tolerances.absolute;
    if (replay.observed.value === null) {
      reasons.push(`Missing observation at named point "${card.reference.location}" for card "${card.id}".`);
    } else if (unitCompatible && observedConvertedValue !== null) {
      difference = observedConvertedValue - card.reference.value;
      absoluteDifference = Math.abs(difference);
      relativeDifferencePercent = card.reference.value !== 0 ? (difference / Math.abs(card.reference.value)) * 100 : null;
      withinRelativeTolerance = relativeTol === null ? null : relativeDifferencePercent !== null && Math.abs(relativeDifferencePercent) <= relativeTol;
      withinAbsoluteTolerance = absoluteTol === null ? null : absoluteDifference <= absoluteTol;
      withinTolerance = withinRelativeTolerance === true || withinAbsoluteTolerance === true;
      if (!withinTolerance) {
        const relText = relativeTol === null ? "relative tolerance not set" : relativeDifferencePercent === null ? "relative difference undefined (reference value 0)" : `relative ${round(Math.abs(relativeDifferencePercent))}% > ${relativeTol}%`;
        const absText = absoluteTol === null ? "absolute tolerance not set" : `absolute ${round(absoluteDifference)} > ${absoluteTol}`;
        reasons.push(`Observed value ${round(observedConvertedValue)} ${card.reference.unit} differs from reference ${round(card.reference.value)} ${card.reference.unit} at "${card.reference.location}" (${relText}; ${absText}).`);
      }
    }
    let status: BenchmarkCheckStatus;
    if (!solverMatches) status = "solver-version-mismatch";
    else if (!inputsMatch) status = "invalid-load-case";
    else if (!locationMatches) status = "location-mismatch";
    else if (!unitCompatible) status = "unit-mismatch";
    else if (replay.observed.value === null) status = "missing-observation";
    else if (withinTolerance === true) status = "passed";
    else status = "failed";
    const passed = status === "passed";
    const rawResults = replay.observed.rawResults;
    const rawResultSummary = rawResults.length > 0
      ? rawResults.map(result => `${result.path}${result.revision ? `@${result.revision}` : ""}`).join(", ")
      : "unavailable (no rawResults supplied)";
    checks.push({
      replayId: replay.id, cardId: replay.cardId, reproducedBy: replay.reproducedBy, build: replay.build,
      solverMatches, inputsMatch, inputDifferences, locationMatches, unitCompatible, unitConversion,
      observedValue: replay.observed.value,
      observedConvertedValue: observedConvertedValue === null ? null : round(observedConvertedValue),
      observedUnit: replay.observed.unit,
      referenceValue: round(card.reference.value), referenceUnit: card.reference.unit,
      difference: difference === null ? null : round(difference),
      absoluteDifference: absoluteDifference === null ? null : round(absoluteDifference),
      relativeDifferencePercent: relativeDifferencePercent === null ? null : round(relativeDifferencePercent),
      withinRelativeTolerance, withinAbsoluteTolerance, withinTolerance,
      tolerances: { relativePercent: relativeTol, absolute: absoluteTol },
      status, passed, reasons: [...new Set(reasons)], rawResults, rawResultSummary,
    });
  }

  const cardReports: BenchmarkCardReport["cards"] = cards.map(card => {
    const cardChecks = checks.filter(check => check.cardId === card.id);
    const passedChecks = cardChecks.filter(check => check.passed);
    const missingChecks = cardChecks.filter(check => check.status === "missing-observation");
    const otherChecks = cardChecks.filter(check => !check.passed && check.status !== "missing-observation");
    const reproductions = passedChecks.map(check => ({
      replayId: check.replayId, reproducedBy: check.reproducedBy, build: check.build,
      observedValue: check.observedConvertedValue as number, observedUnit: card.reference.unit,
      referenceValue: card.reference.value, referenceUnit: card.reference.unit,
      rawResults: check.rawResults,
    }));
    const status: "reproduced" | "failed-checks" | "not-reproduced" = passedChecks.length > 0
      ? "reproduced"
      : cardChecks.length > 0 ? "failed-checks" : "not-reproduced";
    const cardFindings: string[] = [];
    if (cardChecks.length === 0) {
      cardFindings.push(`Card "${card.id}" (${card.starter}) has no replay records; not yet reproduced.`);
    }
    for (const check of cardChecks) {
      const buildText = `${check.build.solverName} ${check.build.solverVersion}${check.build.appVersion ? `, app ${check.build.appVersion}` : ""}${check.build.platform ? `, ${check.build.platform}` : ""}${check.build.revision ? `, rev ${check.build.revision}` : ""}`;
      if (check.passed) {
        cardFindings.push(`Card "${card.id}" replay "${check.replayId}" reproduced by ${check.reproducedBy} on ${buildText}: observed ${round(check.observedConvertedValue as number)} ${card.reference.unit} at "${card.reference.location}" within tolerance; raw results: ${check.rawResultSummary}.`);
      } else {
        cardFindings.push(`Card "${card.id}" replay "${check.replayId}" (${check.reproducedBy} on ${buildText}) ${check.status}: ${check.reasons.join(" ")} Raw results: ${check.rawResultSummary}.`);
      }
    }
    return {
      id: card.id, starter: card.starter, title: card.title ?? null, solver: card.solver,
      reference: {
        value: round(card.reference.value), unit: card.reference.unit,
        calculation: card.reference.calculation, samplingRule: card.reference.samplingRule,
        location: card.reference.location,
        inputs: card.reference.inputs,
        tolerances: { relativePercent: card.reference.tolerances.relativePercent, absolute: card.reference.tolerances.absolute },
      },
      status, replayIds: cardChecks.map(check => check.replayId),
      passedReplayIds: passedChecks.map(check => check.replayId),
      failedOrInvalidReplayIds: otherChecks.map(check => check.replayId),
      missingObservationReplayIds: missingChecks.map(check => check.replayId),
      reproductions, findings: cardFindings,
    };
  });

  const statusCounts: Record<BenchmarkCheckStatus, number> = {
    passed: 0, failed: 0, "missing-observation": 0, "location-mismatch": 0,
    "invalid-load-case": 0, "solver-version-mismatch": 0, "unit-mismatch": 0,
  };
  for (const check of checks) statusCounts[check.status] += 1;
  const summary = {
    cardCount: cards.length, replayCount: checks.length,
    reproducedCards: cardReports.filter(card => card.status === "reproduced").length,
    failedCards: cardReports.filter(card => card.status === "failed-checks").length,
    unreproducedCards: cardReports.filter(card => card.status === "not-reproduced").length,
    passedReplays: statusCounts.passed,
    failedReplays: checks.filter(check => !check.passed).length,
    statusCounts,
  };
  const findings = [...new Set(cardReports.flatMap(card => card.findings))];

  return {
    version: 1,
    cards: cardReports, checks, summary, findings,
    formula: "A card pins starter, solver name/version, reference value/unit, calculation, sampling rule, named location, load-case inputs and tolerances (relativePercent and/or absolute). For each replay: solverMatches requires both solverName and solverVersion equality; inputsMatch requires identical input keys and numeric values (a changed, added or missing load input invalidates the old comparison); named point requires observed.location = reference.location; unit conversion factor = unitFactor(observedUnit)/unitFactor(referenceUnit), converted observed value = observed × factor, compatible only within the same unit dimension. difference = convertedObserved − referenceValue; absoluteDifference = |difference|; relativeDifferencePercent = 100 × difference / |referenceValue| (null when referenceValue = 0); withinRelativeTolerance = |relativeDifferencePercent| ≤ relativePercent (when set); withinAbsoluteTolerance = absoluteDifference ≤ absolute (when set); withinTolerance = either supplied tolerance passes. Check status priority: solver-version-mismatch → invalid-load-case → location-mismatch → unit-mismatch → missing-observation → failed/passed. Status passed only when no check fails; passed reproductions record who reproduced it and the build plus raw-result paths/revisions.",
    assumptions: [
      "Cards and replays are explicit caller-supplied records; the card's reference calculation, sampling rule, named point, load inputs, tolerances and pinned solver version describe the starter being checked, while each replay supplies the observed scalar at its named point and build identity.",
      "Replay inputs must match the card reference inputs key-for-key and value-for-value for a valid comparison; any changed, missing or added input marks the old comparison invalid with the changed values named, even if the observed value happens to fall within tolerance.",
      "Units are converted with an explicit linear unit table (length, pressure, force, velocity, dimensionless); incompatible known dimensions produce a unit-mismatch check, unknown units are refused, and temperature offsets or compound units are outside this conversion table.",
      "A supplied tolerance succeeds when either the declared relative or absolute tolerance passes; a zero reference value leaves relative difference undefined and needs an absolute tolerance to pass. Tolerances are the caller's declared acceptance bounds, not a statistical confidence interval.",
      "Only passed checks count as reproductions and record reproducedBy plus the full build identity (solver name/version and optional app/platform/revision); failed, invalid, missing or mismatched replays remain in checks with reasons. Raw-result references are recorded whenever supplied and explicitly reported as unavailable when absent.",
      "The tool never runs a solver, starter, replay or build; it compares and records explicit numbers, identities and references. A passed check certifies only agreement of that replay with the declared card within tolerance.",
    ],
    exclusions: [
      "No simulation, starter execution, build detection, version inference or file read is performed; build identities, replay inputs/observations and raw-result paths/revisions are supplied as strings/numbers and not independently verified on disk.",
      "Reference calculations and sampling rules are descriptive labels stored with the card; the tool does not evaluate the formula, locate the named point in a mesh, verify that the observed scalar came from that point/raw file, or determine whether changing load inputs changes physics beyond invalidating the old comparison.",
      "Tolerance checking is a scalar comparison only: no field/point interpolation, time-series selection, mesh convergence, uncertainty quantification or comparison of multiple reference quantities per card is performed, and the named point is matched by exact string equality.",
      "A passed replay is not a physical validation or solver certification; different builds are rejected by exact name/version strings without checking binary compatibility, and matching versions do not prove identical results.",
      "Raw-result references contain only paths/revisions supplied by the caller; the tool does not hash, open or validate them, and failed/missing checks explicitly say when no raw result reference was supplied instead of fabricating one.",
    ],
  };
}
export function benchmarkCardTool(): AppTool {
  return {
    name: "app__run_benchmark_card_check",
    description:
      "Read-only benchmark-card replay check over explicit cards and replay records. Each card pins a starter, reference calculation/value/unit, sampling rule, named point, load-case inputs, tolerances and solver build; replays are checked for solver build match, unchanged load inputs (changed/missing/added inputs invalidate the old comparison), named-point location, unit conversion, tolerance agreement and raw-result references. Records who reproduced each card on which build for passed checks; reports failed, missing, invalid and solver-mismatch checks with reasons and raw-result paths/revisions. Never runs a solver, verifies files or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["cards", "replays"],
      properties: {
        cards: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "starter", "solver", "reference"],
            properties: {
              id: { type: "string", minLength: 1 }, starter: { type: "string", minLength: 1 }, title: { type: "string", minLength: 1 },
              solver: {
                type: "object", additionalProperties: false, required: ["name", "version"],
                properties: { name: { type: "string", minLength: 1 }, version: { type: "string", minLength: 1 } },
              },
              reference: {
                type: "object", additionalProperties: false, required: ["value", "unit", "calculation", "samplingRule", "location", "inputs", "tolerances"],
                properties: {
                  value: { type: "number" }, unit: { type: "string", minLength: 1 },
                  calculation: { type: "string", minLength: 1 }, samplingRule: { type: "string", minLength: 1 },
                  location: { type: "string", minLength: 1 },
                  inputs: { type: "object", minProperties: 1, additionalProperties: { type: "number" } },
                  tolerances: {
                    type: "object", additionalProperties: false,
                    properties: { relativePercent: { type: "number", minimum: 0 }, absolute: { type: "number", minimum: 0 } },
                  },
                },
              },
            },
          },
        },
        replays: {
          type: "array", maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["cardId", "reproducedBy", "build", "inputs", "observed"],
            properties: {
              id: { type: "string", minLength: 1 }, cardId: { type: "string", minLength: 1 },
              reproducedBy: { type: "string", minLength: 1 },
              build: {
                type: "object", additionalProperties: false, required: ["solverName", "solverVersion"],
                properties: {
                  solverName: { type: "string", minLength: 1 }, solverVersion: { type: "string", minLength: 1 },
                  appVersion: { type: "string", minLength: 1 }, platform: { type: "string", minLength: 1 },
                  revision: { type: "string", minLength: 1 },
                },
              },
              inputs: { type: "object", minProperties: 1, additionalProperties: { type: "number" } },
              observed: {
                type: "object", additionalProperties: false, required: ["value", "unit", "location"],
                properties: {
                  value: { type: ["number", "null"] }, unit: { type: "string", minLength: 1 },
                  location: { type: "string", minLength: 1 },
                  rawResults: {
                    type: "array", maxItems: 100,
                    items: {
                      type: "object", additionalProperties: false, required: ["path"],
                      properties: { path: { type: "string", minLength: 1 }, revision: { type: "string", minLength: 1 } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateBenchmarkCard(args as unknown as BenchmarkCardOptions),
  };
}
