/**
 * Load cases, combinations and envelopes over explicit linear responses
 * (pure, Electron-free).
 *
 * Actions are declared as permanent, variable or accidental load cases with
 * signed combination factors, sign rules, exclusivity groups, a stiffness
 * revision and response values. Compatible linear responses are superposed per
 * combination; missing responses/values or conflicting units stay null with a
 * reason instead of becoming zero. Cases flagged with contact change,
 * plasticity or geometric nonlinearity require a dedicated solve (linear
 * superposition is refused) and a matching-revision direct solve is needed to
 * place that combination in the envelope. Direct solves are compared with the
 * linear superposition, and a mismatched stiffness revision rejects the
 * comparison and the direct result. The envelope retains the governing
 * combination per response minimum and maximum, with preview counts of
 * factors, exclusions, linear/dedicated combinations and solve counts.
 * Nothing is solved or written.
 */
import type { AppTool } from "../chat/appTools";
import { resolveBeamRuns, type RunCombinationsOptions } from "./beamRunCases";

export type ActionType = "permanent" | "variable" | "accidental";
export type SignRule = "positive" | "negative" | "either";
export interface LoadResponseInput {
  id: string;
  value: number | null;
  unit?: string;
  label?: string;
}
export interface LoadCaseInput {
  id: string;
  actionType: ActionType;
  label?: string;
  stiffnessRevision: string;
  changeContact?: boolean;
  plasticity?: boolean;
  geometricNonlinearity?: boolean;
  responses: LoadResponseInput[];
}
export interface CombinationInput {
  id?: string;
  label?: string;
  factors: Record<string, number>;
}
export interface DirectSolveInput {
  combinationId: string;
  stiffnessRevision: string;
  responses: Array<{ id: string; value: number | null; unit?: string }>;
}
export interface LoadCombinationsOptions {
  cases: LoadCaseInput[];
  combinations: CombinationInput[];
  exclusivityGroups?: Record<string, string[]>;
  signRules?: Record<string, SignRule>;
  directSolves?: DirectSolveInput[];
  units?: Record<string, string>;
  comparisonTolerancePercent?: number;
}
export type CombinationStatus =
  | "available"
  | "requires-dedicated-solve"
  | "incompatible-stiffness"
  | "excluded";
export interface CombinationResponseResult {
  id: string;
  value: number | null;
  unit: string | null;
  status: "available" | "unavailable";
  source: "linear-superposition" | "direct-solve" | null;
  reason?: string;
}
export interface ComparisonResponseRow {
  id: string;
  linearValue: number | null;
  directValue: number | null;
  unit: string | null;
  absoluteDifference: number | null;
  relativeDifferencePercent: number | null;
  withinTolerance: boolean | null;
  reason?: string;
}
export interface DirectSolveComparison {
  status: "not-provided" | "rejected-excluded" | "rejected-stiffness-mismatch" | "compared" | "dedicated-solve" | "incomplete";
  withinTolerance: boolean | null;
  directStiffnessRevision: string | null;
  expectedStiffnessRevision: string | null;
  reasons: string[];
  responses: ComparisonResponseRow[];
}
export interface CombinationResult {
  id: string;
  label: string | null;
  factors: Record<string, number>;
  activeCases: Array<{
    caseId: string;
    actionType: ActionType;
    label: string | null;
    factor: number;
    signRule: SignRule;
    stiffnessRevision: string;
  }>;
  status: CombinationStatus;
  excludedReasons: string[];
  requiresDedicatedSolve: boolean;
  nonlinearReasons: string[];
  compatible: boolean;
  stiffnessRevision: string | null;
  factorRules: {
    signRuleViolations: Array<{ caseId: string; factor: number; signRule: SignRule }>;
    exclusivityViolations: Array<{ group: string; activeCaseIds: string[] }>;
  };
  linearSuperposition: {
    available: boolean;
    reason?: string;
    responses: CombinationResponseResult[];
  };
  directSolve: DirectSolveComparison;
  responses: CombinationResponseResult[];
  findings: string[];
}
export interface EnvelopeExtremum {
  value: number;
  combinationId: string;
  combinationStatus: CombinationStatus;
  source: "linear-superposition" | "direct-solve";
  factors: Record<string, number>;
  factorSigns: Record<string, number>;
}
export interface ResponseEnvelope {
  responseId: string;
  unit: string | null;
  available: boolean;
  reason?: string;
  min: EnvelopeExtremum | null;
  max: EnvelopeExtremum | null;
  usableCombinations: string[];
  indeterminateCombinations: string[];
}
export interface LoadCombinationsReport {
  version: 1;
  cases: Array<{
    id: string;
    actionType: ActionType;
    label: string | null;
    signRule: SignRule;
    stiffnessRevision: string;
    requiresDedicatedSolve: boolean;
    nonlinearReasons: string[];
    responseIds: string[];
  }>;
  actionSummary: Record<ActionType, string[]>;
  settings: {
    comparisonTolerancePercent: number;
    exclusivityGroups: Record<string, string[]>;
    signRules: Record<string, SignRule>;
    responseIds: string[];
    responseUnits: Record<string, string | null>;
  };
  solveCounts: {
    combinations: number;
    excluded: number;
    linearCombinations: number;
    dedicatedSolveCombinations: number;
    dedicatedSolvesProvided: number;
    dedicatedSolvesMissing: number;
    directSolveComparisons: number;
    rejectedDirectSolveComparisons: number;
  };
  combinations: CombinationResult[];
  envelopes: ResponseEnvelope[];
  table: Array<{
    combinationId: string;
    label: string | null;
    status: CombinationStatus;
    factors: Record<string, number>;
    linearAvailable: boolean;
    requiresDedicatedSolve: boolean;
    directSolveStatus: DirectSolveComparison["status"];
    responses: Record<string, number | null>;
  }>;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonEmpty = (value: unknown, path: string, maxLength = 120): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const parseOptionalLabel = (value: unknown, path: string): string | null => {
  if (value === undefined) return null;
  return nonEmpty(value, path, 160);
};

export function evaluateLoadCombinations(options: LoadCombinationsOptions): LoadCombinationsReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Load-combination arguments must be an object.");
  const tolerance = options.comparisonTolerancePercent === undefined ? 1e-5 : options.comparisonTolerancePercent;
  if (!finite(tolerance) || tolerance < 0) throw new Error("comparisonTolerancePercent must be a non-negative finite number.");
  if (!Array.isArray(options.cases) || options.cases.length < 1) throw new Error("cases needs at least one load case.");
  if (options.cases.length > 200) throw new Error("cases is limited to 200 entries.");
  if (!Array.isArray(options.combinations) || options.combinations.length < 1) throw new Error("combinations needs at least one combination.");
  if (options.combinations.length > 500) throw new Error("combinations is limited to 500 entries.");

