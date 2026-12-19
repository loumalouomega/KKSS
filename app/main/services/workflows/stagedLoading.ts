/**
 * Staged loading, prestress and state-transfer verification (pure,
 * Electron-free).
 *
 * Evaluates an explicit ordered stage chain (gravity, preload, unloading,
 * service): restraint/load activation and expiry ranges per stage, deformation/
 * stress/history-variable state snapshots with continue/restart transitions
 * (checkpoint presence, mesh and solver revision compatibility, carried and
 * lost variables), a split elastic incremental path compared against a
 * continuous solve, and a plastic coupon's irreversible plastic strain
 * survival through unloading. Unsupported state transfers and restart gaps
 * are listed with reasons instead of silently dropped. Nothing is solved or
 * written.
 */
import type { AppTool } from "../chat/appTools";

export type StageKind = "gravity" | "preload" | "unloading" | "service";
export type StateSource = "initial" | "continue" | "restart";
export interface StageInput {
  id: string;
  kind: StageKind;
  label?: string;
}
export interface ActivationInput {
  id: string;
  label?: string;
  startStage: string;
  endStage?: string;
}
export interface StageStateInput {
  stageId: string;
  meshRevision: string;
  solverRevision: string;
  stateSource: StateSource;
  checkpoint?: string;
  transferredVariables?: string[];
  deformation?: Record<string, number>;
  stress?: Record<string, number>;
  historyVariables?: Record<string, number>;
}
export interface ElasticResponseInput {
  id: string;
  value: number;
  unit?: string;
}
export interface ElasticSplitInput {
  continuous: ElasticResponseInput[];
  splitStages: Array<{ stageId: string; increments: ElasticResponseInput[] }>;
  tolerancePercent?: number;
}
export interface PlasticCouponRecordInput {
  stageId: string;
  strain: number;
  stress: number;
  plasticStrain: number;
}
export interface PlasticCouponInput {
  records: PlasticCouponRecordInput[];
  tolerance?: number;
}
export interface StagedLoadingOptions {
  stages: StageInput[];
  restraints?: ActivationInput[];
  loads?: ActivationInput[];
  states: StageStateInput[];
  elasticPath?: ElasticSplitInput;
  plasticCoupon?: PlasticCouponInput;
}
export interface StageTimelineEntry {
  stageId: string;
  kind: StageKind;
  label: string | null;
  activeRestraints: string[];
  activeLoads: string[];
  activatedRestraints: string[];
  expiredRestraints: string[];
  activatedLoads: string[];
  expiredLoads: string[];
}
export interface StateTransitionResult {
  fromStageId: string;
  toStageId: string;
  stateSource: StateSource;
  checkpoint: string | null;
  checkpointPresent: boolean;
  meshRevisionBefore: string;
  meshRevisionAfter: string;
  solverRevisionBefore: string;
  solverRevisionAfter: string;
  revisionsMatch: boolean;
  previousHistoryKeys: string[];
  currentHistoryKeys: string[];
  declaredTransferredVariables: string[];
  missingTransferredVariables: string[];
  missingHistoryVariables: string[];
  missingDeformationFields: string[];
  missingStressFields: string[];
  carriedVariables: string[];
  supported: boolean;
  reasons: string[];
}
export interface ElasticResponseComparison {
  id: string;
  unit: string | null;
  continuous: number;
  splitSum: number;
  difference: number;
  relativeDifferencePercent: number | null;
  withinTolerance: boolean;
  reason?: string;
}
export interface ElasticPathResult {
  available: boolean;
  reason?: string;
  tolerancePercent: number;
  cumulativeByStage: Array<{ stageId: string; responses: Record<string, number> }>;
  responses: ElasticResponseComparison[];
  passed: boolean;
}
export interface PlasticCouponResult {
  available: boolean;
  reason?: string;
  tolerance: number;
  peakStageId: string | null;
  peakPlasticStrain: number | null;
  peakStress: number | null;
  unloadStageId: string | null;
  unloadPlasticStrain: number | null;
  unloadStress: number | null;
  plasticStrainDifference: number | null;
  plasticStrainRetained: boolean | null;
  stressReduced: boolean | null;
  passed: boolean | null;
  findings: string[];
}
export interface StagedLoadingReport {
  version: 1;
  stages: Array<{
    id: string;
    kind: StageKind;
    label: string | null;
    meshRevision: string;
    solverRevision: string;
    stateSource: StateSource;
    checkpoint: string | null;
    transferredVariables: string[];
    deformationFields: string[];
    stressFields: string[];
    historyVariables: Record<string, number>;
  }>;
  stageTimeline: StageTimelineEntry[];
  activationEvents: Array<{
    stageId: string;
    activatedRestraints: string[];
    expiredRestraints: string[];
    activatedLoads: string[];
    expiredLoads: string[];
  }>;
  transitions: StateTransitionResult[];
  allTransfersSupported: boolean;
  unsupportedTransfers: Array<{ fromStageId: string; toStageId: string; reasons: string[] }>;
  elasticPath: ElasticPathResult;
  plasticCoupon: PlasticCouponResult;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const positive = (value: unknown): value is number => finite(value) && value > 0;
const STAGE_KINDS: StageKind[] = ["gravity", "preload", "unloading", "service"];
const STATE_SOURCES: StateSource[] = ["initial", "continue", "restart"];

function parseString(value: unknown, path: string, maxLength = 120): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 160): string | null {
  if (value === undefined) return null;
  return parseString(value, path, maxLength);
}
function parseNumberMap(raw: unknown, path: string): Record<string, number> {
  if (raw === undefined) return {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object of finite numbers when given.`);
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key.trim() || key.length > 120) throw new Error(`${path} has an invalid key "${key}".`);
    if (!finite(value)) throw new Error(`${path}["${key}"] must be a finite number.`);
    out[key.trim()] = value;
  }
  return out;
}
function parseStringList(raw: unknown, path: string, maxItems = 500): string[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > maxItems) throw new Error(`${path} must be an array of up to ${maxItems} strings when given.`);
  const list = raw.map((item, index) => parseString(item, `${path}[${index}]`, 120));
  if (new Set(list).size !== list.length) throw new Error(`${path} repeats a value.`);
  return list;
}

export function evaluateStagedLoading(options: StagedLoadingOptions): StagedLoadingReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Staged-loading arguments must be an object.");
  if (!Array.isArray(options.stages) || options.stages.length < 1) throw new Error("stages needs at least one stage.");
  if (options.stages.length > 200) throw new Error("stages is limited to 200 entries.");
  const stageIds = new Set<string>();
  const stages = options.stages.map((raw, index) => {
    const path = `stages[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 80);
    if (stageIds.has(id)) throw new Error(`Duplicate stage id "${id}".`);
    stageIds.add(id);
    if (!STAGE_KINDS.includes(record.kind as StageKind)) throw new Error(`${path}.kind must be gravity, preload, unloading or service.`);
    const label = parseOptionalString(record.label, `${path}.label`, 160);
    return { id, kind: record.kind as StageKind, label };
  });
  const stageIndex = new Map(stages.map((stage, index) => [stage.id, index]));

  const parseActivation = (rawList: unknown, name: "restraints" | "loads"): Array<{ id: string; label: string | null; startStage: string; endStage: string | null; startIndex: number; endIndex: number | null }> => {
    if (rawList === undefined) return [];
    if (!Array.isArray(rawList) || rawList.length > 500) throw new Error(`${name} must be an array of up to 500 entries when given.`);
    const seen = new Set<string>();
    return rawList.map((item, index) => {
      const path = `${name}[${index}]`;
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${path} must be an object.`);
      const record = item as unknown as Record<string, unknown>;
      const id = parseString(record.id, `${path}.id`, 80);
      if (seen.has(id)) throw new Error(`${name} repeats id "${id}".`);
      seen.add(id);
      const label = parseOptionalString(record.label, `${path}.label`, 160);
      const startStage = parseString(record.startStage, `${path}.startStage`, 80);
      if (!stageIndex.has(startStage)) throw new Error(`${path}.startStage references unknown stage "${startStage}".`);
      const endStage = record.endStage === undefined ? null : parseString(record.endStage, `${path}.endStage`, 80);
      if (endStage !== null && !stageIndex.has(endStage)) throw new Error(`${path}.endStage references unknown stage "${endStage}".`);
      if (endStage === startStage) throw new Error(`${path}: endStage must differ from startStage (exclusive end).`);
      const startIndex = stageIndex.get(startStage)!;
      const endIndex = endStage === null ? null : stageIndex.get(endStage)!;
      if (endIndex !== null && endIndex < startIndex) throw new Error(`${path}: endStage must come after startStage in the chain.`);
      return { id, label, startStage, endStage, startIndex, endIndex };
    });
  };
  const restraints = parseActivation(options.restraints, "restraints");
  const loads = parseActivation(options.loads, "loads");

  if (!Array.isArray(options.states) || options.states.length !== stages.length) throw new Error(`states must contain exactly ${stages.length} entries, one per stage.`);
  const states = options.states.map((raw, index) => {
    const path = `states[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const stageId = parseString(record.stageId, `${path}.stageId`, 80);
    if (stageId !== stages[index].id) throw new Error(`${path}.stageId must match stages[${index}].id ("${stages[index].id}").`);
    const meshRevision = parseString(record.meshRevision, `${path}.meshRevision`, 120);
    const solverRevision = parseString(record.solverRevision, `${path}.solverRevision`, 120);
    if (!STATE_SOURCES.includes(record.stateSource as StateSource)) throw new Error(`${path}.stateSource must be initial, continue or restart.`);
    const stateSource = record.stateSource as StateSource;
    if (index === 0 && stateSource !== "initial") throw new Error(`${path}: the first stage stateSource must be initial.`);
    if (index > 0 && stateSource === "initial") throw new Error(`${path}: only the first stage may use stateSource initial.`);
    let checkpoint: string | null = null;
    if (record.checkpoint !== undefined) checkpoint = parseString(record.checkpoint, `${path}.checkpoint`, 200);
    const transferredVariables = parseStringList(record.transferredVariables, `${path}.transferredVariables`);
    const deformation = parseNumberMap(record.deformation, `${path}.deformation`);
    const stress = parseNumberMap(record.stress, `${path}.stress`);
    const historyVariables = parseNumberMap(record.historyVariables, `${path}.historyVariables`);
    return { stageId, meshRevision, solverRevision, stateSource, checkpoint, transferredVariables, deformation, stress, historyVariables };
  });

  const activeAt = (items: ReturnType<typeof parseActivation>, stageIdx: number): string[] =>
    items.filter(item => stageIdx >= item.startIndex && (item.endIndex === null || stageIdx < item.endIndex)).map(item => item.id);
  const stageTimeline: StageTimelineEntry[] = stages.map((stage, index) => {
    const activeRestraints = activeAt(restraints, index);
    const activeLoads = activeAt(loads, index);
    const previousRestraints = index === 0 ? [] : activeAt(restraints, index - 1);
    const previousLoads = index === 0 ? [] : activeAt(loads, index - 1);
    return {
      stageId: stage.id, kind: stage.kind, label: stage.label,
      activeRestraints, activeLoads,
      activatedRestraints: activeRestraints.filter(id => !previousRestraints.includes(id)),
      expiredRestraints: previousRestraints.filter(id => !activeRestraints.includes(id)),
      activatedLoads: activeLoads.filter(id => !previousLoads.includes(id)),
      expiredLoads: previousLoads.filter(id => !activeLoads.includes(id)),
    };
  });
  const activationEvents = stageTimeline.map(entry => ({
    stageId: entry.stageId, activatedRestraints: entry.activatedRestraints, expiredRestraints: entry.expiredRestraints,
    activatedLoads: entry.activatedLoads, expiredLoads: entry.expiredLoads,
  }));

  const findings: string[] = [];
  findings.push(`Stage chain: ${stages.map(stage => `${stage.id}(${stage.kind})`).join(" → ")}.`);
  for (const entry of stageTimeline) {
    if (entry.activatedRestraints.length || entry.expiredRestraints.length || entry.activatedLoads.length || entry.expiredLoads.length) {
      const pieces: string[] = [];
      if (entry.activatedRestraints.length) pieces.push(`activated restraints ${entry.activatedRestraints.join(", ")}`);
      if (entry.expiredRestraints.length) pieces.push(`expired restraints ${entry.expiredRestraints.join(", ")}`);
      if (entry.activatedLoads.length) pieces.push(`activated loads ${entry.activatedLoads.join(", ")}`);
      if (entry.expiredLoads.length) pieces.push(`expired loads ${entry.expiredLoads.join(", ")}`);
      findings.push(`Stage ${entry.stageId}: ${pieces.join("; ")}.`);
    }
  }
  for (const stage of stages) {
    const activeR = activeAt(restraints, stageIndex.get(stage.id)!);
    if (activeR.length === 0 && stage.kind === "preload") findings.push(`Stage ${stage.id} (preload) has no active restraint; rigid-body motion is possible unless restrained elsewhere.`);
  }

  const transitions: StateTransitionResult[] = [];
  for (let index = 1; index < states.length; index++) {
    const previous = states[index - 1], current = states[index];
    const previousHistoryKeys = Object.keys(previous.historyVariables).filter(key => previous.historyVariables[key] !== 0);
    const currentHistoryKeys = Object.keys(current.historyVariables);
    const declaredTransferred = current.transferredVariables;
    const carriedVariables = current.stateSource === "continue"
      ? previousHistoryKeys.filter(key => currentHistoryKeys.includes(key))
      : declaredTransferred.filter(key => previousHistoryKeys.includes(key));
    const missingTransferredVariables = current.stateSource === "restart"
      ? previousHistoryKeys.filter(key => !declaredTransferred.includes(key))
      : [];
    const missingHistoryVariables = previousHistoryKeys.filter(key => !currentHistoryKeys.includes(key));
    const missingDeformationFields = Object.keys(previous.deformation).filter(key => !(key in current.deformation));
    const missingStressFields = Object.keys(previous.stress).filter(key => !(key in current.stress));
    const checkpointPresent = current.stateSource === "restart" ? (current.checkpoint !== null && current.checkpoint.trim().length > 0) : true;
    const revisionsMatch = previous.meshRevision === current.meshRevision && previous.solverRevision === current.solverRevision;
    const reasons: string[] = [];
    if (!checkpointPresent) reasons.push(`Restart from ${previous.stageId} to ${current.stageId} has no checkpoint reference.`);
    if (!revisionsMatch) {
      if (previous.meshRevision !== current.meshRevision) reasons.push(`Mesh revision changed between ${previous.stageId} (${previous.meshRevision}) and ${current.stageId} (${current.meshRevision}); history transfer is unsupported.`);
      if (previous.solverRevision !== current.solverRevision) reasons.push(`Solver revision changed between ${previous.stageId} (${previous.solverRevision}) and ${current.stageId} (${current.solverRevision}); restart state transfer is unsupported.`);
    }
    if (current.stateSource === "restart") {
      if (missingTransferredVariables.length > 0) reasons.push(`Restart into ${current.stageId} does not declare transfer of history variable(s): ${missingTransferredVariables.join(", ")}.`);
    }
    if (missingHistoryVariables.length > 0) reasons.push(`History variable(s) from ${previous.stageId} are missing in ${current.stageId}: ${missingHistoryVariables.join(", ")}.`);
    if (missingDeformationFields.length > 0) reasons.push(`Deformation field(s) from ${previous.stageId} are missing in ${current.stageId}: ${missingDeformationFields.join(", ")}.`);
    if (missingStressFields.length > 0) reasons.push(`Stress field(s) from ${previous.stageId} are missing in ${current.stageId}: ${missingStressFields.join(", ")}.`);
    const supported = reasons.length === 0;
    transitions.push({
      fromStageId: previous.stageId, toStageId: current.stageId, stateSource: current.stateSource,
      checkpoint: current.checkpoint, checkpointPresent,
      meshRevisionBefore: previous.meshRevision, meshRevisionAfter: current.meshRevision,
      solverRevisionBefore: previous.solverRevision, solverRevisionAfter: current.solverRevision,
      revisionsMatch, previousHistoryKeys, currentHistoryKeys, declaredTransferredVariables: declaredTransferred,
      missingTransferredVariables, missingHistoryVariables, missingDeformationFields, missingStressFields,
      carriedVariables, supported, reasons,
    });
    if (supported) {
      findings.push(`Transition ${previous.stageId} → ${current.stageId} (${current.stateSource}) supported${current.stateSource === "restart" ? ` using checkpoint "${current.checkpoint}"` : ""}; carried history variables: ${carriedVariables.length ? carriedVariables.join(", ") : "none"}.`);
    } else {
      findings.push(`Unsupported state transfer ${previous.stageId} → ${current.stageId}: ${reasons.join(" ")}`);
    }
  }
  const unsupportedTransfers = transitions.filter(item => !item.supported).map(item => ({
    fromStageId: item.fromStageId, toStageId: item.toStageId, reasons: item.reasons,
  }));
  const allTransfersSupported = unsupportedTransfers.length === 0;

  // Split elastic path vs continuous solve.
  let elasticPath: ElasticPathResult;
  if (options.elasticPath === undefined) {
    elasticPath = {
      available: false, reason: "No elasticPath was supplied; split-versus-continuous comparison is unavailable.",
      tolerancePercent: 0, cumulativeByStage: [], responses: [], passed: false,
    };
  } else {
    const rawPath = options.elasticPath as unknown as Record<string, unknown>;
    if (!rawPath || typeof rawPath !== "object" || Array.isArray(rawPath)) throw new Error("elasticPath must be an object when given.");
    const tolerancePercent = rawPath.tolerancePercent === undefined ? 1e-5 : rawPath.tolerancePercent;
    if (!nonNegative(tolerancePercent)) throw new Error("elasticPath.tolerancePercent must be a non-negative finite number.");
    if (!Array.isArray(rawPath.continuous) || rawPath.continuous.length < 1) throw new Error("elasticPath.continuous needs at least one response.");
    if (!Array.isArray(rawPath.splitStages) || rawPath.splitStages.length < 1) throw new Error("elasticPath.splitStages needs at least one stage entry.");
    const parseResponses = (raw: unknown, path: string): Map<string, { value: number; unit?: string }> => {
      if (!Array.isArray(raw) || raw.length < 1) throw new Error(`${path} needs at least one response.`);
      const map = new Map<string, { value: number; unit?: string }>();
      raw.forEach((item, index) => {
        const itemPath = `${path}[${index}]`;
        if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${itemPath} must be an object.`);
        const record = item as unknown as Record<string, unknown>;
        const id = parseString(record.id, `${itemPath}.id`, 120);
        if (map.has(id)) throw new Error(`${path} repeats response id "${id}".`);
        if (!finite(record.value)) throw new Error(`${itemPath}.value must be a finite number.`);
        if (record.unit !== undefined) parseString(record.unit, `${itemPath}.unit`, 40);
        map.set(id, { value: record.value, ...(record.unit !== undefined ? { unit: (record.unit as string).trim() } : {}) });
      });
      return map;
    };
    const continuous = parseResponses(rawPath.continuous, "elasticPath.continuous");
    const cumulativeByStage: Array<{ stageId: string; responses: Record<string, number> }> = [];
    const cumulative = new Map<string, number>();
    const unitMap = new Map<string, { hasUnit: boolean; unit?: string; conflict?: string }>();
    for (let index = 0; index < (rawPath.splitStages as unknown[]).length; index++) {
      const rawStage = (rawPath.splitStages as unknown[])[index];
      const stagePath = `elasticPath.splitStages[${index}]`;
      if (!rawStage || typeof rawStage !== "object" || Array.isArray(rawStage)) throw new Error(`${stagePath} must be an object.`);
      const record = rawStage as unknown as Record<string, unknown>;
      const stageId = parseString(record.stageId, `${stagePath}.stageId`, 80);
      if (!stageIndex.has(stageId)) throw new Error(`${stagePath}.stageId references unknown stage "${stageId}".`);
      if (index > 0 && stageIndex.get(stageId)! <= stageIndex.get((rawPath.splitStages as Array<{ stageId: string }>)[index - 1].stageId)!) throw new Error(`${stagePath}.stageId must follow the stage chain order.`);
      const increments = parseResponses(record.increments, `${stagePath}.increments`);
      for (const [id, item] of increments) {
        cumulative.set(id, (cumulative.get(id) ?? 0) + item.value);
        const info = unitMap.get(id) ?? { hasUnit: false };
        if (item.unit !== undefined) {
          if (!info.hasUnit) { info.hasUnit = true; info.unit = item.unit; }
          else if (info.unit !== item.unit) info.conflict = `${info.unit} vs ${item.unit}`;
        } else if (info.hasUnit && info.unit !== undefined) {
          info.conflict ??= `unit declared on some increments only (${info.unit} vs undeclared)`;
        }
        unitMap.set(id, info);
      }
      cumulativeByStage.push({ stageId, responses: Object.fromEntries([...cumulative.entries()].map(([id, value]) => [id, round(value)])) });
    }
    const responseList: ElasticResponseComparison[] = [...continuous.entries()].map(([id, cont]) => {
      const sum = cumulative.get(id);
      const info = unitMap.get(id);
      if (sum === undefined) {
        return {
          id, unit: cont.unit ?? null, continuous: round(cont.value), splitSum: 0, difference: round(-cont.value),
          relativeDifferencePercent: null, withinTolerance: false, reason: `Split path has no incremental contribution for response "${id}".`,
        };
      }
      if (info?.conflict) {
        return { id, unit: null, continuous: round(cont.value), splitSum: round(sum), difference: round(sum - cont.value), relativeDifferencePercent: null, withinTolerance: false, reason: `Unit mismatch across split increments/continuous response "${id}": ${info.conflict}.` };
      }
      if (cont.unit !== undefined) {
        if (!info?.hasUnit) {
          return { id, unit: cont.unit, continuous: round(cont.value), splitSum: round(sum), difference: round(sum - cont.value), relativeDifferencePercent: null, withinTolerance: false, reason: `Unit is declared on the continuous response but not on split increments for "${id}".` };
        }
        if (info.unit !== cont.unit) {
          return { id, unit: null, continuous: round(cont.value), splitSum: round(sum), difference: round(sum - cont.value), relativeDifferencePercent: null, withinTolerance: false, reason: `Unit mismatch: continuous "${cont.unit}" vs split "${info.unit}".` };
        }
      } else if (info?.hasUnit) {
        return { id, unit: info.unit ?? null, continuous: round(cont.value), splitSum: round(sum), difference: round(sum - cont.value), relativeDifferencePercent: null, withinTolerance: false, reason: `Unit is declared on split increments but not on the continuous response "${id}".` };
      }
      const difference = sum - cont.value;
      const scale = Math.max(Math.abs(cont.value), Math.abs(sum));
      const unit = cont.unit ?? info?.unit ?? null;
      if (scale <= 1e-12) {
        const within = Math.abs(difference) <= 1e-9;
        return {
          id, unit, continuous: round(cont.value), splitSum: round(sum),
          difference: round(difference), relativeDifferencePercent: null, withinTolerance: within,
          ...(within ? {} : { reason: `Both values are near zero; absolute difference ${round(difference)} exceeds 1e-9.` }),
        };
      }
      const relative = (difference / scale) * 100;
      const within = Math.abs(relative) <= tolerancePercent;
      return {
        id, unit, continuous: round(cont.value), splitSum: round(sum),
        difference: round(difference), relativeDifferencePercent: round(relative), withinTolerance: within,
        ...(within ? {} : { reason: `Split sum differs from continuous solve by ${round(relative)}% (tolerance ${tolerancePercent}%).` }),
      };
    });
    const passed = responseList.length > 0 && responseList.every(item => item.withinTolerance);
    elasticPath = {
      available: true, tolerancePercent, cumulativeByStage, responses: responseList, passed,
      ...(passed ? {} : { reason: `Split path comparison failed for response(s): ${responseList.filter(item => !item.withinTolerance).map(item => item.id).join(", ")}.` }),
    };
    if (passed) findings.push(`Elastic split loading path matches the continuous solve for ${responseList.length} response(s) within ${tolerancePercent}%.`);
    else findings.push(`Elastic split path mismatch: ${elasticPath.reason}`);
  }

  // Plastic coupon irreversibility through unloading.
  let plasticCoupon: PlasticCouponResult;
  if (options.plasticCoupon === undefined) {
    plasticCoupon = {
      available: false, reason: "No plasticCoupon was supplied; irreversible-strain survival is unavailable.",
      tolerance: 0, peakStageId: null, peakPlasticStrain: null, peakStress: null,
      unloadStageId: null, unloadPlasticStrain: null, unloadStress: null,
      plasticStrainDifference: null, plasticStrainRetained: null, stressReduced: null, passed: null, findings: [],
    };
  } else {
    const rawCoupon = options.plasticCoupon as unknown as Record<string, unknown>;
    if (!rawCoupon || typeof rawCoupon !== "object" || Array.isArray(rawCoupon)) throw new Error("plasticCoupon must be an object when given.");
    const tolerance = rawCoupon.tolerance === undefined ? 1e-9 : rawCoupon.tolerance;
    if (!nonNegative(tolerance)) throw new Error("plasticCoupon.tolerance must be a non-negative finite number.");
    if (!Array.isArray(rawCoupon.records) || rawCoupon.records.length < 2) throw new Error("plasticCoupon.records needs at least two stage records.");
    let previousIndex = -1;
    const records = rawCoupon.records.map((raw, index) => {
      const path = `plasticCoupon.records[${index}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
      const record = raw as unknown as Record<string, unknown>;
      const stageId = parseString(record.stageId, `${path}.stageId`, 80);
      if (!stageIndex.has(stageId)) throw new Error(`${path}.stageId references unknown stage "${stageId}".`);
      if (stageIndex.get(stageId)! <= previousIndex) throw new Error(`${path}.stageId must follow stage-chain order with no repeats.`);
      previousIndex = stageIndex.get(stageId)!;
      for (const key of ["strain", "stress", "plasticStrain"] as const) {
        if (!finite(record[key])) throw new Error(`${path}.${key} must be a finite number.`);
      }
      return { stageId, strain: record.strain as number, stress: record.stress as number, plasticStrain: record.plasticStrain as number };
    });
    let peak = records[0];
    for (const record of records.slice(1)) if (Math.abs(record.plasticStrain) > Math.abs(peak.plasticStrain)) peak = record;
    const unloadCandidates = records.filter(record => stages[stageIndex.get(record.stageId)!].kind === "unloading");
    const unload = unloadCandidates.length > 0 ? unloadCandidates[unloadCandidates.length - 1] : records[records.length - 1];
    const peakMagnitude = Math.abs(peak.plasticStrain);
    const difference = Math.abs(unload.plasticStrain - peak.plasticStrain);
    const toleranceValue = tolerance * Math.max(1, peakMagnitude);
    let retained: boolean;
    let retainedReason: string | undefined;
    if (peakMagnitude <= 1e-15) {
      retained = false;
      retainedReason = "No non-zero plastic strain was recorded before unloading; the coupon cannot demonstrate irreversible strain.";
    } else if (unload.plasticStrain === 0) {
      retained = false;
      retainedReason = "Plastic strain was reset to zero during unloading.";
    } else if (Math.sign(unload.plasticStrain) !== Math.sign(peak.plasticStrain)) {
      retained = false;
      retainedReason = "Plastic strain sign reversed during unloading.";
    } else {
      retained = difference <= toleranceValue;
      if (!retained) retainedReason = `Unloaded plastic strain changed by ${round(difference)} from peak (tolerance ${round(toleranceValue)}).`;
    }
    const peakStressMagnitude = Math.max(...records.map(record => Math.abs(record.stress)));
    const stressReduced = Math.abs(unload.stress) < peakStressMagnitude || Math.abs(unload.stress) <= toleranceValue;
    const couponFindings: string[] = [];
    if (retained) couponFindings.push(`Plastic coupon: peak plastic strain ${round(peak.plasticStrain)} at ${peak.stageId} is retained after unloading at ${unload.stageId} (plastic strain ${round(unload.plasticStrain)}, difference ${round(difference)}).`);
    else couponFindings.push(`Plastic coupon failed irreversible-strain check: ${retainedReason}`);
    if (!stressReduced) couponFindings.push(`Plastic coupon unloading stage ${unload.stageId} stress magnitude ${round(Math.abs(unload.stress))} was not below peak stress magnitude ${round(peakStressMagnitude)}.`);
    else couponFindings.push(`Plastic coupon stress magnitude reduced from peak ${round(peakStressMagnitude)} to ${round(Math.abs(unload.stress))} at ${unload.stageId}.`);
    plasticCoupon = {
      available: true, tolerance, peakStageId: peak.stageId, peakPlasticStrain: round(peak.plasticStrain),
      peakStress: round(peak.stress), unloadStageId: unload.stageId,
      unloadPlasticStrain: round(unload.plasticStrain), unloadStress: round(unload.stress),
      plasticStrainDifference: round(difference), plasticStrainRetained: retained,
      stressReduced, passed: retained, findings: couponFindings,
    };
    findings.push(...couponFindings);
  }

  return {
    version: 1,
    stages: stages.map((stage, index) => ({
      id: stage.id, kind: stage.kind, label: stage.label,
      meshRevision: states[index].meshRevision, solverRevision: states[index].solverRevision,
      stateSource: states[index].stateSource, checkpoint: states[index].checkpoint,
      transferredVariables: states[index].transferredVariables,
      deformationFields: Object.keys(states[index].deformation),
      stressFields: Object.keys(states[index].stress),
      historyVariables: Object.fromEntries(Object.entries(states[index].historyVariables).map(([key, value]) => [key, round(value)])),
    })),
    stageTimeline, activationEvents, transitions, allTransfersSupported, unsupportedTransfers,
    elasticPath, plasticCoupon,
    findings: [...new Set(findings)],
    formula: "Stages are ordered by the supplied chain. A restraint/load is active in stage i when its startStage index ≤ i and (endStage is absent or i < endStage index); activated IDs appear in the active set for the first time, expired IDs were active in the previous stage and are not active now. For consecutive state snapshots, nonzero previous history variable keys must remain present in the next snapshot's historyVariables; for restart, each such key must also appear in transferredVariables and the transition needs a non-empty checkpoint, matching meshRevision and solverRevision. Missing history/deformation/stress fields, missing restart checkpoints or revision changes make the transition unsupported. Elastic split path: final split response = sum of all stage increments, compared with the continuous response by difference = split − continuous and relativeDifferencePercent = 100 × difference / max(|split|, |continuous|) against tolerancePercent (absolute 1e-9 check when both scale <= 1e-12). Plastic coupon: peak is the record with largest |plasticStrain|; the unloading stage is the last unloading-stage record (or final record), and retained = same sign, non-zero unloaded plastic strain and |plasticStrain_unload − plasticStrain_peak| ≤ tolerance × max(1, |plasticStrain_peak|); stressReduced compares unload |stress| with peak |stress|.",
    assumptions: [
      "Stage kinds, restraint/load activation windows and state snapshots are explicit caller descriptions of a staged simulation; the tool plans/previews transitions and validates recorded state continuity rather than simulating stages or transferring solver fields.",
      "Activation windows are stage-index half-open intervals [startStage, endStage): endStage is the first stage in which the restraint/load is inactive; an omitted endStage stays active through the final stage. Loads and restraints are tracked separately and previewed per stage with activation/expiry lists.",
      "State snapshots are one per stage in chain order; the first stateSource is initial and later ones are continue or restart. For continue/restart, every previous non-zero history variable key must appear in the next snapshot; restart requires a non-empty checkpoint, mesh and solver revision equality, and previous keys listed in transferredVariables. Deformation and stress maps must keep their field names across consecutive stages.",
      "History variables may legitimately evolve during a stage; continuity check verifies variable presence and declared transfer, while irreversible retention is checked specifically by the plastic coupon record comparison. A previous variable with value zero is not treated as a required non-zero history key.",
      "Elastic split-path increments are additive per response id over consecutive stages in chain order; all declared response units must agree (no conversion) and every continuous response must have at least one split increment. A split/continuous mismatch beyond tolerancePercent fails the elastic comparison with the failing response ids listed.",
      "Plastic coupon records follow stage-chain order and report total strain, stress and plastic strain at each stage; the last unloading-stage record (or final record if none is labelled unloading) is compared with the peak-|plasticStrain| record to verify irreversible plastic strain survives unloading and stress magnitude drops. A missing/non-unloading stage falls back to the final record with the fallback noted by the recorded stage ids.",
      "Restart checkpoints and mesh/solver revisions are string identifiers checked for presence/equality only; the tool does not read checkpoint files, verify binary compatibility or execute restarts.",
    ],
    exclusions: [
      "No solver stage loop, restart file reader, field mapper, remeshed state transfer or constitutive update is run; deformation, stress, plastic strain and history variables are supplied numeric snapshots.",
      "Remeshing with field projection is outside this validation: any mesh revision change across a supported stage transition is flagged unsupported rather than projecting state, and solver-version compatibility is limited to string equality.",
      "Restraint/load activation is tracked as explicit declared IDs and stage windows, not inferred from solver input files; rigid-body adequacy is only signalled by a preload stage with no active restraint, not by a connectivity/stiffness solve.",
      "Elastic split-versus-continuous comparison is per supplied scalar response and assumes additive linear superposition; nonlinear path dependence, contact changes, material history and loads changing within a stage are outside the check.",
      "The plastic coupon check validates recorded peak/unloading plastic strain retention and stress reduction only; it does not integrate a constitutive law, compute plastic work, verify yield surfaces or detect cyclic reversal beyond the supplied stage records.",
      "Missing/partial values are not interpolated or zero-filled; unsupported transfers and unavailable elastic/plastic comparisons remain explicit findings/reasons.",
    ],
  };
}

export function stagedLoadingTool(): AppTool {
  return {
    name: "app__run_staged_loading",
    description:
      "Read-only staged loading and prestress validation over an ordered stage chain (gravity/preload/unloading/service) with restraint/load activation/expiry windows and per-stage state snapshots. Reports stage timeline and activation events, validates continue/restart state transitions (checkpoint presence, mesh/solver revision equality, carried/lost history variables, missing deformation/stress fields) and lists unsupported transfers with reasons, compares a split elastic incremental path against a continuous solve per response within tolerance (including unit/missing checks), and verifies a plastic coupon's irreversible plastic strain survives unloading while stress magnitude drops. Returns findings, formula, assumptions and exclusions; never solves, reads checkpoints or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["stages", "states"],
      properties: {
        stages: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "kind"],
            properties: {
              id: { type: "string", minLength: 1 },
              kind: { type: "string", enum: ["gravity", "preload", "unloading", "service"] },
              label: { type: "string", minLength: 1 },
            },
          },
        },
        restraints: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["id", "startStage"],
            properties: {
              id: { type: "string", minLength: 1 }, label: { type: "string", minLength: 1 },
              startStage: { type: "string", minLength: 1 }, endStage: { type: "string", minLength: 1 },
            },
          },
        },
        loads: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["id", "startStage"],
            properties: {
              id: { type: "string", minLength: 1 }, label: { type: "string", minLength: 1 },
              startStage: { type: "string", minLength: 1 }, endStage: { type: "string", minLength: 1 },
            },
          },
        },
        states: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["stageId", "meshRevision", "solverRevision", "stateSource"],
            properties: {
              stageId: { type: "string", minLength: 1 },
              meshRevision: { type: "string", minLength: 1 },
              solverRevision: { type: "string", minLength: 1 },
              stateSource: { type: "string", enum: ["initial", "continue", "restart"] },
              checkpoint: { type: "string", minLength: 1 },
              transferredVariables: { type: "array", items: { type: "string", minLength: 1 } },
              deformation: { type: "object", additionalProperties: { type: "number" } },
              stress: { type: "object", additionalProperties: { type: "number" } },
              historyVariables: { type: "object", additionalProperties: { type: "number" } },
            },
          },
        },
        elasticPath: {
          type: "object", additionalProperties: false, required: ["continuous", "splitStages"],
          properties: {
            tolerancePercent: { type: "number", minimum: 0 },
            continuous: {
              type: "array", minItems: 1,
              items: {
                type: "object", additionalProperties: false, required: ["id", "value"],
                properties: { id: { type: "string", minLength: 1 }, value: { type: "number" }, unit: { type: "string", minLength: 1 } },
              },
            },
            splitStages: {
              type: "array", minItems: 1,
              items: {
                type: "object", additionalProperties: false, required: ["stageId", "increments"],
                properties: {
                  stageId: { type: "string", minLength: 1 },
                  increments: {
                    type: "array", minItems: 1,
                    items: {
                      type: "object", additionalProperties: false, required: ["id", "value"],
                      properties: { id: { type: "string", minLength: 1 }, value: { type: "number" }, unit: { type: "string", minLength: 1 } },
                    },
                  },
                },
              },
            },
          },
        },
        plasticCoupon: {
          type: "object", additionalProperties: false, required: ["records"],
          properties: {
            tolerance: { type: "number", minimum: 0 },
            records: {
              type: "array", minItems: 2,
              items: {
                type: "object", additionalProperties: false, required: ["stageId", "strain", "stress", "plasticStrain"],
                properties: {
                  stageId: { type: "string", minLength: 1 }, strain: { type: "number" },
                  stress: { type: "number" }, plasticStrain: { type: "number" },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateStagedLoading(args as unknown as StagedLoadingOptions),
  };
}
