/**
 * Contact, friction and joint verification over explicit contact records
 * (pure, Electron-free; no solver, contact kernel, mesh, re-run or file I/O).
 *
 * Tracks initial gap, penetration, contact pressure, stick/slip state,
 * resultant reactions and accumulated frictional dissipation through load
 * steps, checks resultant force balance errors, identifies failing contact
 * pairs, and verifies tied, frictionless and frictional interface behavior.
 * An inclined-plane study checks a Coulomb block around the slip threshold
 * analytically and compares repeated interface refinement levels for
 * convergence without running any solver.
 */
import type { AppTool } from "../chat/appTools";

export type ContactInterfaceKind = "tied" | "frictionless" | "frictional";
export type ContactState = "tied" | "stick" | "slip" | "open";
export type ContactReactionMode = "bond" | "frictionless-zero" | "stick-driving" | "slip-limit" | "open-zero";
export type ThresholdRegion = "bonded" | "at-threshold" | "above-threshold" | "below-threshold";

const INTERFACE_KINDS: ContactInterfaceKind[] = ["tied", "frictionless", "frictional"];
const CONTACT_STATES: ContactState[] = ["tied", "stick", "slip", "open"];

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const boolean = (value: unknown, path: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
const finiteNumber = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${path} must be a finite number.`);
  return value;
};
const optionalFinite = (value: unknown, path: string): number | null => {
  if (value === undefined || value === null) return null;
  return finiteNumber(value, path);
};
const positiveNumber = (value: unknown, path: string): number => {
  const number = finiteNumber(value, path);
  if (number <= 0) throw new Error(`${path} must be positive.`);
  return number;
};
const nonNegativeNumber = (value: unknown, path: string): number => {
  const number = finiteNumber(value, path);
  if (number < 0) throw new Error(`${path} must be non-negative.`);
  return number;
};
const positiveInteger = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) throw new Error(`${path} must be a positive integer.`);
  return value;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

interface ParsedInterface { id: string; kind: ContactInterfaceKind; frictionCoefficient: number | null; cohesion: number | null; }
interface ParsedPair { id: string; interfaceId: string; area: number; initialGap: number; }
interface ParsedObservation {
  pairId: string; penetration: number; contactPressure: number; normalReaction: number; tangentialReaction: number;
  state: ContactState; frictionDissipationIncrement: number;
}
interface ParsedLoadStep {
  id: string; label: string | null; loadFactor: number; appliedNormalLoad: number; appliedTangentialLoad: number;
  observations: ParsedObservation[];
}
interface ParsedPlaneObservation {
  angleDegrees: number; state: ContactState; normalReaction: number; tangentialReaction: number;
  contactPressure: number | null; penetration: number | null; frictionDissipationIncrement: number | null;
}
interface ParsedPlaneLevel { id: string; interfaceElements: number; observations: ParsedPlaneObservation[]; }
interface ParsedPlaneStudy {
  id: string; kind: ContactInterfaceKind; frictionCoefficient: number | null; cohesion: number;
  massKg: number; gravity: number; interfaceArea: number; levels: ParsedPlaneLevel[];
}

export interface ContactVerificationOptions {
  tolerance?: { absolute?: number; relativePercent?: number };
  interfaces: Array<{ id: string; kind: ContactInterfaceKind; frictionCoefficient?: number; cohesion?: number }>;
  contactPairs: Array<{ id: string; interfaceId: string; area: number; initialGap: number }>;
  loadSteps: Array<{
    id?: string; label?: string; loadFactor: number;
    appliedNormalLoad: number; appliedTangentialLoad: number;
    observations: Array<{
      pairId: string; penetration: number; contactPressure: number;
      normalReaction: number; tangentialReaction: number; state: ContactState; frictionDissipationIncrement: number;
    }>;
  }>;
  inclinedPlaneStudies?: Array<{
    id?: string; kind: ContactInterfaceKind; frictionCoefficient?: number; cohesion?: number;
    massKg: number; gravity?: number; interfaceArea: number;
    levels: Array<{
      id?: string; interfaceElements: number;
      observations: Array<{
        angleDegrees: number; state: ContactState;
        normalReaction: number; tangentialReaction: number;
        contactPressure?: number; penetration?: number; frictionDissipationIncrement?: number;
      }>;
    }>;
  }>;
}

export interface ContactInterfaceReport {
  id: string; kind: ContactInterfaceKind; frictionCoefficient: number | null; cohesion: number | null;
}
export interface ContactHistoryRow {
  stepId: string; loadFactor: number;
  penetration: number; netGap: number;
  contactPressure: number; normalReaction: number; tangentialReaction: number;
  state: ContactState;
  frictionDissipationIncrement: number; cumulativeFrictionDissipation: number;
  coulombLimit: number | null; tangentialUtilization: number | null;
  pressureReactionResidual: number; pressureWithinTolerance: boolean;
  issues: string[];
}
export interface ContactPairReport {
  id: string; interfaceId: string; kind: ContactInterfaceKind; area: number; initialGap: number;
  observedSteps: number; statesObserved: ContactState[];
  stickSteps: number; slipSteps: number; openSteps: number; tiedSteps: number;
  maxPenetration: number | null; finalPenetration: number | null; finalNetGap: number | null;
  maxContactPressure: number | null; maxNormalReaction: number | null; maxTangentialReaction: number | null;
  accumulatedFrictionDissipation: number;
  failed: boolean; issues: string[];
  history: ContactHistoryRow[];
}
export interface ContactLoadStepReport {
  id: string; label: string | null; loadFactor: number;
  appliedNormalLoad: number; appliedTangentialLoad: number;
  sumNormalReaction: number; sumTangentialReaction: number;
  normalResidual: number; tangentialResidual: number;
  normalRelativeErrorPercent: number | null; tangentialRelativeErrorPercent: number | null;
  normalWithinTolerance: boolean; tangentialWithinTolerance: boolean; balanced: boolean;
  observedPairIds: string[]; unobservedPairIds: string[];
  issues: string[];
}
export interface InclinedPlaneObservationReport {
  angleDegrees: number;
  thresholdRegion: ThresholdRegion;
  drivingTangentialForce: number;
  expectedNormalReaction: number;
  coulombLimit: number | null;
  recordedState: ContactState;
  recordedNormalReaction: number;
  recordedTangentialReaction: number;
  reactionMode: ContactReactionMode;
  expectedTangentialReaction: number;
  normalReactionError: number;
  tangentialReactionError: number;
  normalWithinTolerance: boolean;
  tangentialWithinTolerance: boolean;
  contactPressure: number | null;
  pressureResidual: number | null;
  pressureWithinTolerance: boolean | null;
  penetration: number | null;
  frictionDissipationIncrement: number | null;
  issues: string[];
}
export interface InclinedPlaneLevelReport {
  id: string; interfaceElements: number;
  passed: boolean;
  maxNormalReactionError: number;
  maxTangentialReactionError: number;
  unexpectedStateObservations: number;
  observations: InclinedPlaneObservationReport[];
  issues: string[];
}
export interface InclinedPlaneRefinementStep {
  fromLevelId: string; toLevelId: string;
  interfaceElementsFrom: number; interfaceElementsTo: number; refinementFactor: number;
  maxNormalReactionChange: number; maxTangentialReactionChange: number;
  stateChanges: number;
  changesWithinTolerance: boolean;
  normalErrorReduced: boolean;
  tangentialErrorReduced: boolean;
}
export interface InclinedPlaneStudyReport {
  id: string; kind: ContactInterfaceKind;
  frictionCoefficient: number | null; cohesion: number;
  massKg: number; gravity: number; interfaceArea: number;
  slipThresholdDegrees: number | null; thresholdNote: string;
  levels: InclinedPlaneLevelReport[];
  refinementSteps: InclinedPlaneRefinementStep[];
  converged: boolean | null;
  passed: boolean;
  issues: string[];
}

export interface ContactVerificationReport {
  version: 1;
  tolerance: { absolute: number; relativePercent: number };
  interfaces: ContactInterfaceReport[];
  contactPairs: ContactPairReport[];
  loadSteps: ContactLoadStepReport[];
  affectedContactPairs: string[];
  inclinedPlaneStudies: InclinedPlaneStudyReport[];
  summary: {
    interfaces: number; tiedInterfaces: number; frictionlessInterfaces: number; frictionalInterfaces: number;
    contactPairs: number; loadSteps: number; observations: number;
    balancedSteps: number; unbalancedSteps: number; totalFrictionDissipation: number; affectedContactPairs: number;
    inclinedStudies: number; inclinedLevels: number; inclinedObservations: number;
    inclinedPassedStudies: number; inclinedFailedStudies: number; convergedStudies: number;
    blockerCount: number;
  };
  status: "verified" | "gaps";
  blockers: string[];
  requiresReview: true; applied: false; executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluateContactVerification(options: ContactVerificationOptions): ContactVerificationReport {
  if (!isObject(options)) throw new Error("Contact verification arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  let absoluteTolerance = 1e-6;
  let relativePercent = 0;
  if (opts.tolerance !== undefined) {
    if (!isObject(opts.tolerance)) throw new Error("tolerance must be an object.");
    if (opts.tolerance.absolute === undefined && opts.tolerance.relativePercent === undefined) throw new Error("tolerance requires absolute and/or relativePercent.");
    absoluteTolerance = opts.tolerance.absolute === undefined ? 0 : nonNegativeNumber(opts.tolerance.absolute, "tolerance.absolute");
    relativePercent = opts.tolerance.relativePercent === undefined ? 0 : nonNegativeNumber(opts.tolerance.relativePercent, "tolerance.relativePercent");
  }
  const relativeFraction = relativePercent / 100;
  const tolerance = { absolute: absoluteTolerance, relativePercent };
  const within = (a: number, b: number, scaleRef = 0): boolean =>
    Math.abs(a - b) <= absoluteTolerance + relativeFraction * Math.max(Math.abs(a), Math.abs(b), Math.abs(scaleRef), 1e-12);
  const exceedsTolerance = (diff: number, scaleRef = 0): boolean =>
    diff > absoluteTolerance + relativeFraction * Math.max(Math.abs(scaleRef), 1e-12);

  if (!Array.isArray(opts.interfaces) || opts.interfaces.length < 1 || opts.interfaces.length > 50) throw new Error("interfaces must be an array of 1 to 50 entries.");
  const interfaces: ParsedInterface[] = [];
  const interfaceMap = new Map<string, ParsedInterface>();
  for (let index = 0; index < opts.interfaces.length; index++) {
    const raw = opts.interfaces[index];
    const path = `interfaces[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (interfaceMap.has(id)) throw new Error(`Duplicate interface id "${id}".`);
    if (!INTERFACE_KINDS.includes(raw.kind as ContactInterfaceKind)) throw new Error(`${path}.kind must be tied, frictionless or frictional.`);
    const kind = raw.kind as ContactInterfaceKind;
    if (kind === "frictional") {
      const frictionCoefficient = nonNegativeNumber(raw.frictionCoefficient, `${path}.frictionCoefficient`);
      const cohesion = raw.cohesion === undefined ? 0 : nonNegativeNumber(raw.cohesion, `${path}.cohesion`);
      const parsed: ParsedInterface = { id, kind, frictionCoefficient, cohesion };
      interfaces.push(parsed);
      interfaceMap.set(id, parsed);
    } else {
      if (raw.frictionCoefficient !== undefined) throw new Error(`${path}.frictionCoefficient is only valid for frictional interfaces.`);
      if (raw.cohesion !== undefined) throw new Error(`${path}.cohesion is only valid for frictional interfaces.`);
      const parsed: ParsedInterface = { id, kind, frictionCoefficient: null, cohesion: null };
      interfaces.push(parsed);
      interfaceMap.set(id, parsed);
    }
  }
  const requireInterface = (value: unknown, path: string): ParsedInterface => {
    const id = nonEmpty(value, path, 200);
    const found = interfaceMap.get(id);
    if (!found) throw new Error(`${path} references unknown interface "${id}".`);
    return found;
  };

  if (!Array.isArray(opts.contactPairs) || opts.contactPairs.length < 1 || opts.contactPairs.length > 200) throw new Error("contactPairs must be an array of 1 to 200 entries.");
  const pairs: ParsedPair[] = [];
  const pairMap = new Map<string, ParsedPair>();
  for (let index = 0; index < opts.contactPairs.length; index++) {
    const raw = opts.contactPairs[index];
    const path = `contactPairs[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (pairMap.has(id)) throw new Error(`Duplicate contact pair id "${id}".`);
    const iface = requireInterface(raw.interfaceId, `${path}.interfaceId`);
    const pair: ParsedPair = {
      id, interfaceId: iface.id, area: positiveNumber(raw.area, `${path}.area`), initialGap: nonNegativeNumber(raw.initialGap, `${path}.initialGap`),
    };
    pairs.push(pair);
    pairMap.set(id, pair);
  }
  const requirePair = (value: unknown, path: string): ParsedPair => {
    const id = nonEmpty(value, path, 200);
    const found = pairMap.get(id);
    if (!found) throw new Error(`${path} references unknown contact pair "${id}".`);
    return found;
  };

  if (!Array.isArray(opts.loadSteps) || opts.loadSteps.length < 1 || opts.loadSteps.length > 500) throw new Error("loadSteps must be an array of 1 to 500 entries.");
  const loadSteps: ParsedLoadStep[] = [];
  const stepIds = new Set<string>();
  for (let index = 0; index < opts.loadSteps.length; index++) {
    const raw = opts.loadSteps[index];
    const path = `loadSteps[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = optionalString(raw.id, `${path}.id`, 200) ?? `step-${index + 1}`;
    if (stepIds.has(id)) throw new Error(`Duplicate load step id "${id}".`);
    stepIds.add(id);
    if (!Array.isArray(raw.observations) || raw.observations.length < 1 || raw.observations.length > 500) throw new Error(`${path}.observations must be an array of 1 to 500 entries.`);
    const seenPairs = new Set<string>();
    const observations = raw.observations.map((rawObs, obsIndex) => {
      const obsPath = `${path}.observations[${obsIndex}]`;
      if (!isObject(rawObs)) throw new Error(`${obsPath} must be an object.`);
      const pair = requirePair(rawObs.pairId, `${obsPath}.pairId`);
      if (seenPairs.has(pair.id)) throw new Error(`Duplicate observation for contact pair "${pair.id}" in load step "${id}".`);
      seenPairs.add(pair.id);
      if (!CONTACT_STATES.includes(rawObs.state as ContactState)) throw new Error(`${obsPath}.state must be tied, stick, slip or open.`);
      return {
        pairId: pair.id,
        penetration: finiteNumber(rawObs.penetration, `${obsPath}.penetration`),
        contactPressure: finiteNumber(rawObs.contactPressure, `${obsPath}.contactPressure`),
        normalReaction: finiteNumber(rawObs.normalReaction, `${obsPath}.normalReaction`),
        tangentialReaction: finiteNumber(rawObs.tangentialReaction, `${obsPath}.tangentialReaction`),
        state: rawObs.state as ContactState,
        frictionDissipationIncrement: finiteNumber(rawObs.frictionDissipationIncrement, `${obsPath}.frictionDissipationIncrement`),
      };
    });
    loadSteps.push({
      id, label: optionalString(raw.label, `${path}.label`, 300),
      loadFactor: nonNegativeNumber(raw.loadFactor, `${path}.loadFactor`),
      appliedNormalLoad: nonNegativeNumber(raw.appliedNormalLoad, `${path}.appliedNormalLoad`),
      appliedTangentialLoad: nonNegativeNumber(raw.appliedTangentialLoad, `${path}.appliedTangentialLoad`),
      observations,
    });
  }

  // Inclined-plane studies.
  const planeStudies: ParsedPlaneStudy[] = [];
  if (opts.inclinedPlaneStudies !== undefined) {
    if (!Array.isArray(opts.inclinedPlaneStudies) || opts.inclinedPlaneStudies.length > 20) throw new Error("inclinedPlaneStudies must be an array of up to 20 entries.");
    const studyIds = new Set<string>();
    for (let studyIndex = 0; studyIndex < opts.inclinedPlaneStudies.length; studyIndex++) {
      const raw = opts.inclinedPlaneStudies[studyIndex];
      const path = `inclinedPlaneStudies[${studyIndex}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const id = optionalString(raw.id, `${path}.id`, 200) ?? `plane-${studyIndex + 1}`;
      if (studyIds.has(id)) throw new Error(`Duplicate inclined plane study id "${id}".`);
      studyIds.add(id);
      if (!INTERFACE_KINDS.includes(raw.kind as ContactInterfaceKind)) throw new Error(`${path}.kind must be tied, frictionless or frictional.`);
      const kind = raw.kind as ContactInterfaceKind;
      let frictionCoefficient: number | null = null;
      let cohesion = 0;
      if (kind === "frictional") {
        frictionCoefficient = nonNegativeNumber(raw.frictionCoefficient, `${path}.frictionCoefficient`);
        cohesion = raw.cohesion === undefined ? 0 : nonNegativeNumber(raw.cohesion, `${path}.cohesion`);
      } else {
        if (raw.frictionCoefficient !== undefined) throw new Error(`${path}.frictionCoefficient is only valid for frictional interfaces.`);
        if (raw.cohesion !== undefined) throw new Error(`${path}.cohesion is only valid for frictional interfaces.`);
      }
      if (!Array.isArray(raw.levels) || raw.levels.length < 1 || raw.levels.length > 10) throw new Error(`${path}.levels must be an array of 1 to 10 entries.`);
      const levelIds = new Set<string>();
      const levelElements = new Set<number>();
      let referenceAngles: number[] | null = null;
      const levels: ParsedPlaneLevel[] = [];
      for (let levelIndex = 0; levelIndex < raw.levels.length; levelIndex++) {
        const rawLevel = raw.levels[levelIndex];
        const levelPath = `${path}.levels[${levelIndex}]`;
        if (!isObject(rawLevel)) throw new Error(`${levelPath} must be an object.`);
        const levelId = optionalString(rawLevel.id, `${levelPath}.id`, 200) ?? `level-${levelIndex + 1}`;
        if (levelIds.has(levelId)) throw new Error(`Duplicate inclined plane level id "${levelId}" in study "${id}".`);
        levelIds.add(levelId);
        const interfaceElements = positiveInteger(rawLevel.interfaceElements, `${levelPath}.interfaceElements`);
        if (levelElements.has(interfaceElements)) throw new Error(`Duplicate interfaceElements ${interfaceElements} in study "${id}".`);
        levelElements.add(interfaceElements);
        if (!Array.isArray(rawLevel.observations) || rawLevel.observations.length < 1 || rawLevel.observations.length > 100) throw new Error(`${levelPath}.observations must be an array of 1 to 100 entries.`);
        const seenAngles = new Set<number>();
        const observations: ParsedPlaneObservation[] = rawLevel.observations.map((rawObs, obsIndex) => {
          const obsPath = `${levelPath}.observations[${obsIndex}]`;
          if (!isObject(rawObs)) throw new Error(`${obsPath} must be an object.`);
          const angleDegrees = finiteNumber(rawObs.angleDegrees, `${obsPath}.angleDegrees`);
          if (angleDegrees < 0 || angleDegrees > 90) throw new Error(`${obsPath}.angleDegrees must be between 0 and 90.`);
          if (seenAngles.has(angleDegrees)) throw new Error(`Duplicate angle ${angleDegrees} in inclined plane level "${levelId}".`);
          seenAngles.add(angleDegrees);
          if (!CONTACT_STATES.includes(rawObs.state as ContactState)) throw new Error(`${obsPath}.state must be tied, stick, slip or open.`);
          const contactPressure = optionalFinite(rawObs.contactPressure, `${obsPath}.contactPressure`);
          const penetration = optionalFinite(rawObs.penetration, `${obsPath}.penetration`);
          const frictionDissipationIncrement = optionalFinite(rawObs.frictionDissipationIncrement, `${obsPath}.frictionDissipationIncrement`);
          return {
            angleDegrees, state: rawObs.state as ContactState,
            normalReaction: finiteNumber(rawObs.normalReaction, `${obsPath}.normalReaction`),
            tangentialReaction: finiteNumber(rawObs.tangentialReaction, `${obsPath}.tangentialReaction`),
            contactPressure, penetration, frictionDissipationIncrement,
          };
        });
        const sortedAngles = observations.map(obs => obs.angleDegrees).sort((a, b) => a - b);
        if (referenceAngles === null) referenceAngles = sortedAngles;
        else if (referenceAngles.length !== sortedAngles.length || referenceAngles.some((angle, index) => angle !== sortedAngles[index])) {
          throw new Error(`Inclined plane study "${id}" levels must share the same angle set.`);
        }
        observations.sort((a, b) => a.angleDegrees - b.angleDegrees);
        levels.push({ id: levelId, interfaceElements, observations });
      }
      planeStudies.push({
        id, kind, frictionCoefficient, cohesion,
        massKg: positiveNumber(raw.massKg, `${path}.massKg`),
        gravity: raw.gravity === undefined ? 9.80665 : positiveNumber(raw.gravity, `${path}.gravity`),
        interfaceArea: positiveNumber(raw.interfaceArea, `${path}.interfaceArea`),
        levels: levels.sort((a, b) => a.interfaceElements - b.interfaceElements),
      });
    }
  }

  const blockers: string[] = [];
  const pairHistories = new Map<string, ContactHistoryRow[]>();
  const cumulativeDissipation = new Map<string, number>();
  for (const pair of pairs) {
    pairHistories.set(pair.id, []);
    cumulativeDissipation.set(pair.id, 0);
  }
  const totalObservationCount = loadSteps.reduce((sum, step) => sum + step.observations.length, 0);
  const stepReports: ContactLoadStepReport[] = [];
  let totalFrictionDissipation = 0;

  for (const step of loadSteps) {
    let sumNormalReaction = 0;
    let sumTangentialReaction = 0;
    for (const obs of step.observations) {
      const pair = pairMap.get(obs.pairId) as ParsedPair;
      const iface = interfaceMap.get(pair.interfaceId) as ParsedInterface;
      const issues: string[] = [];
      if (obs.penetration < -absoluteTolerance) issues.push(`Negative penetration ${obs.penetration}.`);
      if (obs.contactPressure < -absoluteTolerance) issues.push(`Negative contact pressure ${obs.contactPressure}.`);
      if (obs.normalReaction < -absoluteTolerance) issues.push(`Negative normal reaction ${obs.normalReaction}.`);
      if (obs.tangentialReaction < -absoluteTolerance) issues.push(`Negative tangential reaction ${obs.tangentialReaction}.`);
      if (obs.frictionDissipationIncrement < -absoluteTolerance) issues.push(`Negative frictional dissipation increment ${obs.frictionDissipationIncrement}.`);
      const pressureReactionResidual = obs.normalReaction - obs.contactPressure * pair.area;
      const pressureWithinTolerance = within(obs.normalReaction, obs.contactPressure * pair.area, 0);
      if (!pressureWithinTolerance) {
        issues.push(`Normal reaction ${obs.normalReaction} differs from contactPressure * area = ${obs.contactPressure * pair.area}.`);
      }
      if (obs.state === "open") {
        const nonzero: string[] = [];
        if (!within(obs.contactPressure, 0, 0)) nonzero.push(`contactPressure=${obs.contactPressure}`);
        if (!within(obs.normalReaction, 0, 0)) nonzero.push(`normalReaction=${obs.normalReaction}`);
        if (!within(obs.tangentialReaction, 0, 0)) nonzero.push(`tangentialReaction=${obs.tangentialReaction}`);
        if (!within(obs.frictionDissipationIncrement, 0, 0)) nonzero.push(`frictionDissipationIncrement=${obs.frictionDissipationIncrement}`);
        if (nonzero.length > 0) issues.push(`Open contact must have zero pressure, reactions and dissipation; non-zero: ${nonzero.join(", ")}.`);
      }
      const absoluteTangential = Math.abs(obs.tangentialReaction);
      let coulombLimit: number | null = null;
      if (iface.kind === "tied") {
        if (obs.state !== "tied") issues.push(`Tied interface "${iface.id}" requires state "tied" but recorded "${obs.state}".`);
        if (!within(obs.frictionDissipationIncrement, 0, 0)) issues.push(`Tied interface "${iface.id}" recorded frictional dissipation ${obs.frictionDissipationIncrement}.`);
      } else if (iface.kind === "frictionless") {
        coulombLimit = 0;
        if (obs.state === "tied") issues.push(`Frictionless interface "${iface.id}" cannot record state "tied".`);
        if (!within(obs.tangentialReaction, 0, Math.abs(obs.normalReaction))) {
          issues.push(`Frictionless interface "${iface.id}" transmits tangential reaction ${obs.tangentialReaction} (expected 0).`);
        }
        if (!within(obs.frictionDissipationIncrement, 0, 0)) issues.push(`Frictionless interface "${iface.id}" recorded frictional dissipation ${obs.frictionDissipationIncrement}.`);
      } else {
        const mu = iface.frictionCoefficient as number;
        const cohesion = iface.cohesion as number;
        coulombLimit = mu * obs.normalReaction + cohesion * pair.area;
        if (obs.state === "tied") issues.push(`Frictional interface "${iface.id}" cannot record state "tied".`);
        if (obs.state === "stick") {
          const diff = absoluteTangential - coulombLimit;
          if (diff > 0 && exceedsTolerance(diff, Math.max(absoluteTangential, coulombLimit))) {
            issues.push(`Stick state exceeds Coulomb limit: |tangentialReaction| ${absoluteTangential} > ${coulombLimit}.`);
          }
          if (!within(obs.frictionDissipationIncrement, 0, 0)) {
            issues.push(`Frictional dissipation ${obs.frictionDissipationIncrement} recorded while sticking.`);
          }
        } else if (obs.state === "slip") {
          const diff = absoluteTangential - coulombLimit;
          const scale = Math.max(absoluteTangential, coulombLimit);
          if (diff < 0 && exceedsTolerance(-diff, scale)) {
            issues.push(`Slip state below Coulomb limit: |tangentialReaction| ${absoluteTangential} < ${coulombLimit}.`);
          } else if (diff > 0 && exceedsTolerance(diff, scale)) {
            issues.push(`Slip state exceeds Coulomb limit: |tangentialReaction| ${absoluteTangential} > ${coulombLimit}.`);
          }
        }
      }
      const previousDissipation = cumulativeDissipation.get(pair.id) as number;
      const cumulative = previousDissipation + obs.frictionDissipationIncrement;
      cumulativeDissipation.set(pair.id, cumulative);
      totalFrictionDissipation += obs.frictionDissipationIncrement;
      const tangentialUtilization = coulombLimit === null || coulombLimit <= 0 ? null : absoluteTangential / coulombLimit;
      const row: ContactHistoryRow = {
        stepId: step.id, loadFactor: step.loadFactor,
        penetration: obs.penetration, netGap: pair.initialGap - obs.penetration,
        contactPressure: obs.contactPressure, normalReaction: obs.normalReaction, tangentialReaction: obs.tangentialReaction,
        state: obs.state,
        frictionDissipationIncrement: obs.frictionDissipationIncrement, cumulativeFrictionDissipation: cumulative,
        coulombLimit, tangentialUtilization,
        pressureReactionResidual, pressureWithinTolerance,
        issues,
      };
      (pairHistories.get(pair.id) as ContactHistoryRow[]).push(row);
      for (const issue of issues) blockers.push(`Pair "${pair.id}" step "${step.id}": ${issue}`);
      sumNormalReaction += obs.normalReaction;
      sumTangentialReaction += obs.tangentialReaction;
    }
    const normalResidual = sumNormalReaction - step.appliedNormalLoad;
    const tangentialResidual = sumTangentialReaction - step.appliedTangentialLoad;
    const normalWithinTolerance = within(sumNormalReaction, step.appliedNormalLoad, 0);
    const tangentialWithinTolerance = within(sumTangentialReaction, step.appliedTangentialLoad, 0);
    const normalScale = Math.max(Math.abs(sumNormalReaction), Math.abs(step.appliedNormalLoad));
    const tangentialScale = Math.max(Math.abs(sumTangentialReaction), Math.abs(step.appliedTangentialLoad));
    const normalRelativeErrorPercent = normalScale <= 1e-12 ? (normalResidual === 0 ? 0 : null) : (normalResidual / normalScale) * 100;
    const tangentialRelativeErrorPercent = tangentialScale <= 1e-12 ? (tangentialResidual === 0 ? 0 : null) : (tangentialResidual / tangentialScale) * 100;
    const stepIssues: string[] = [];
    if (!normalWithinTolerance) stepIssues.push(`Load balance error: normal residual ${normalResidual} (sum reactions ${sumNormalReaction} vs applied ${step.appliedNormalLoad}).`);
    if (!tangentialWithinTolerance) stepIssues.push(`Load balance error: tangential residual ${tangentialResidual} (sum reactions ${sumTangentialReaction} vs applied ${step.appliedTangentialLoad}).`);
    for (const issue of stepIssues) blockers.push(`Step "${step.id}": ${issue}`);
    const observedPairIds = step.observations.map(obs => obs.pairId);
    const observedSet = new Set(observedPairIds);
    stepReports.push({
      id: step.id, label: step.label, loadFactor: step.loadFactor,
      appliedNormalLoad: step.appliedNormalLoad, appliedTangentialLoad: step.appliedTangentialLoad,
      sumNormalReaction, sumTangentialReaction, normalResidual, tangentialResidual,
      normalRelativeErrorPercent, tangentialRelativeErrorPercent,
      normalWithinTolerance, tangentialWithinTolerance, balanced: normalWithinTolerance && tangentialWithinTolerance,
      observedPairIds, unobservedPairIds: pairs.filter(pair => !observedSet.has(pair.id)).map(pair => pair.id),
      issues: stepIssues,
    });
  }

  // Pair reports.
  const pairReports: ContactPairReport[] = pairs.map(pair => {
    const history = pairHistories.get(pair.id) as ContactHistoryRow[];
    const iface = interfaceMap.get(pair.interfaceId) as ParsedInterface;
    const issues: string[] = [];
    for (const row of history) for (const issue of row.issues) if (!issues.includes(issue)) issues.push(issue);
    const penetrations = history.map(row => row.penetration);
    const pressures = history.map(row => row.contactPressure);
    const normals = history.map(row => row.normalReaction);
    const tangentials = history.map(row => row.tangentialReaction);
    const maxOrNull = (values: number[]): number | null => values.length === 0 ? null : Math.max(...values);
    const statesObserved = Array.from(new Set(history.map(row => row.state)));
    const last = history.length > 0 ? history[history.length - 1] : null;
    return {
      id: pair.id, interfaceId: pair.interfaceId, kind: iface.kind, area: pair.area, initialGap: pair.initialGap,
      observedSteps: history.length, statesObserved,
      stickSteps: history.filter(row => row.state === "stick").length,
      slipSteps: history.filter(row => row.state === "slip").length,
      openSteps: history.filter(row => row.state === "open").length,
      tiedSteps: history.filter(row => row.state === "tied").length,
      maxPenetration: maxOrNull(penetrations), finalPenetration: last?.penetration ?? null, finalNetGap: last?.netGap ?? null,
      maxContactPressure: maxOrNull(pressures), maxNormalReaction: maxOrNull(normals), maxTangentialReaction: maxOrNull(tangentials),
      accumulatedFrictionDissipation: cumulativeDissipation.get(pair.id) as number,
      failed: issues.length > 0, issues, history,
    };
  });
  const affectedContactPairs = pairReports.filter(pair => pair.failed).map(pair => pair.id);

  // Inclined-plane studies.
  const planeReports: InclinedPlaneStudyReport[] = planeStudies.map(study => {
    const g = study.gravity;
    const mu = study.frictionCoefficient;
    let slipThresholdDegrees: number | null;
    let thresholdNote: string;
    if (study.kind === "frictional") {
      const k = (study.cohesion * study.interfaceArea) / (study.massKg * g);
      if (k >= 1) {
        slipThresholdDegrees = null;
        thresholdNote = "Cohesion is large enough that no Coulomb slip threshold exists in 0..90 deg.";
      } else {
        const muValue = mu as number;
        slipThresholdDegrees = (Math.atan(muValue) + Math.asin(k / Math.sqrt(1 + muValue * muValue))) * (180 / Math.PI);
        thresholdNote = `Coulomb slip threshold theta_c = atan(mu) + asin((c*A)/(m*g*sqrt(1+mu^2))) = ${slipThresholdDegrees} deg.`;
      }
    } else if (study.kind === "frictionless") {
      slipThresholdDegrees = 0;
      thresholdNote = "Frictionless interface has zero tangential resistance; slip threshold is 0 deg.";
    } else {
      slipThresholdDegrees = null;
      thresholdNote = "Tied interface remains bonded; no Coulomb slip threshold applies.";
    }
    const levelReports: InclinedPlaneLevelReport[] = study.levels.map(level => {
      const obsReports: InclinedPlaneObservationReport[] = level.observations.map(obs => {
        const theta = obs.angleDegrees * Math.PI / 180;
        const drivingTangentialForce = study.massKg * g * Math.sin(theta);
        const expectedNormalReaction = study.massKg * g * Math.cos(theta);
        const coulombLimit: number | null = study.kind === "tied"
          ? null
          : study.kind === "frictionless"
            ? 0
            : (mu as number) * expectedNormalReaction + study.cohesion * study.interfaceArea;
        let thresholdRegion: ThresholdRegion;
        if (study.kind === "tied") thresholdRegion = "bonded";
        else {
          const limitValue = coulombLimit as number;
          const diff = drivingTangentialForce - limitValue;
          if (Math.abs(diff) <= absoluteTolerance + relativeFraction * Math.max(Math.abs(drivingTangentialForce), Math.abs(limitValue), 1e-12)) {
            thresholdRegion = "at-threshold";
          } else {
            thresholdRegion = diff > 0 ? "above-threshold" : "below-threshold";
          }
        }
        const issues: string[] = [];
        let reactionMode: ContactReactionMode;
        let expectedTangentialReaction: number;
        if (study.kind === "tied") {
          reactionMode = "bond";
          expectedTangentialReaction = drivingTangentialForce;
          if (obs.state !== "tied") issues.push(`At ${obs.angleDegrees} deg, tied interface "${study.id}" requires state "tied" but recorded "${obs.state}".`);
        } else if (obs.state === "open") {
          reactionMode = "open-zero";
          expectedTangentialReaction = 0;
          issues.push(`At ${obs.angleDegrees} deg, observed state "open" is not valid for a block resting on the inclined plane.`);
        } else if (study.kind === "frictionless") {
          reactionMode = "frictionless-zero";
          expectedTangentialReaction = 0;
          if (obs.state === "tied") issues.push(`At ${obs.angleDegrees} deg, frictionless interface "${study.id}" cannot record state "tied".`);
          if (obs.state === "stick" && thresholdRegion === "above-threshold") {
            issues.push(`At ${obs.angleDegrees} deg, frictionless interface "${study.id}" cannot stick above the Coulomb slip threshold.`);
          }
        } else {
          if (obs.state === "tied") {
            reactionMode = "stick-driving";
            expectedTangentialReaction = drivingTangentialForce;
            issues.push(`At ${obs.angleDegrees} deg, frictional interface "${study.id}" cannot record state "tied".`);
          } else if (obs.state === "stick") {
            reactionMode = "stick-driving";
            expectedTangentialReaction = drivingTangentialForce;
            if (thresholdRegion === "above-threshold") {
              issues.push(`At ${obs.angleDegrees} deg, stick recorded above the Coulomb slip threshold (driving ${drivingTangentialForce} > limit ${coulombLimit}).`);
            }
          } else {
            reactionMode = "slip-limit";
            expectedTangentialReaction = coulombLimit as number;
            if (thresholdRegion === "below-threshold") {
              issues.push(`At ${obs.angleDegrees} deg, slip recorded below the Coulomb slip threshold (driving ${drivingTangentialForce} < limit ${coulombLimit}).`);
            }
          }
        }
        const normalReactionError = obs.normalReaction - expectedNormalReaction;
        const tangentialReactionError = obs.tangentialReaction - expectedTangentialReaction;
        const normalWithinTolerance = within(obs.normalReaction, expectedNormalReaction, 0);
        const tangentialWithinTolerance = within(obs.tangentialReaction, expectedTangentialReaction, 0);
        if (!normalWithinTolerance) {
          issues.push(`At ${obs.angleDegrees} deg, normal reaction ${obs.normalReaction} differs from m*g*cos(angle) = ${expectedNormalReaction}.`);
        }
        if (!tangentialWithinTolerance) {
          issues.push(`At ${obs.angleDegrees} deg, tangential reaction ${obs.tangentialReaction} differs from expected ${reactionMode} reaction ${expectedTangentialReaction}.`);
        }
        let pressureResidual: number | null = null;
        let pressureWithinTolerance: boolean | null = null;
        if (obs.contactPressure !== null) {
          const pressureForce = obs.contactPressure * study.interfaceArea;
          pressureResidual = obs.normalReaction - pressureForce;
          pressureWithinTolerance = within(obs.normalReaction, pressureForce, 0);
          if (!pressureWithinTolerance) {
            issues.push(`At ${obs.angleDegrees} deg, normal reaction ${obs.normalReaction} differs from contactPressure * area = ${pressureForce}.`);
          }
        }
        if (obs.penetration !== null && obs.penetration < -absoluteTolerance) {
          issues.push(`Negative penetration ${obs.penetration} at ${obs.angleDegrees} deg.`);
        }
        if (obs.frictionDissipationIncrement !== null) {
          if (obs.frictionDissipationIncrement < -absoluteTolerance) {
            issues.push(`Negative frictional dissipation increment ${obs.frictionDissipationIncrement} at ${obs.angleDegrees} deg.`);
          }
          if (study.kind !== "frictional" && !within(obs.frictionDissipationIncrement, 0, 0)) {
            issues.push(`Non-frictional interface "${study.id}" recorded frictional dissipation ${obs.frictionDissipationIncrement} at ${obs.angleDegrees} deg.`);
          }
          if (study.kind === "frictional" && obs.state === "stick" && !within(obs.frictionDissipationIncrement, 0, 0)) {
            issues.push(`Frictional dissipation ${obs.frictionDissipationIncrement} recorded while sticking at ${obs.angleDegrees} deg.`);
          }
        }
        return {
          angleDegrees: obs.angleDegrees, thresholdRegion, drivingTangentialForce, expectedNormalReaction, coulombLimit,
          recordedState: obs.state, recordedNormalReaction: obs.normalReaction, recordedTangentialReaction: obs.tangentialReaction,
          reactionMode, expectedTangentialReaction, normalReactionError, tangentialReactionError,
          normalWithinTolerance, tangentialWithinTolerance,
          contactPressure: obs.contactPressure, pressureResidual, pressureWithinTolerance,
          penetration: obs.penetration, frictionDissipationIncrement: obs.frictionDissipationIncrement, issues,
        };
      });
      const levelIssues: string[] = [];
      for (const obs of obsReports) for (const issue of obs.issues) levelIssues.push(`Level "${level.id}": ${issue}`);
      const maxNormalReactionError = Math.max(0, ...obsReports.map(obs => Math.abs(obs.normalReactionError)));
      const maxTangentialReactionError = Math.max(0, ...obsReports.map(obs => Math.abs(obs.tangentialReactionError)));
      const unexpectedStateObservations = obsReports.filter(obs => obs.issues.some(issue => issue.includes("state") || issue.includes("cannot stick") || issue.includes("stick recorded") || issue.includes("slip recorded"))).length;
      return {
        id: level.id, interfaceElements: level.interfaceElements, passed: levelIssues.length === 0,
        maxNormalReactionError, maxTangentialReactionError, unexpectedStateObservations,
        observations: obsReports, issues: levelIssues,
      };
    });
    const refinementSteps: InclinedPlaneRefinementStep[] = [];
    for (let index = 0; index + 1 < levelReports.length; index++) {
      const coarse = levelReports[index];
      const fine = levelReports[index + 1];
      let maxNormalReactionChange = 0;
      let maxTangentialReactionChange = 0;
      let stateChanges = 0;
      let changesWithinTolerance = true;
      for (let obsIndex = 0; obsIndex < coarse.observations.length; obsIndex++) {
        const a = coarse.observations[obsIndex];
        const b = fine.observations[obsIndex];
        maxNormalReactionChange = Math.max(maxNormalReactionChange, Math.abs(a.recordedNormalReaction - b.recordedNormalReaction));
        maxTangentialReactionChange = Math.max(maxTangentialReactionChange, Math.abs(a.recordedTangentialReaction - b.recordedTangentialReaction));
        if (a.recordedState !== b.recordedState) stateChanges++;
        if (!within(a.recordedNormalReaction, b.recordedNormalReaction, 0) || !within(a.recordedTangentialReaction, b.recordedTangentialReaction, 0)) {
          changesWithinTolerance = false;
        }
      }
      refinementSteps.push({
        fromLevelId: coarse.id, toLevelId: fine.id,
        interfaceElementsFrom: coarse.interfaceElements, interfaceElementsTo: fine.interfaceElements,
        refinementFactor: fine.interfaceElements / coarse.interfaceElements,
        maxNormalReactionChange, maxTangentialReactionChange, stateChanges, changesWithinTolerance,
        normalErrorReduced: fine.maxNormalReactionError <= coarse.maxNormalReactionError,
        tangentialErrorReduced: fine.maxTangentialReactionError <= coarse.maxTangentialReactionError,
      });
    }
    const converged = levelReports.length < 2 ? null : refinementSteps.every(step => step.changesWithinTolerance);
    const studyIssues: string[] = [];
    if (levelReports.length < 2) studyIssues.push("At least two interface refinement levels are required to compare convergence.");
    for (const level of levelReports) studyIssues.push(...level.issues);
    for (const step of refinementSteps) {
      if (!step.changesWithinTolerance) {
        studyIssues.push(`Interface refinement between levels "${step.fromLevelId}" and "${step.toLevelId}" changes beyond tolerance (max normal delta ${step.maxNormalReactionChange}, max tangential delta ${step.maxTangentialReactionChange}).`);
      }
    }
    const passed = levelReports.length >= 2 && levelReports.every(level => level.passed) && converged === true && studyIssues.length === 0;
    for (const issue of studyIssues) blockers.push(`Inclined plane "${study.id}": ${issue}`);
    return {
      id: study.id, kind: study.kind, frictionCoefficient: study.frictionCoefficient, cohesion: study.cohesion,
      massKg: study.massKg, gravity: study.gravity, interfaceArea: study.interfaceArea,
      slipThresholdDegrees, thresholdNote, levels: levelReports, refinementSteps, converged, passed, issues: studyIssues,
    };
  });

  const summary = {
    interfaces: interfaces.length,
    tiedInterfaces: interfaces.filter(iface => iface.kind === "tied").length,
    frictionlessInterfaces: interfaces.filter(iface => iface.kind === "frictionless").length,
    frictionalInterfaces: interfaces.filter(iface => iface.kind === "frictional").length,
    contactPairs: pairs.length,
    loadSteps: stepReports.length,
    observations: totalObservationCount,
    balancedSteps: stepReports.filter(step => step.balanced).length,
    unbalancedSteps: stepReports.filter(step => !step.balanced).length,
    totalFrictionDissipation,
    affectedContactPairs: affectedContactPairs.length,
    inclinedStudies: planeReports.length,
    inclinedLevels: planeReports.reduce((sum, study) => sum + study.levels.length, 0),
    inclinedObservations: planeReports.reduce((sum, study) => sum + study.levels.reduce((inner, level) => inner + level.observations.length, 0), 0),
    inclinedPassedStudies: planeReports.filter(study => study.passed).length,
    inclinedFailedStudies: planeReports.filter(study => !study.passed).length,
    convergedStudies: planeReports.filter(study => study.converged === true).length,
    blockerCount: blockers.length,
  };
  const status: ContactVerificationReport["status"] = blockers.length === 0 ? "verified" : "gaps";

  const findings: string[] = [];
  findings.push(`Contact, friction and joint verification: ${summary.interfaces} interface(s) (${summary.tiedInterfaces} tied, ${summary.frictionlessInterfaces} frictionless, ${summary.frictionalInterfaces} frictional), ${summary.contactPairs} contact pair(s), ${summary.loadSteps} load step(s) (${summary.balancedSteps} balanced, ${summary.unbalancedSteps} unbalanced), ${summary.observations} observation(s), total frictional dissipation ${summary.totalFrictionDissipation}, affected contact pairs [${affectedContactPairs.join(", ")}], ${summary.inclinedStudies} inclined-plane study(ies) (${summary.inclinedLevels} refinement level(s), ${summary.inclinedPassedStudies} passed, ${summary.convergedStudies} converged), blockers ${summary.blockerCount}, status ${status}.`);
  for (const iface of interfaces) {
    findings.push(`Interface "${iface.id}": kind ${iface.kind}, frictionCoefficient=${iface.frictionCoefficient ?? "n/a"}, cohesion=${iface.cohesion ?? "n/a"}.`);
  }
  for (const pair of pairReports) {
    findings.push(`Contact pair "${pair.id}" (interface "${pair.interfaceId}", ${pair.kind}, area ${pair.area}, initialGap ${pair.initialGap}): ${pair.observedSteps} step(s), states [${pair.statesObserved.join(", ")}] (stick=${pair.stickSteps}, slip=${pair.slipSteps}, open=${pair.openSteps}, tied=${pair.tiedSteps}), maxPenetration=${pair.maxPenetration ?? "n/a"}, finalPenetration=${pair.finalPenetration ?? "n/a"}, finalNetGap=${pair.finalNetGap ?? "n/a"}, maxContactPressure=${pair.maxContactPressure ?? "n/a"}, maxNormalReaction=${pair.maxNormalReaction ?? "n/a"}, maxTangentialReaction=${pair.maxTangentialReaction ?? "n/a"}, accumulatedFrictionDissipation=${pair.accumulatedFrictionDissipation}, failed=${pair.failed}.${pair.issues.length > 0 ? ` Issues: ${pair.issues.join(" ")}` : ""}`);
    for (const row of pair.history) {
      if (row.issues.length === 0) continue;
      findings.push(`Contact history "${pair.id}" step "${row.stepId}" (loadFactor ${row.loadFactor}): penetration=${row.penetration}, netGap=${row.netGap}, pressure=${row.contactPressure}, normal=${row.normalReaction}, tangential=${row.tangentialReaction}, state=${row.state}, coulombLimit=${row.coulombLimit ?? "n/a"}, tangentialUtilization=${row.tangentialUtilization ?? "n/a"}, dissipationIncrement=${row.frictionDissipationIncrement}, cumulativeDissipation=${row.cumulativeFrictionDissipation}; issues: ${row.issues.join(" ")}`);
    }
  }
  for (const step of stepReports) {
    findings.push(`Load step "${step.id}"${step.label !== null ? ` (${step.label})` : ""} loadFactor=${step.loadFactor}: applied normal=${step.appliedNormalLoad} tangential=${step.appliedTangentialLoad}; summed reactions normal=${step.sumNormalReaction} tangential=${step.sumTangentialReaction}; residuals normal=${step.normalResidual}, tangential=${step.tangentialResidual}; relative errors normal=${step.normalRelativeErrorPercent ?? "n/a"}%, tangential=${step.tangentialRelativeErrorPercent ?? "n/a"}%; normalWithinTolerance=${step.normalWithinTolerance}, tangentialWithinTolerance=${step.tangentialWithinTolerance}, balanced=${step.balanced}; observed pairs [${step.observedPairIds.join(", ")}], unobserved pairs [${step.unobservedPairIds.join(", ")}].${step.issues.length > 0 ? ` Issues: ${step.issues.join(" ")}` : ""}`);
  }
  for (const study of planeReports) {
    findings.push(`Inclined plane study "${study.id}" (${study.kind}, frictionCoefficient=${study.frictionCoefficient ?? "n/a"}, cohesion=${study.cohesion}, massKg=${study.massKg}, gravity=${study.gravity}, area=${study.interfaceArea}): slipThresholdDegrees=${study.slipThresholdDegrees ?? "none"}, note "${study.thresholdNote}", levels=${study.levels.length}, refinementSteps=${study.refinementSteps.length}, converged=${study.converged ?? "n/a"}, passed=${study.passed}.${study.issues.length > 0 ? ` Issues: ${study.issues.join(" ")}` : ""}`);
    for (const level of study.levels) {
      findings.push(`Inclined level "${level.id}" interfaceElements=${level.interfaceElements}: passed=${level.passed}, maxNormalReactionError=${level.maxNormalReactionError}, maxTangentialReactionError=${level.maxTangentialReactionError}, unexpectedStateObservations=${level.unexpectedStateObservations}, observations=${level.observations.length}.`);
      for (const obs of level.observations) {
        if (obs.issues.length === 0) continue;
        findings.push(`Inclined observation level "${level.id}" angle ${obs.angleDegrees} deg: thresholdRegion=${obs.thresholdRegion}, driving=${obs.drivingTangentialForce}, expectedNormal=${obs.expectedNormalReaction}, coulombLimit=${obs.coulombLimit ?? "n/a"}, state=${obs.recordedState}, mode=${obs.reactionMode}, expectedTangential=${obs.expectedTangentialReaction}, normalError=${obs.normalReactionError}, tangentialError=${obs.tangentialReactionError}; issues: ${obs.issues.join(" ")}`);
      }
    }
    for (const step of study.refinementSteps) {
      findings.push(`Inclined refinement "${study.id}" level "${step.fromLevelId}" (${step.interfaceElementsFrom} elements) -> "${step.toLevelId}" (${step.interfaceElementsTo} elements, factor ${step.refinementFactor}): maxNormalReactionChange=${step.maxNormalReactionChange}, maxTangentialReactionChange=${step.maxTangentialReactionChange}, stateChanges=${step.stateChanges}, changesWithinTolerance=${step.changesWithinTolerance}, normalErrorReduced=${step.normalErrorReduced}, tangentialErrorReduced=${step.tangentialErrorReduced}.`);
    }
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only verification: no solver, contact kernel, mesh refinement, solver export, file or archive was run, modified or written; every reaction, gap, pressure, state and dissipation value is supplied by the caller and checked against equilibrium/Coulomb relations (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1, tolerance, interfaces: interfaces.map(iface => ({ ...iface })), contactPairs: pairReports,
    loadSteps: stepReports, affectedContactPairs, inclinedPlaneStudies: planeReports, summary, status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `tolerance defaults to {absolute:1e-6, relativePercent:0}; when supplied at least one of absolute/relativePercent is required (both non-negative). close(a,b,scaleRef) means |a-b| <= absolute + (relativePercent/100)*max(|a|,|b|,|scaleRef|,1e-12). interfaces (1-50 unique ids) are tied, frictionless or frictional; frictional requires frictionCoefficient >= 0 and optional cohesion >= 0 (default 0); tied/frictionless forbid frictionCoefficient/cohesion. contactPairs (1-200 unique ids) reference an interface with area > 0 and initialGap >= 0. loadSteps (1-500 unique ids default step-N) carry non-negative loadFactor, appliedNormalLoad and appliedTangentialLoad and 1-500 observations (unique pair per step) with penetration, contactPressure, normalReaction, tangentialReaction, state tied|stick|slip|open and frictionDissipationIncrement. Per observation: netGap = initialGap - penetration; negative penetration/pressure/reactions/dissipation below -absolute are issues; normal reaction must equal contactPressure * area within close(); state open requires contactPressure, normalReaction, tangentialReaction and dissipation all close to zero; tied requires state tied and dissipation close to zero; frictionless forbids state tied, requires tangentialReaction close to 0 (scaleRef |normalReaction|) and dissipation close to zero; frictional forbids state tied, limit = frictionCoefficient*normalReaction + cohesion*area, stick requires |tangentialReaction| <= limit within close() and dissipation close to zero, slip requires |tangentialReaction| within tolerance of limit (below and above limit are separate issues), tangentialUtilization = |tangentialReaction|/limit when limit > 0 else null and coulombLimit null for tied/0 for frictionless/bound for frictional. Per pair: cumulative friction dissipation sums increments in step order; history rows track initial gap-derived netGap, penetration, pressure, reactions, state, limit, utilization, pressure residual and issues; pair.failed when any issue; affectedContactPairs lists failed pair ids. Per step: normalResidual = sum normalReaction - appliedNormalLoad, tangentialResidual = sum tangentialReaction - appliedTangentialLoad, relative error percent = residual/max(|sum|,|applied|)*100 (0 if both zero, null if scale <= 1e-12 with nonzero residual); step balanced when both residuals close; balance issues name residual/sum/applied. inclinedPlaneStudies (<=20, unique ids default plane-N) accept kind (same friction rules), massKg > 0, gravity > 0 default 9.80665, interfaceArea > 0, levels 1-10 (unique ids default level-N, distinct positive interfaceElements) sharing one angle set (angles in [0,90], unique per level). For angle theta: driving = m*g*sin(theta), expectedNormal = m*g*cos(theta); frictional coulombLimit = mu*expectedNormal + cohesion*area (frictionless 0, tied null); thresholdRegion is bonded for tied, else at-threshold when |driving-limit| is within tolerance, above-threshold when driving > limit, below otherwise. Slip threshold angle for frictional is atan(mu)+asin(k/sqrt(1+mu^2)) degrees with k=(cohesion*area)/(m*g), or null with a note when k>=1; frictionless is 0 deg; tied is null. Expected reactions: tied mode bond expected tangential=driving and state tied required; frictionless mode frictionless-zero expected tangential=0, state tied forbidden, stick above threshold forbidden, open invalid; frictional mode stick-driving expected tangential=driving (state stick above threshold forbidden), mode slip-limit expected tangential=limit (state slip below threshold forbidden), state tied and open invalid. Normal reaction must match expectedNormal within close(); tangential reaction matches expectedTangential within close(); optional contactPressure must satisfy contactPressure*area close to recorded normalReaction; optional penetration negative and dissipation negative are issues, non-frictional positive dissipation is an issue, frictional stick positive dissipation is an issue. Levels sort ascending interfaceElements and observations ascending angle. Refinement compares consecutive levels per angle: maxNormalReactionChange, maxTangentialReactionChange, stateChanges, changesWithinTolerance (both reactions close at every angle), normalErrorReduced/tangentialErrorReduced (max error of fine <= coarse). converged is null for one level (and an issue requires at least two levels), otherwise all steps changesWithinTolerance; a non-converged step adds an issue naming max deltas. Study passed requires >=2 levels, every level passed (no observation issues) and converged true; every study issue (and pair/step issue) is a blocker with prefix naming pair/step/inclined plane/level. status verified only when blockers is empty. Nothing is solved, meshed, refined or written.`,
    assumptions: [
      "Interface kinds/coefficients/cohesion, contact pairs (area, initial gap), load steps and per-step observations (penetration, contact pressure, reactions, state, dissipation increment) and inclined-plane refinement observations are explicit caller-supplied records; the tool runs no Kratos/solver/contact kernel, creates no refined mesh, reads/writes no files and performs no contact analysis itself.",
      "Reactions are treated as non-negative magnitudes in the directions of the applied normal and tangential loads; equilibrium is checked as sum(normalReaction) = appliedNormalLoad and sum(tangentialReaction) = appliedTangentialLoad within the declared tolerance, and contact pressure times pair area must agree with normal reaction. No stress sign convention, orientation transform or local frame rotation is modeled beyond supplied magnitudes.",
      "Initial gap is a pair constant and netGap = initialGap - penetration is reported as a simple monotonically sensitive tracking quantity; penetration is declared non-negative physically (negative below tolerance is flagged), but no contact kinematics, mesh motion, finite-sliding geometry or penetration-pressure constitutive law is solved.",
      "Coulomb friction uses limit = frictionCoefficient * normalReaction + cohesion * area with signed normal not clipped; stick allows |tangentialReaction| <= limit and slip requires |tangentialReaction| approximately equal to limit with dissipation allowed, while tied forbids slip/slip state dissipation and frictionless forbids tangential reaction/dissipation. State changes, elastic pre-sliding, rate/state friction, wear, thermal effects and dynamic friction coefficients are not modeled.",
      "Dissipation increments are declared energy-like values summed in step order per pair; the tool checks sign and zero/non-zero expectations (zero for tied/frictionless/sticking/negative always flagged, positive allowed for slipping frictional) but does not derive dissipation from tangential traction times slip distance or enforce a non-decreasing non-negative cumulative beyond flagging negative increments.",
      "Inclined-plane studies assume a rigid block of mass massKg under uniform gravity on a plane inclined by angleDegrees, with normal reaction m*g*cos(angle), driving tangential force m*g*sin(angle), cohesion acting over the declared interfaceArea, and static Coulomb threshold atan(mu)+asin((c*A)/(m*g*sqrt(1+mu^2))) when that argument is below 1; dynamics, acceleration after slip, inertia, block rotation, second-order interface effects and finite element refinement behavior are not solved.",
      "Refinement levels share the exact same angle set and are ordered only by interfaceElements ascending; convergence compares declared normal/tangential reactions between successive levels using the reaction tolerance, while error reduction flags compare maximum analytical reaction errors but do not prove mesh convergence or asymptotic error order.",
      "Tolerance applies to every closeness/exceedance test with absolute floor 1e-6 default and zero relative tolerance default unless overridden; default relative tolerance can be changed by callers, so pass/fail outcomes depend on the explicit supplied tolerance.",
    ],
    exclusions: [
      "No finite element or contact solver run, mesh refinement, interface element generation, contact pair discovery, friction law integration, Newton iteration, time stepping or load application occurs; all histories and inclined-plane observations are supplied data.",
      "No contact pressure distribution, gap field, multi-point pair averaging, stress/strain recovery, resultant integration over interface facets, joint fastener mechanics or tied-constraint multiplies beyond scalar pair records are computed.",
      "No Coulomb dynamic law, kinetic/static friction transition, regularization, penalty stiffness, contact stabilization, adhesion/cohesion physics beyond the constant cohesion*area term in threshold/limit checks, or temperature/rate dependence is modeled.",
      "No inclined-plane dynamics, block sliding distance, acceleration, energy balance across motion, post-slip equilibrium or geometry of the wedge/plane is solved; the analytical comparison is a quasi-static threshold/reaction check only.",
      "No interface refinement error estimation, convergence order, Richardson extrapolation, mesh sensitivity metadata or automatic meshing is performed; repeated levels are compared only for reaction changes and error-reduction flags across declared angles.",
      "No file or report artifact is read, generated, exported or written by this tool; findings, blockers and JSON report are return values only.",
    ],
  };
}

const stateSchema = { type: "string", enum: ["tied", "stick", "slip", "open"] };

export function contactVerificationTool(): AppTool {
  return {
    name: "app__run_contact_verification",
    description:
      "Read-only contact, friction and joint verification over explicit records. Tracks initial gap, penetration, contact pressure, stick/slip state, resultant reactions and accumulated frictional dissipation across load steps; checks normal/tangential force balance errors; validates tied (bonded), frictionless (zero tangential reaction/dissipation) and frictional (Coulomb stick/slip threshold) interface behavior; and checks an inclined-plane Coulomb block around the slip threshold across repeated interface refinement levels. Never runs a solver, meshes, refines or writes files.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["interfaces", "contactPairs", "loadSteps"],
      properties: {
        tolerance: {
          type: "object", additionalProperties: false,
          properties: { absolute: { type: "number", minimum: 0 }, relativePercent: { type: "number", minimum: 0 } },
        },
        interfaces: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["id", "kind"],
            properties: {
              id: { type: "string", minLength: 1 }, kind: { type: "string", enum: ["tied", "frictionless", "frictional"] },
              frictionCoefficient: { type: "number", minimum: 0 }, cohesion: { type: "number", minimum: 0 },
            },
          },
        },
        contactPairs: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "interfaceId", "area", "initialGap"],
            properties: {
              id: { type: "string", minLength: 1 }, interfaceId: { type: "string", minLength: 1 },
              area: { type: "number", exclusiveMinimum: 0 }, initialGap: { type: "number", minimum: 0 },
            },
          },
        },
        loadSteps: {
          type: "array", minItems: 1, maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["loadFactor", "appliedNormalLoad", "appliedTangentialLoad", "observations"],
            properties: {
              id: { type: "string", minLength: 1 }, label: { type: "string", minLength: 1 },
              loadFactor: { type: "number", minimum: 0 },
              appliedNormalLoad: { type: "number", minimum: 0 }, appliedTangentialLoad: { type: "number", minimum: 0 },
              observations: {
                type: "array", minItems: 1, maxItems: 500,
                items: {
                  type: "object", additionalProperties: false, required: ["pairId", "penetration", "contactPressure", "normalReaction", "tangentialReaction", "state", "frictionDissipationIncrement"],
                  properties: {
                    pairId: { type: "string", minLength: 1 }, penetration: { type: "number" }, contactPressure: { type: "number" },
                    normalReaction: { type: "number" }, tangentialReaction: { type: "number" }, state: stateSchema,
                    frictionDissipationIncrement: { type: "number" },
                  },
                },
              },
            },
          },
        },
        inclinedPlaneStudies: {
          type: "array", maxItems: 20,
          items: {
            type: "object", additionalProperties: false, required: ["kind", "massKg", "interfaceArea", "levels"],
            properties: {
              id: { type: "string", minLength: 1 }, kind: { type: "string", enum: ["tied", "frictionless", "frictional"] },
              frictionCoefficient: { type: "number", minimum: 0 }, cohesion: { type: "number", minimum: 0 },
              massKg: { type: "number", exclusiveMinimum: 0 }, gravity: { type: "number", exclusiveMinimum: 0 },
              interfaceArea: { type: "number", exclusiveMinimum: 0 },
              levels: {
                type: "array", minItems: 1, maxItems: 10,
                items: {
                  type: "object", additionalProperties: false, required: ["interfaceElements", "observations"],
                  properties: {
                    id: { type: "string", minLength: 1 }, interfaceElements: { type: "integer", minimum: 1 },
                    observations: {
                      type: "array", minItems: 1, maxItems: 100,
                      items: {
                        type: "object", additionalProperties: false, required: ["angleDegrees", "state", "normalReaction", "tangentialReaction"],
                        properties: {
                          angleDegrees: { type: "number", minimum: 0, maximum: 90 }, state: stateSchema,
                          normalReaction: { type: "number" }, tangentialReaction: { type: "number" },
                          contactPressure: { type: "number" }, penetration: { type: "number" },
                          frictionDissipationIncrement: { type: "number" },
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
    invoke: async (args) => evaluateContactVerification(args as unknown as ContactVerificationOptions),
  };
}