  const unitsRaw = options.units === undefined ? {} : options.units;
  if (!unitsRaw || typeof unitsRaw !== "object" || Array.isArray(unitsRaw)) throw new Error("units must be an object mapping response ids to unit strings when given.");
  const units: Record<string, string> = {};
  for (const [responseId, unit] of Object.entries(unitsRaw as Record<string, unknown>)) {
    if (typeof unit !== "string" || !unit.trim() || unit.length > 40) throw new Error(`units["${responseId}"] must be a non-empty string up to 40 characters.`);
    units[responseId] = unit.trim();
  }

  const signRulesRaw = options.signRules === undefined ? {} : options.signRules;
  if (!signRulesRaw || typeof signRulesRaw !== "object" || Array.isArray(signRulesRaw)) throw new Error("signRules must be an object mapping case ids to positive, negative or either when given.");
  const signRules: Record<string, SignRule> = {};
  for (const [caseId, rule] of Object.entries(signRulesRaw as Record<string, unknown>)) {
    if (rule !== "positive" && rule !== "negative" && rule !== "either") throw new Error(`signRules["${caseId}"] must be positive, negative or either.`);
    signRules[caseId] = rule;
  }

  const exclusivityGroupsRaw = options.exclusivityGroups === undefined ? {} : options.exclusivityGroups;
  if (!exclusivityGroupsRaw || typeof exclusivityGroupsRaw !== "object" || Array.isArray(exclusivityGroupsRaw)) throw new Error("exclusivityGroups must be an object mapping group names to case-id arrays when given.");
  const exclusivityGroups: Record<string, string[]> = {};
  for (const [group, list] of Object.entries(exclusivityGroupsRaw as Record<string, unknown>)) {
    if (!Array.isArray(list) || list.length < 1) throw new Error(`exclusivityGroups["${group}"] must be a non-empty array of case ids.`);
    const ids = list.map((item, index) => nonEmpty(item, `exclusivityGroups["${group}"][${index}]`, 80));
    if (new Set(ids).size !== ids.length) throw new Error(`exclusivityGroups["${group}"] repeats a case id.`);
    exclusivityGroups[group] = ids;
  }

  const seenCaseIds = new Set<string>();
  const responseIds: string[] = [];
  const responseIdSeen = new Set<string>();
  const responseUnitDeclarations = new Map<string, Set<string>>();
  const cases = options.cases.map((raw, index) => {
    const path = `cases[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = nonEmpty(record.id, `${path}.id`, 80);
    if (seenCaseIds.has(id)) throw new Error(`Duplicate case id "${id}".`);
    seenCaseIds.add(id);
    if (record.actionType !== "permanent" && record.actionType !== "variable" && record.actionType !== "accidental") throw new Error(`${path}.actionType must be permanent, variable or accidental.`);
    const label = parseOptionalLabel(record.label, `${path}.label`);
    const stiffnessRevision = nonEmpty(record.stiffnessRevision, `${path}.stiffnessRevision`, 120);
    for (const flag of ["changeContact", "plasticity", "geometricNonlinearity"] as const) {
      if (record[flag] !== undefined && typeof record[flag] !== "boolean") throw new Error(`${path}.${flag} must be a boolean when given.`);
    }
    if (!Array.isArray(record.responses) || record.responses.length < 1) throw new Error(`${path}.responses needs at least one response.`);
    if (record.responses.length > 200) throw new Error(`${path}.responses is limited to 200 entries.`);
    const seenResponseIds = new Set<string>();
    const responses: LoadResponseInput[] = record.responses.map((item, responseIndex) => {
      const responsePath = `${path}.responses[${responseIndex}]`;
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${responsePath} must be an object.`);
      const row = item as unknown as Record<string, unknown>;
      const responseId = nonEmpty(row.id, `${responsePath}.id`, 120);
      if (seenResponseIds.has(responseId)) throw new Error(`${path}.responses repeats id "${responseId}".`);
      seenResponseIds.add(responseId);
      if (responseIndex === 0) {
        // status check handled below on all responses
      }
      if (row.value !== null && !finite(row.value)) throw new Error(`${responsePath}.value must be a finite number or null.`);
      if (row.unit !== undefined && (typeof row.unit !== "string" || !row.unit.trim() || row.unit.length > 40)) throw new Error(`${responsePath}.unit must be a non-empty string up to 40 characters when given.`);
      const declaredUnit = row.unit === undefined ? units[responseId] : (row.unit as string).trim();
      if (row.unit !== undefined && units[responseId] !== undefined && units[responseId] !== (row.unit as string).trim()) {
        throw new Error(`${responsePath}.unit "${row.unit}" disagrees with units["${responseId}"] "${units[responseId]}".`);
      }
      const labelValue = parseOptionalLabel(row.label, `${responsePath}.label`);
      if (!responseIdSeen.has(responseId)) {
        responseIdSeen.add(responseId);
        responseIds.push(responseId);
      }
      if (declaredUnit !== undefined) {
        if (!responseUnitDeclarations.has(responseId)) responseUnitDeclarations.set(responseId, new Set());
        responseUnitDeclarations.get(responseId)!.add(declaredUnit);
      }
      return {
        id: responseId,
        value: row.value === null ? null : row.value as number,
        ...(declaredUnit !== undefined ? { unit: declaredUnit } : {}),
        ...(labelValue !== null ? { label: labelValue } : {}),
      };
    });
    const nonlinearReasons: string[] = [];
    if (record.changeContact === true) nonlinearReasons.push("contact state changes");
    if (record.plasticity === true) nonlinearReasons.push("plasticity/irreversible material response");
    if (record.geometricNonlinearity === true) nonlinearReasons.push("geometric nonlinearity");
    return {
      id, actionType: record.actionType as ActionType, label, stiffnessRevision,
      changeContact: record.changeContact === true, plasticity: record.plasticity === true,
      geometricNonlinearity: record.geometricNonlinearity === true,
      nonlinearReasons, responses, requiresDedicatedSolve: nonlinearReasons.length > 0,
    };
  });
  const caseById = new Map(cases.map(entry => [entry.id, entry]));
  for (const group of Object.keys(exclusivityGroups)) {
    for (const caseId of exclusivityGroups[group]) {
      if (!caseById.has(caseId)) throw new Error(`exclusivityGroups["${group}"] references unknown case "${caseId}".`);
    }
  }
  for (const caseId of Object.keys(signRules)) {
    if (!caseById.has(caseId)) throw new Error(`signRules references unknown case "${caseId}".`);
  }
  const responseUnits: Record<string, string | null> = {};
  for (const responseId of responseIds) {
    const declared = responseUnitDeclarations.get(responseId);
    if (declared && declared.size > 1) responseUnits[responseId] = null;
    else if (declared && declared.size === 1) responseUnits[responseId] = [...declared][0];
    else responseUnits[responseId] = units[responseId] ?? null;
  }

  const directSolveByCombination = new Map<string, { combinationId: string; stiffnessRevision: string; responses: Map<string, { value: number | null; unit?: string }>; order: string[] }>();
  const directSolves = options.directSolves === undefined ? [] : options.directSolves;
  if (!Array.isArray(directSolves)) throw new Error("directSolves must be an array when given.");
  if (directSolves.length > 500) throw new Error("directSolves is limited to 500 entries.");
  directSolves.forEach((raw, index) => {
    const path = `directSolves[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const combinationId = nonEmpty(record.combinationId, `${path}.combinationId`, 120);
    if (directSolveByCombination.has(combinationId)) throw new Error(`directSolves repeats combinationId "${combinationId}".`);
    const stiffnessRevision = nonEmpty(record.stiffnessRevision, `${path}.stiffnessRevision`, 120);
    if (!Array.isArray(record.responses) || record.responses.length < 1) throw new Error(`${path}.responses needs at least one response.`);
    const responseMap = new Map<string, { value: number | null; unit?: string }>();
    const order: string[] = [];
    record.responses.forEach((item, responseIndex) => {
      const responsePath = `${path}.responses[${responseIndex}]`;
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${responsePath} must be an object.`);
      const row = item as unknown as Record<string, unknown>;
      const responseId = nonEmpty(row.id, `${responsePath}.id`, 120);
      if (responseMap.has(responseId)) throw new Error(`${path}.responses repeats id "${responseId}".`);
      if (row.value !== null && !finite(row.value)) throw new Error(`${responsePath}.value must be a finite number or null.`);
      if (row.unit !== undefined && (typeof row.unit !== "string" || !row.unit.trim() || row.unit.length > 40)) throw new Error(`${responsePath}.unit must be a non-empty string up to 40 characters when given.`);
      if (row.unit !== undefined && units[responseId] !== undefined && units[responseId] !== (row.unit as string).trim()) {
        throw new Error(`${responsePath}.unit "${row.unit}" disagrees with units["${responseId}"] "${units[responseId]}".`);
      }
      const unit = row.unit === undefined ? units[responseId] : (row.unit as string).trim();
      responseMap.set(responseId, { value: row.value === null ? null : row.value as number, ...(unit !== undefined ? { unit } : {}) });
      order.push(responseId);
    });
    directSolveByCombination.set(combinationId, { combinationId, stiffnessRevision, responses: responseMap, order });
  });
  const seenCombinationIds = new Set<string>();
  const combinationSpecs = options.combinations.map((raw, index) => {
    const path = `combinations[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const rawId = record.id === undefined ? `combo-${index + 1}` : record.id;
    const id = nonEmpty(rawId, `${path}.id`, 120);
    if (seenCombinationIds.has(id)) throw new Error(`Duplicate combination id "${id}".`);
    seenCombinationIds.add(id);
    const label = parseOptionalLabel(record.label, `${path}.label`);
    if (!record.factors || typeof record.factors !== "object" || Array.isArray(record.factors)) throw new Error(`${path}.factors must be an object mapping case ids to finite factors.`);
    const factors: Record<string, number> = {};
    for (const [caseId, factor] of Object.entries(record.factors as Record<string, unknown>)) {
      if (!caseById.has(caseId)) throw new Error(`${path}.factors references unknown case "${caseId}".`);
      if (!finite(factor)) throw new Error(`${path}.factors["${caseId}"] must be a finite number.`);
      factors[caseId] = factor;
    }
    if (!Object.values(factors).some(factor => Math.abs(factor) > 0)) throw new Error(`${path}.factors needs at least one non-zero factor.`);
    return { id, label, factors };
  });
  for (const combinationId of directSolveByCombination.keys()) {
    if (!seenCombinationIds.has(combinationId)) throw new Error(`directSolves references unknown combination "${combinationId}".`);
  }

  const findings: string[] = [];
  const actionSummary: Record<ActionType, string[]> = { permanent: [], variable: [], accidental: [] };
  for (const entry of cases) actionSummary[entry.actionType].push(entry.id);
  findings.push(`Load cases: ${actionSummary.permanent.length} permanent, ${actionSummary.variable.length} variable, ${actionSummary.accidental.length} accidental.`);

  const combinations: CombinationResult[] = combinationSpecs.map(spec => {
    const factors: Record<string, number> = {};
    for (const entry of cases) {
      const value = spec.factors[entry.id] ?? 0;
      factors[entry.id] = value === 0 ? 0 : value;
    }
    const activeEntries = cases.filter(entry => factors[entry.id] !== 0).map(entry => ({
      caseId: entry.id, actionType: entry.actionType, label: entry.label,
      factor: factors[entry.id], signRule: signRules[entry.id] ?? "either" as SignRule,
      stiffnessRevision: entry.stiffnessRevision, entry,
    }));
    const signRuleViolations = activeEntries.filter(entry =>
      (entry.signRule === "positive" && entry.factor < 0) || (entry.signRule === "negative" && entry.factor > 0))
      .map(entry => ({ caseId: entry.caseId, factor: entry.factor, signRule: entry.signRule }));
    const exclusivityViolations: Array<{ group: string; activeCaseIds: string[] }> = [];
    for (const [group, members] of Object.entries(exclusivityGroups)) {
      const active = members.filter(caseId => (factors[caseId] ?? 0) !== 0);
      if (active.length > 1) exclusivityViolations.push({ group, activeCaseIds: active });
    }
    const excludedReasons: string[] = [];
    for (const violation of signRuleViolations) excludedReasons.push(`Case "${violation.caseId}" factor ${round(violation.factor)} violates its ${violation.signRule} sign rule.`);
    for (const violation of exclusivityViolations) excludedReasons.push(`Exclusivity group "${violation.group}" has multiple active cases: ${violation.activeCaseIds.join(", ")}.`);
    const excluded = excludedReasons.length > 0;
    const revisions = [...new Set(activeEntries.map(entry => entry.stiffnessRevision))];
    const compatible = revisions.length === 1;
    const stiffnessRevision = compatible ? revisions[0] : null;
    const nonlinearReasons = activeEntries.flatMap(entry =>
      entry.entry.requiresDedicatedSolve ? entry.entry.nonlinearReasons.map(reason => `case "${entry.caseId}": ${reason}`) : []);
    const requiresDedicatedSolve = nonlinearReasons.length > 0;
    const activeCases = activeEntries.map(entry => ({
      caseId: entry.caseId, actionType: entry.actionType, label: entry.label,
      factor: entry.factor, signRule: entry.signRule, stiffnessRevision: entry.stiffnessRevision,
    }));
    const comboFindings: string[] = [];
    if (excluded) comboFindings.push(`Combination ${spec.id} excluded: ${excludedReasons.join(" ")}`);
    if (!compatible) comboFindings.push(`Combination ${spec.id} mixes stiffness revisions (${revisions.join(", ")}); linear superposition is incompatible.`);
    if (requiresDedicatedSolve) comboFindings.push(`Combination ${spec.id} requires a dedicated nonlinear solve: ${nonlinearReasons.join("; ")}.`);

    const linearAvailable = !excluded && compatible && !requiresDedicatedSolve;
    let linearReason: string | undefined;
    if (excluded) linearReason = `Combination excluded: ${excludedReasons.join(" ")}`;
    else if (!compatible) linearReason = `Active cases use different stiffness revisions (${revisions.join(", ")}); linear responses cannot be superposed.`;
    else if (requiresDedicatedSolve) linearReason = `Dedicated nonlinear solve required (${nonlinearReasons.join("; ")}); linear superposition is not valid.`;
    const linearResponses: CombinationResponseResult[] = responseIds.map(responseId => {
      if (!linearAvailable) {
        return { id: responseId, value: null, unit: responseUnits[responseId] ?? null, status: "unavailable", source: null, reason: linearReason };
      }
      const participating: Array<{ caseId: string; value: number; unit: string | undefined }> = [];
      const missingReasons: string[] = [];
      for (const entry of activeEntries) {
        const response = entry.entry.responses.find(item => item.id === responseId);
        if (!response) { missingReasons.push(`case "${entry.caseId}" has no response "${responseId}"`); continue; }
        if (response.value === null) { missingReasons.push(`case "${entry.caseId}" response "${responseId}" is null/missing`); continue; }
        if (!finite(response.value)) { missingReasons.push(`case "${entry.caseId}" response "${responseId}" is non-finite`); continue; }
        participating.push({ caseId: entry.caseId, value: response.value, unit: response.unit });
      }
      if (missingReasons.length > 0) {
        return { id: responseId, value: null, unit: responseUnits[responseId] ?? null, status: "unavailable", source: null, reason: missingReasons.join("; ") };
      }
      const unitValues = participating.map(item => item.unit);
      const hasAnyUnit = unitValues.some(unit => unit !== undefined);
      let unit: string | null = null;
      if (hasAnyUnit) {
        if (unitValues.some(unitValue => unitValue === undefined)) {
          return { id: responseId, value: null, unit: null, status: "unavailable", source: null, reason: `Unit is not declared on every active case response "${responseId}".` };
        }
        const distinct = [...new Set(unitValues as string[])];
        if (distinct.length > 1) {
          return { id: responseId, value: null, unit: null, status: "unavailable", source: null, reason: `Unit mismatch for response "${responseId}" among active cases: ${distinct.join(" vs ")}.` };
        }
        unit = distinct[0];
      }
      let superposed = 0;
      for (const entry of activeEntries) {
        const response = entry.entry.responses.find(item => item.id === responseId)!;
        superposed += entry.factor * (response.value as number);
      }
      return { id: responseId, value: round(superposed), unit, status: "available", source: "linear-superposition" };
    });

    const direct = directSolveByCombination.get(spec.id);
    let directComparison: DirectSolveComparison;
    let finalResponses: CombinationResponseResult[];
    let resultStatus: CombinationStatus;

    const buildDirectResponses = (): CombinationResponseResult[] => responseIds.map(responseId => {
      const item = direct!.responses.get(responseId);
      if (!item) return { id: responseId, value: null, unit: responseUnits[responseId] ?? null, status: "unavailable", source: null, reason: `Direct solve has no response "${responseId}".` };
      if (item.value === null) return { id: responseId, value: null, unit: item.unit ?? responseUnits[responseId] ?? null, status: "unavailable", source: null, reason: `Direct solve response "${responseId}" is null/missing.` };
      return { id: responseId, value: round(item.value), unit: item.unit ?? responseUnits[responseId] ?? null, status: "available", source: "direct-solve" };
    });

    if (!direct) {
      directComparison = {
        status: "not-provided", withinTolerance: null, directStiffnessRevision: null,
        expectedStiffnessRevision: stiffnessRevision, reasons: [], responses: [],
      };
      finalResponses = linearResponses;
      resultStatus = excluded ? "excluded" : !compatible ? "incompatible-stiffness" : requiresDedicatedSolve ? "requires-dedicated-solve" : "available";
    } else if (excluded) {
      directComparison = {
        status: "rejected-excluded", withinTolerance: null, directStiffnessRevision: direct.stiffnessRevision,
        expectedStiffnessRevision: stiffnessRevision,
        reasons: [`Direct solve rejected: combination ${spec.id} is excluded (${excludedReasons.join(" ")}).`], responses: [],
      };
      comboFindings.push(directComparison.reasons[0]);
      finalResponses = linearResponses;
      resultStatus = "excluded";
    } else if (!compatible) {
      directComparison = {
        status: "rejected-stiffness-mismatch", withinTolerance: null, directStiffnessRevision: direct.stiffnessRevision,
        expectedStiffnessRevision: null,
        reasons: [`Direct solve rejected: active cases use conflicting stiffness revisions (${revisions.join(", ")}).`], responses: [],
      };
      comboFindings.push(directComparison.reasons[0]);
      finalResponses = linearResponses;
      resultStatus = "incompatible-stiffness";
    } else if (direct.stiffnessRevision !== stiffnessRevision) {
      directComparison = {
        status: "rejected-stiffness-mismatch", withinTolerance: null, directStiffnessRevision: direct.stiffnessRevision,
        expectedStiffnessRevision: stiffnessRevision,
        reasons: [`Direct solve rejected: stiffness revision "${direct.stiffnessRevision}" does not match combination stiffness revision "${stiffnessRevision}".`],
        responses: [],
      };
      comboFindings.push(directComparison.reasons[0]);
      finalResponses = linearResponses;
      resultStatus = requiresDedicatedSolve ? "requires-dedicated-solve" : "available";
    } else if (requiresDedicatedSolve) {
      const directResponses = buildDirectResponses();
      const missing = directResponses.filter(item => item.status !== "available").map(item => item.id);
      directComparison = {
        status: missing.length > 0 ? "incomplete" : "dedicated-solve",
        withinTolerance: null, directStiffnessRevision: direct.stiffnessRevision, expectedStiffnessRevision: stiffnessRevision,
        reasons: missing.length > 0
          ? [`Dedicated direct solve is missing response value(s): ${missing.join(", ")}.`]
          : ["Combination requires a dedicated solve; the matching-revision direct solve is accepted without linear-superposition comparison."],
        responses: [],
      };
      comboFindings.push(...directComparison.reasons);
      finalResponses = directResponses;
      resultStatus = missing.length > 0 ? "requires-dedicated-solve" : "available";
    } else if (linearAvailable) {
      const rows: ComparisonResponseRow[] = responseIds.map(responseId => {
        const linear = linearResponses.find(item => item.id === responseId)!;
        const directItem = direct.responses.get(responseId);
        if (linear.status !== "available" || linear.value === null) {
          return {
            id: responseId, linearValue: null, directValue: directItem?.value ?? null, unit: linear.unit,
            absoluteDifference: null, relativeDifferencePercent: null, withinTolerance: null,
            reason: linear.reason ?? `Linear response "${responseId}" is unavailable.`,
          };
        }
        if (!directItem || directItem.value === null) {
          return {
            id: responseId, linearValue: linear.value, directValue: directItem?.value ?? null, unit: linear.unit,
            absoluteDifference: null, relativeDifferencePercent: null, withinTolerance: null,
            reason: directItem ? `Direct solve response "${responseId}" is null/missing.` : `Direct solve has no response "${responseId}".`,
          };
        }
        if (linear.unit !== null && directItem.unit !== undefined && directItem.unit !== linear.unit) {
          return {
            id: responseId, linearValue: linear.value, directValue: directItem.value, unit: linear.unit,
            absoluteDifference: null, relativeDifferencePercent: null, withinTolerance: null,
            reason: `Unit mismatch: linear "${linear.unit}" vs direct "${directItem.unit}".`,
          };
        }
        const difference = directItem.value - linear.value;
        const scale = Math.max(Math.abs(linear.value), Math.abs(directItem.value));
        if (scale <= 1e-12) {
          const within = Math.abs(difference) <= 1e-9;
          return {
            id: responseId, linearValue: linear.value, directValue: directItem.value, unit: linear.unit,
            absoluteDifference: round(difference), relativeDifferencePercent: null, withinTolerance: within,
            ...(within ? {} : { reason: `Both values are near zero; absolute difference ${round(difference)} exceeds 1e-9.` }),
          };
        }
        const relative = (difference / scale) * 100;
        return {
          id: responseId, linearValue: linear.value, directValue: directItem.value, unit: linear.unit,
          absoluteDifference: round(difference), relativeDifferencePercent: round(relative),
          withinTolerance: Math.abs(relative) <= tolerance,
        };
      });
      const incomplete = rows.filter(row => row.withinTolerance === null);
      const mismatch = rows.filter(row => row.withinTolerance === false);
      const compared = rows.length > 0 && incomplete.length === 0;
      directComparison = {
        status: incomplete.length > 0 ? "incomplete" : "compared",
        withinTolerance: incomplete.length > 0 ? null : mismatch.length === 0,
        directStiffnessRevision: direct.stiffnessRevision, expectedStiffnessRevision: stiffnessRevision,
        reasons: incomplete.length > 0
          ? [`Direct solve comparison is incomplete: ${incomplete.map(row => `${row.id} (${row.reason ?? "unavailable"})`).join("; ")}.`]
          : mismatch.length > 0
            ? [`Direct solve differs from linear superposition beyond ${tolerance}% for ${mismatch.map(row => `${row.id} (${row.relativeDifferencePercent ?? "zero-scale"}%)`).join(", ")}.`]
            : [compared ? "Direct solve agrees with the linear superposition within the declared tolerance." : "No comparable response values."],
        responses: rows,
      };
      if (directComparison.status === "incomplete" || directComparison.withinTolerance === false) comboFindings.push(directComparison.reasons[0]);
      finalResponses = linearResponses;
      resultStatus = "available";
    } else {
      directComparison = {
        status: "incomplete", withinTolerance: null, directStiffnessRevision: direct.stiffnessRevision,
        expectedStiffnessRevision: stiffnessRevision,
        reasons: ["Linear superposition is unavailable and no dedicated-solve handling applied to this combination."], responses: [],
      };
      comboFindings.push(directComparison.reasons[0]);
      finalResponses = linearResponses;
      resultStatus = "incompatible-stiffness";
    }

    return {
      id: spec.id, label: spec.label, factors, activeCases,
      status: resultStatus,
      excludedReasons, requiresDedicatedSolve, nonlinearReasons, compatible, stiffnessRevision,
      factorRules: { signRuleViolations, exclusivityViolations },
      linearSuperposition: { available: linearAvailable, ...(linearReason ? { reason: linearReason } : {}), responses: linearResponses },
      directSolve: directComparison, responses: finalResponses,
      findings: [...new Set(comboFindings)],
    };
  });

  const envelopes: ResponseEnvelope[] = responseIds.map(responseId => {
    const usable: Array<{ combination: CombinationResult; response: CombinationResponseResult }> = [];
    const indeterminate: string[] = [];
    for (const combination of combinations) {
      const response = combination.responses.find(item => item.id === responseId);
      if (response && response.status === "available" && response.value !== null && finite(response.value)) {
        usable.push({ combination, response });
      } else if (combination.status !== "excluded" && combination.status !== "incompatible-stiffness") {
        indeterminate.push(combination.id);
      }
    }
    if (usable.length === 0) {
      return {
        responseId, unit: responseUnits[responseId] ?? null, available: false,
        reason: "No combination produced a finite available value for this response.",
        min: null, max: null, usableCombinations: [], indeterminateCombinations: indeterminate,
      };
    }
    const units = new Set(usable.map(item => item.response.unit));
    if (units.size > 1) {
      return {
        responseId, unit: null, available: false,
        reason: `Response "${responseId}" has incompatible units across combinations: ${[...units].map(unit => unit ?? "undeclared").join(", ")}.`,
        min: null, max: null, usableCombinations: usable.map(item => item.combination.id),
        indeterminateCombinations: indeterminate,
      };
    }
    let minEntry = usable[0], maxEntry = usable[0];
    for (const entry of usable.slice(1)) {
      if (entry.response.value! < minEntry.response.value!) minEntry = entry;
      if (entry.response.value! > maxEntry.response.value!) maxEntry = entry;
    }
    const extremum = (entry: typeof usable[number]): EnvelopeExtremum => ({
      value: entry.response.value!, combinationId: entry.combination.id, combinationStatus: entry.combination.status,
      source: entry.response.source!, factors: entry.combination.factors,
      factorSigns: Object.fromEntries(entry.combination.activeCases.map(active => [active.caseId, Math.sign(active.factor)])),
    });
    return {
      responseId, unit: usable[0].response.unit, available: true, min: extremum(minEntry), max: extremum(maxEntry),
      usableCombinations: usable.map(item => item.combination.id),
      indeterminateCombinations: indeterminate,
    };
  });

  const solveCounts = {
    combinations: combinations.length,
    excluded: combinations.filter(entry => entry.status === "excluded").length,
    linearCombinations: combinations.filter(entry => entry.linearSuperposition.available).length,
    dedicatedSolveCombinations: combinations.filter(entry => entry.requiresDedicatedSolve).length,
    dedicatedSolvesProvided: combinations.filter(entry => entry.requiresDedicatedSolve && entry.directSolve.status === "dedicated-solve").length,
    dedicatedSolvesMissing: combinations.filter(entry => entry.requiresDedicatedSolve && entry.directSolve.status !== "dedicated-solve").length,
    directSolveComparisons: combinations.filter(entry => entry.directSolve.status === "compared").length,
    rejectedDirectSolveComparisons: combinations.filter(entry => entry.directSolve.status === "rejected-stiffness-mismatch" || entry.directSolve.status === "rejected-excluded").length,
  };
  findings.push(`Combination preview: ${solveCounts.combinations} combinations, ${solveCounts.excluded} excluded, ${solveCounts.linearCombinations} linear, ${solveCounts.dedicatedSolveCombinations} requiring dedicated solves (${solveCounts.dedicatedSolvesProvided} provided, ${solveCounts.dedicatedSolvesMissing} missing), ${solveCounts.directSolveComparisons} direct-solve comparisons, ${solveCounts.rejectedDirectSolveComparisons} rejected.`);
  for (const combination of combinations) {
    for (const reason of combination.excludedReasons) findings.push(`Combination ${combination.id} excluded: ${reason}`);
    if (!combination.compatible) findings.push(`Combination ${combination.id} has incompatible stiffness revisions; linear superposition withheld with reasons.`);
    if (combination.requiresDedicatedSolve) findings.push(`Combination ${combination.id} requires a dedicated solve: ${combination.nonlinearReasons.join("; ")}.`);
    if (combination.directSolve.reasons.length > 0) {
      const prefix = combination.directSolve.status === "compared" ? "Direct solve comparison" : `Direct solve (${combination.directSolve.status})`;
      findings.push(`Combination ${combination.id}: ${prefix}: ${combination.directSolve.reasons.join(" ")}`);
    }
    for (const response of combination.responses) {
      if (response.status === "unavailable" && response.reason && !combination.excludedReasons.some(reason => response.reason!.includes(reason))) {
        findings.push(`Combination ${combination.id}, response ${response.id} unavailable: ${response.reason}`);
      }
    }
  }
  for (const envelope of envelopes) {
    if (!envelope.available) findings.push(`Envelope ${envelope.responseId} unavailable: ${envelope.reason}`);
    else findings.push(`Envelope ${envelope.responseId}: min ${envelope.min!.value} (${envelope.min!.combinationId}), max ${envelope.max!.value} (${envelope.max!.combinationId}).`);
  }

  const table = combinations.map(entry => ({
    combinationId: entry.id, label: entry.label, status: entry.status, factors: entry.factors,
    linearAvailable: entry.linearSuperposition.available, requiresDedicatedSolve: entry.requiresDedicatedSolve,
    directSolveStatus: entry.directSolve.status,
    responses: Object.fromEntries(entry.responses.map(response => [response.id, response.value])),
  }));

  return {
    version: 1,
    cases: cases.map(entry => ({
      id: entry.id, actionType: entry.actionType, label: entry.label,
      signRule: signRules[entry.id] ?? "either", stiffnessRevision: entry.stiffnessRevision,
      requiresDedicatedSolve: entry.requiresDedicatedSolve, nonlinearReasons: entry.nonlinearReasons,
      responseIds: entry.responses.map(response => response.id),
    })),
    actionSummary,
    settings: {
      comparisonTolerancePercent: tolerance, exclusivityGroups, signRules, responseIds, responseUnits,
    },
    solveCounts,
    combinations,
    envelopes,
    table,
    findings: [...new Set(findings)],
    formula: "Each combination factor f_c multiplies case c's response R_c for compatible linear responses: R_comb = Σ_c f_c R_c. A factor of zero omits the case; non-zero factors are active, must satisfy the case's sign rule (positive: f >= 0, negative: f <= 0, either: any), and at most one case per exclusivity group may be active in a combination. Active cases must share one stiffnessRevision; otherwise linear superposition is withheld. A case flagged changeContact, plasticity or geometricNonlinearity requires a dedicated solve: linear superposition is not valid, and the combination's responses come from a matching-revision direct solve when provided. A direct solve with a different stiffnessRevision is rejected. For a linear combination with a matching-revision direct solve, per-response difference = direct − linear and relative difference percent = 100 × difference / max(|linear|, |direct|), accepted within comparisonTolerancePercent. The envelope per response retains the minimum and maximum finite available values and their governing combination ids/factors.",
    assumptions: [
      "Responses are scalar values per response id; linear superposition applies only to combinations of cases with compatible linear behavior and the same stiffness revision. Factors are signed multipliers: a negative factor reverses that case's contribution, and sign rules constrain active factor signs (positive allows factor >= 0, negative allows factor <= 0, zero is inactive).",
      "Permanent, variable and accidental actions are declared actionType labels used for grouping/preview; the tool evaluates the user's explicit combination rows and factors and does not invent code-specific factors, companion-action rules or partial factors.",
      "Exclusivity groups list cases of which at most one may be active (non-zero factor) in one combination; a combination with two or more active members is excluded and not used in the envelope. Factors omitted from a combination row are treated as zero in the table, never as missing loads.",
      "Response values must be finite or null; a null/absent active-case response makes that combination's response unavailable (null with reason), never zero. If any active case declares a response unit, every active case must declare the same unit; unit conflicts or partial declarations make the response unavailable; with no declared units values are treated in a consistent caller unit.",
      "A case with changeContact, plasticity or geometricNonlinearity requires a dedicated nonlinear solve for any combination that activates it; linear superposition is refused with the triggering reasons. A combination of active cases with differing stiffness revisions is incompatible and yields no superposed responses (the direct comparison, if any, is rejected).",
      "A direct solve is matched to a combination id; its stiffnessRevision must equal the combination's shared revision. A mismatched revision rejects the direct solve comparison and the direct result, even when the values look close; for a dedicated-solve combination only a matching-revision direct solve supplies envelope responses.",
      "Direct-solve comparisons use difference = direct − linear and relativeDifferencePercent = 100 × difference / max(|linear|, |direct|); when both values are near zero (scale <= 1e-12) relative difference is null and absolute difference <= 1e-9 is checked instead. A comparison with missing responses or units is incomplete with withinTolerance null; available linear responses still form the envelope unless they are null/unavailable.",
    ],
    exclusions: [
      "No structural solver, linear combination of fields, meshes or internal forces is run; responses are scalar values per load case and combination, typed or read from a beam run at a node or a place on an element, not field interpolation or stress reconstruction.",
      "Generated code combinations (for example automatic leading/trailing variable-action selection or factor tables from a standard) are not constructed: users enter combination rows, factors, exclusivity groups and sign rules explicitly, and the tool previews their consequences.",
      "Changing contact, plasticity and geometric nonlinearity are only boolean case flags here; the tool requires dedicated solves and cannot verify that a provided direct solve actually activated the intended nonlinear model beyond checking the declared stiffness revision.",
      "Compatibility checks cover active stiffness revisions and response units only; mesh revisions, material revisions, solver settings, load directions, time-step histories and multi-field sign semantics are not validated and must be supplied consistently.",
      "A direct-solve comparison evaluates supplied response IDs and tolerance; missing response IDs are reported as incomplete rather than imputed, and matching values do not certify either solve's physical validity.",
    ],
  };
}

const RUN_SCHEMA = {
  type: "object", additionalProperties: false, required: ["path"],
  description: "A solved beam run (beam-results.jsonl) to read the responses from, instead of typed values",
  properties: {
    path: { type: "string", minLength: 1 },
    frame: { anyOf: [{ type: "integer", minimum: 1 }, { type: "string", enum: ["last"] }] },
  },
};

export function loadCombinationsTool(): AppTool {
  return {
    name: "app__run_load_combinations",
    description:
      "Read-only load cases, combinations and envelopes over scalar case responses, typed or read from solved beam runs. For runs, give each case run {path to beam-results.jsonl, frame?} and list what to read once in the top-level responses: {id, node, displacement: x|y|z} or {id, element, force: N|Vy|Vz|T|My|Mz, at?: 0..1}; the stiffness revision then comes from the model in the run, so runs of different models are not combined. Declares permanent/variable/accidental cases with stiffnessRevision, optional changeContact/plasticity/geometricNonlinearity flags, responses [{id, value, unit?}], combination factors per case id, optional exclusivityGroups and signRules (positive/negative/either), optional directSolves [{combinationId, stiffnessRevision, responses}] and units. Evaluates active factors, sign/exclusivity exclusions, compatible linear superposition Σ f_c R_c with missing/unit conflicts left null with reasons, refuses linear superposition when a case changes contact/plasticity/geometric nonlinearity or stiffness revisions differ, requires dedicated solves for those combinations, rejects mismatched direct-solve stiffness revisions, compares matching direct solves against linear responses with per-response differences/tolerance, returns governing combination per response envelope (min/max), a factor/status table, solve counts, findings, formula, assumptions and exclusions. Never solves or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["cases", "combinations"],
      properties: {
        comparisonTolerancePercent: { type: "number", minimum: 0 },
        responses: {
          type: "array", minItems: 1, maxItems: 200,
          description: "What to read from every run: a displacement of a node in m, or a section force of an element in N or N·m",
          items: {
            type: "object", additionalProperties: false, required: ["id"],
            properties: {
              id: { type: "string", minLength: 1 }, label: { type: "string", minLength: 1 },
              node: { type: "integer", minimum: 1 }, displacement: { type: "string", enum: ["x", "y", "z"] },
              element: { type: "integer", minimum: 1 }, force: { type: "string", enum: ["N", "Vy", "Vz", "T", "My", "Mz"] },
              at: { type: "number", minimum: 0, maximum: 1, description: "Place along the element from its first node (default 0.5)" },
            },
          },
        },
        units: { type: "object", additionalProperties: { type: "string", minLength: 1 } },
        signRules: { type: "object", additionalProperties: { type: "string", enum: ["positive", "negative", "either"] } },
        exclusivityGroups: {
          type: "object", additionalProperties: { type: "array", minItems: 1, items: { type: "string", minLength: 1 } },
        },
        cases: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "actionType"],
            properties: {
              run: RUN_SCHEMA,
              id: { type: "string", minLength: 1 },
              actionType: { type: "string", enum: ["permanent", "variable", "accidental"] },
              label: { type: "string", minLength: 1 },
              stiffnessRevision: { type: "string", minLength: 1 },
              changeContact: { type: "boolean" },
              plasticity: { type: "boolean" },
              geometricNonlinearity: { type: "boolean" },
              responses: {
                type: "array", minItems: 1, maxItems: 200,
                items: {
                  type: "object", additionalProperties: false, required: ["id", "value"],
                  properties: {
                    id: { type: "string", minLength: 1 },
                    value: { anyOf: [{ type: "number" }, { type: "null" }] },
                    unit: { type: "string", minLength: 1 },
                    label: { type: "string", minLength: 1 },
                  },
                },
              },
            },
          },
        },
        combinations: {
          type: "array", minItems: 1, maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["factors"],
            properties: {
              id: { type: "string", minLength: 1 },
              label: { type: "string", minLength: 1 },
              factors: { type: "object", additionalProperties: { type: "number" } },
            },
          },
        },
        directSolves: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["combinationId"],
            properties: {
              run: RUN_SCHEMA,
              combinationId: { type: "string", minLength: 1 },
              stiffnessRevision: { type: "string", minLength: 1 },
              responses: {
                type: "array", minItems: 1,
                items: {
                  type: "object", additionalProperties: false, required: ["id", "value"],
                  properties: {
                    id: { type: "string", minLength: 1 },
                    value: { anyOf: [{ type: "number" }, { type: "null" }] },
                    unit: { type: "string", minLength: 1 },
                  },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateLoadCombinations(await resolveBeamRuns(args as unknown as RunCombinationsOptions)),
  };
}
