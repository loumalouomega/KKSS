/**
 * Claim and contradictory-evidence audit over explicit records (pure,
 * Electron-free).
 *
 * Links claims to supporting, conflicting and inconclusive observations, each
 * with a result, validity range/unit and source passage/run. Proposed links
 * require review: only accepted links count, pending links are listed with
 * review-required reasons and rejected links are excluded. For conflicting
 * pairs, both results are always shown and validity ranges are converted to a
 * common unit/quantity when possible; disagreements outside a shared validity
 * range are explicitly identified rather than averaged or discarded. Material
 * curve revisions flag obsolete-curve dependencies and answer which claims
 * depend on a named curve. Nothing is inferred or written.
 */
import type { AppTool } from "../chat/appTools";

export interface ClaimInput { id: string; statement: string; }
export interface MaterialCurveInput {
  id: string; revision: string; currentRevision?: string; obsolete?: boolean; supersededBy?: string;
}
export interface ClaimObservationInput {
  id: string;
  kind: "experiment" | "simulation" | "literature" | "calculation";
  result: { value: number; unit?: string; description?: string };
  validity: { quantity: string; min: number; max: number; unit: string };
  source: { kind: "passage" | "run"; reference: string };
  materialCurveId?: string;
}
export interface ClaimLinkInput {
  id?: string;
  claimId: string;
  observationId: string;
  stance: "supporting" | "conflicting" | "inconclusive";
  review?: { decision: "accepted" | "rejected" | "pending"; reviewer?: string; reason?: string };
}
export interface ClaimEvidenceOptions {
  claims: ClaimInput[];
  observations: ClaimObservationInput[];
  materialCurves?: MaterialCurveInput[];
  links?: ClaimLinkInput[];
  queryObsoleteMaterialCurveId?: string;
  rangeTolerance?: number;
}

interface ParsedCurve {
  id: string; revision: string; currentRevision: string | null; obsolete: boolean;
  supersededBy: string | null; isObsolete: boolean; reason: string | null;
}
interface ParsedObservation {
  id: string; kind: ClaimObservationInput["kind"];
  result: { value: number; unit: string | null; description: string | null };
  validity: { quantity: string; min: number; max: number; unit: string };
  source: { kind: "passage" | "run"; reference: string };
  materialCurveId: string | null;
}
interface ParsedLink {
  id: string; claimId: string; observationId: string;
  stance: "supporting" | "conflicting" | "inconclusive";
  decision: "accepted" | "rejected" | "pending"; reviewer: string | null; reviewReason: string | null;
}
interface ObservationSummary {
  observationId: string;
  stance: "supporting" | "conflicting" | "inconclusive";
  kind: ClaimObservationInput["kind"];
  result: { value: number; unit: string | null; description: string | null };
  validity: { quantity: string; min: number; max: number; unit: string };
  source: { kind: "passage" | "run"; reference: string };
  materialCurveId: string | null;
}
interface Disagreement {
  supportingObservationId: string;
  conflictingObservationId: string;
  supportingResult: { value: number; unit: string | null; description: string | null; source: { kind: "passage" | "run"; reference: string } };
  conflictingResult: { value: number; unit: string | null; description: string | null; source: { kind: "passage" | "run"; reference: string } };
  supportingValidity: { quantity: string; min: number; max: number; unit: string };
  conflictingValidity: { quantity: string; min: number; max: number; unit: string };
  sharedValidity: {
    available: boolean;
    reason?: string;
    quantity: string | null;
    unit: string | null;
    supportingRangeConverted: { min: number; max: number } | null;
    conflictingRangeConverted: { min: number; max: number } | null;
    overlap: { min: number; max: number } | null;
    overlapExists: boolean | null;
    outsideSharedRange: boolean | null;
    interpretation: string;
  };
}
export interface ClaimEvidenceReport {
  version: 1;
  materialCurves: ParsedCurve[];
  observations: Array<ParsedObservation & { obsoleteMaterialCurve: { id: string; reason: string } | null }>;
  links: Array<ParsedLink & { accepted: boolean; requiresReview: boolean; reviewStatus: "accepted" | "rejected" | "awaiting-review" }>;
  pendingReviewLinks: Array<{ linkId: string; claimId: string; observationId: string; stance: string; requiresReview: true; reason: string }>;
  claims: Array<{
    id: string;
    statement: string;
    status: "supported" | "contradicted" | "conflicting-evidence" | "inconclusive" | "awaiting-review" | "no-evidence";
    assessmentReason: string;
    acceptedCounts: { supporting: number; conflicting: number; inconclusive: number };
    pendingLinkIds: string[];
    rejectedLinkIds: string[];
    pendingReview: boolean;
    competingEvidence: { supporting: ObservationSummary[]; conflicting: ObservationSummary[]; inconclusive: ObservationSummary[] };
    disagreements: Disagreement[];
    dependsOnObsoleteCurve: boolean;
    obsoleteCurveDependencies: Array<{ linkId: string; observationId: string; curveId: string; revision: string; currentRevision: string | null; reason: string }>;
  }>;
  obsoleteMaterialCurves: Array<{
    curveId: string; revision: string; currentRevision: string | null; obsolete: boolean; reason: string | null;
    affectedClaimIds: string[]; affectedObservationIds: string[]; pendingLinkIds: string[];
  }>;
  obsoleteCurveQuery: {
    curveId: string; available: boolean; obsolete: boolean; revision: string; currentRevision: string | null;
    reason: string | null; affectedClaimIds: string[]; affectedObservationIds: string[];
  } | null;
  review: {
    required: boolean; acceptedLinks: number; pendingLinks: number; rejectedLinks: number; pendingLinkIds: string[];
  };
  summary: {
    claimCount: number; observationCount: number; linkCount: number;
    statusCounts: { supported: number; contradicted: number; "conflicting-evidence": number; inconclusive: number; "awaiting-review": number; "no-evidence": number };
    conflictingClaimIds: string[]; obsoleteCurveDependentClaimIds: string[];
  };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const UNITS: Record<string, { dimension: string; factor: number }> = {
  "1": { dimension: "dimensionless", factor: 1 }, dimensionless: { dimension: "dimensionless", factor: 1 }, "-": { dimension: "dimensionless", factor: 1 },
  Pa: { dimension: "pressure", factor: 1 }, kPa: { dimension: "pressure", factor: 1e3 }, MPa: { dimension: "pressure", factor: 1e6 },
  "m/s": { dimension: "velocity", factor: 1 }, "mm/s": { dimension: "velocity", factor: 1e-3 },
  m: { dimension: "length", factor: 1 }, cm: { dimension: "length", factor: 1e-2 }, mm: { dimension: "length", factor: 1e-3 },
  N: { dimension: "force", factor: 1 }, kN: { dimension: "force", factor: 1e3 },
};

function parseString(value: unknown, path: string, maxLength = 500): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 500): string | null {
  if (value === undefined || value === null) return null;
  return parseString(value, path, maxLength);
}
function convertRange(min: number, max: number, fromUnit: string, toUnit: string): { factor: number; min: number; max: number } | null {
  if (fromUnit === toUnit) return { factor: 1, min, max };
  const from = UNITS[fromUnit];
  const to = UNITS[toUnit];
  if (!from || !to || from.dimension !== to.dimension) return null;
  const factor = from.factor / to.factor;
  return { factor, min: min * factor, max: max * factor };
}

export function evaluateClaimEvidence(options: ClaimEvidenceOptions): ClaimEvidenceReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Claim-evidence arguments must be an object.");
  const rangeTolerance = options.rangeTolerance === undefined ? 0 : options.rangeTolerance;
  if (!nonNegative(rangeTolerance)) throw new Error("rangeTolerance must be a non-negative finite number.");

  if (!Array.isArray(options.claims) || options.claims.length < 1) throw new Error("claims needs at least one claim.");
  if (options.claims.length > 500) throw new Error("claims is limited to 500 entries.");
  const claimIds = new Set<string>();
  const claims = options.claims.map((raw, index) => {
    const path = `claims[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 100);
    if (claimIds.has(id)) throw new Error(`Duplicate claim id "${id}".`);
    claimIds.add(id);
    return { id, statement: parseString(record.statement, `${path}.statement`, 1000) };
  });

  const rawCurves = options.materialCurves ?? [];
  if (!Array.isArray(rawCurves)) throw new Error("materialCurves must be an array when given.");
  if (rawCurves.length > 200) throw new Error("materialCurves is limited to 200 entries.");
  const curveIds = new Set<string>();
  const curves: ParsedCurve[] = rawCurves.map((raw, index) => {
    const path = `materialCurves[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 120);
    if (curveIds.has(id)) throw new Error(`Duplicate material curve id "${id}".`);
    curveIds.add(id);
    const revision = parseString(record.revision, `${path}.revision`, 120);
    const currentRevision = parseOptionalString(record.currentRevision, `${path}.currentRevision`, 120);
    let markedObsolete = false;
    if (record.obsolete !== undefined) {
      if (typeof record.obsolete !== "boolean") throw new Error(`${path}.obsolete must be a boolean when given.`);
      markedObsolete = record.obsolete;
    }
    const supersededBy = parseOptionalString(record.supersededBy, `${path}.supersededBy`, 160);
    let isObsolete = false;
    let reason: string | null = null;
    if (markedObsolete) {
      isObsolete = true;
      reason = `Material curve "${id}" is marked obsolete.`;
    } else if (currentRevision !== null && currentRevision !== revision) {
      isObsolete = true;
      reason = `Material curve "${id}" revision ${revision} is obsolete (current ${currentRevision}).`;
    } else if (supersededBy !== null) {
      isObsolete = true;
      reason = `Material curve "${id}" revision ${revision} is superseded by ${supersededBy}.`;
    }
    return { id, revision, currentRevision, obsolete: markedObsolete, supersededBy, isObsolete, reason };
  });
  const curveById = new Map(curves.map(curve => [curve.id, curve]));

  if (!Array.isArray(options.observations) || options.observations.length < 1) throw new Error("observations needs at least one entry.");
  if (options.observations.length > 2000) throw new Error("observations is limited to 2000 entries.");
  const observationIds = new Set<string>();
  const observations: ParsedObservation[] = options.observations.map((raw, index) => {
    const path = `observations[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 100);
    if (observationIds.has(id)) throw new Error(`Duplicate observation id "${id}".`);
    observationIds.add(id);
    if (!["experiment", "simulation", "literature", "calculation"].includes(record.kind as string)) throw new Error(`${path}.kind must be experiment, simulation, literature or calculation.`);
    if (!record.result || typeof record.result !== "object" || Array.isArray(record.result)) throw new Error(`${path}.result must be an object.`);
    const r = record.result as unknown as Record<string, unknown>;
    if (!finite(r.value)) throw new Error(`${path}.result.value must be a finite number.`);
    const resultUnit = parseOptionalString(r.unit, `${path}.result.unit`, 60);
    const description = parseOptionalString(r.description, `${path}.result.description`, 500);
    if (!record.validity || typeof record.validity !== "object" || Array.isArray(record.validity)) throw new Error(`${path}.validity must be an object.`);
    const v = record.validity as unknown as Record<string, unknown>;
    const quantity = parseString(v.quantity, `${path}.validity.quantity`, 120);
    if (!finite(v.min) || !finite(v.max) || (v.min as number) > (v.max as number)) throw new Error(`${path}.validity requires finite min <= max.`);
    const validityUnit = parseString(v.unit, `${path}.validity.unit`, 60);
    if (!record.source || typeof record.source !== "object" || Array.isArray(record.source)) throw new Error(`${path}.source must be an object.`);
    const s = record.source as unknown as Record<string, unknown>;
    if (s.kind !== "passage" && s.kind !== "run") throw new Error(`${path}.source.kind must be passage or run.`);
    const reference = parseString(s.reference, `${path}.source.reference`, 400);
    const materialCurveId = parseOptionalString(record.materialCurveId, `${path}.materialCurveId`, 120);
    if (materialCurveId !== null && !curveIds.has(materialCurveId)) throw new Error(`${path}.materialCurveId references unknown material curve "${materialCurveId}".`);
    return {
      id, kind: record.kind as ParsedObservation["kind"],
      result: { value: r.value as number, unit: resultUnit, description },
      validity: { quantity, min: v.min as number, max: v.max as number, unit: validityUnit },
      source: { kind: s.kind as "passage" | "run", reference },
      materialCurveId,
    };
  });
  const observationById = new Map(observations.map(obs => [obs.id, obs]));

  const rawLinks = options.links ?? [];
  if (!Array.isArray(rawLinks)) throw new Error("links must be an array when given.");
  if (rawLinks.length > 5000) throw new Error("links is limited to 5000 entries.");
  const linkIds = new Set<string>();
  const links: ParsedLink[] = rawLinks.map((raw, index) => {
    const path = `links[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseOptionalString(record.id, `${path}.id`, 100) ?? `link-${index + 1}`;
    if (linkIds.has(id)) throw new Error(`Duplicate link id "${id}".`);
    linkIds.add(id);
    const claimId = parseString(record.claimId, `${path}.claimId`, 100);
    if (!claimIds.has(claimId)) throw new Error(`${path}.claimId references unknown claim "${claimId}".`);
    const observationId = parseString(record.observationId, `${path}.observationId`, 100);
    if (!observationIds.has(observationId)) throw new Error(`${path}.observationId references unknown observation "${observationId}".`);
    if (!["supporting", "conflicting", "inconclusive"].includes(record.stance as string)) throw new Error(`${path}.stance must be supporting, conflicting or inconclusive.`);
    let decision: ParsedLink["decision"] = "pending";
    let reviewer: string | null = null;
    let reviewReason: string | null = null;
    if (record.review !== undefined) {
      if (!record.review || typeof record.review !== "object" || Array.isArray(record.review)) throw new Error(`${path}.review must be an object when given.`);
      const rv = record.review as unknown as Record<string, unknown>;
      if (rv.decision !== undefined) {
        if (!["accepted", "rejected", "pending"].includes(rv.decision as string)) throw new Error(`${path}.review.decision must be accepted, rejected or pending.`);
        decision = rv.decision as ParsedLink["decision"];
      }
      reviewer = parseOptionalString(rv.reviewer, `${path}.review.reviewer`, 120);
      reviewReason = parseOptionalString(rv.reason, `${path}.review.reason`, 400);
    }
    return { id, claimId, observationId, stance: record.stance as ParsedLink["stance"], decision, reviewer, reviewReason };
  });

  if (options.queryObsoleteMaterialCurveId !== undefined) {
    const queryId = parseString(options.queryObsoleteMaterialCurveId, "queryObsoleteMaterialCurveId", 120);
    if (!curveIds.has(queryId)) throw new Error(`queryObsoleteMaterialCurveId references unknown material curve "${queryId}".`);
  }

  const linkReports = links.map(link => ({
    ...link, accepted: link.decision === "accepted",
    requiresReview: link.decision === "pending",
    reviewStatus: link.decision === "accepted" ? "accepted" as const : link.decision === "rejected" ? "rejected" as const : "awaiting-review" as const,
  }));
  const pendingLinks = linkReports.filter(link => link.decision === "pending");
  const pendingReviewLinks = pendingLinks.map(link => ({
    linkId: link.id, claimId: link.claimId, observationId: link.observationId, stance: link.stance,
    requiresReview: true as const,
    reason: `Proposed ${link.stance} link from claim "${link.claimId}" to observation "${link.observationId}" requires review before it counts.`,
  }));
  const findings: string[] = [];
  for (const link of pendingReviewLinks) findings.push(link.reason);
  const review = {
    required: pendingLinks.length > 0,
    acceptedLinks: linkReports.filter(link => link.decision === "accepted").length,
    pendingLinks: pendingLinks.length,
    rejectedLinks: linkReports.filter(link => link.decision === "rejected").length,
    pendingLinkIds: pendingLinks.map(link => link.id),
  };

  const summarize = (link: ParsedLink): ObservationSummary => {
    const obs = observationById.get(link.observationId) as ParsedObservation;
    return {
      observationId: obs.id, stance: link.stance, kind: obs.kind, result: obs.result,
      validity: obs.validity, source: obs.source, materialCurveId: obs.materialCurveId,
    };
  };
  const buildDisagreement = (supportingLink: ParsedLink, conflictingLink: ParsedLink): Disagreement => {
    const s = observationById.get(supportingLink.observationId) as ParsedObservation;
    const c = observationById.get(conflictingLink.observationId) as ParsedObservation;
    const base = {
      supportingObservationId: s.id, conflictingObservationId: c.id,
      supportingResult: { ...s.result, source: s.source },
      conflictingResult: { ...c.result, source: c.source },
      supportingValidity: s.validity, conflictingValidity: c.validity,
    };
    if (s.validity.quantity.toLowerCase() !== c.validity.quantity.toLowerCase()) {
      return {
        ...base,
        sharedValidity: {
          available: false,
          reason: `Observations use different validity quantities ("${s.validity.quantity}" vs "${c.validity.quantity}").`,
          quantity: null, unit: null, supportingRangeConverted: null, conflictingRangeConverted: null,
          overlap: null, overlapExists: null, outsideSharedRange: null,
          interpretation: "Show both results; validity ranges use different quantities and cannot be compared directly.",
        },
      };
    }
    const converted = convertRange(c.validity.min, c.validity.max, c.validity.unit, s.validity.unit);
    if (!converted) {
      return {
        ...base,
        sharedValidity: {
          available: false,
          reason: `Validity units "${s.validity.unit}" and "${c.validity.unit}" cannot be converted.`,
          quantity: s.validity.quantity, unit: null, supportingRangeConverted: null, conflictingRangeConverted: null,
          overlap: null, overlapExists: null, outsideSharedRange: null,
          interpretation: "Show both results; validity ranges cannot be compared because their units are incompatible.",
        },
      };
    }
    const supportingRangeConverted = { min: round(s.validity.min), max: round(s.validity.max) };
    const conflictingRangeConverted = { min: round(converted.min), max: round(converted.max) };
    const overlapMin = Math.max(s.validity.min, converted.min);
    const overlapMax = Math.min(s.validity.max, converted.max);
    const scale = Math.max(1, Math.abs(overlapMin), Math.abs(overlapMax), Math.abs(s.validity.min), Math.abs(s.validity.max), Math.abs(converted.min), Math.abs(converted.max));
    const exists = overlapMin <= overlapMax + rangeTolerance * scale;
    const overlap = exists ? { min: round(overlapMin), max: round(overlapMax) } : null;
    const outsideSharedRange = !exists;
    const interpretation = exists
      ? `Both studies overlap on ${s.validity.quantity} [${round(overlapMin)}, ${round(overlapMax)}] ${s.validity.unit} and disagree; compare assumptions, geometry, mesh or data quality before drawing a conclusion.`
      : `No shared ${s.validity.quantity} validity range (supporting [${round(s.validity.min)}, ${round(s.validity.max)}] ${s.validity.unit}, conflicting [${round(converted.min)}, ${round(converted.max)}] ${s.validity.unit}); show both results rather than averaging or discarding one.`;
    return {
      ...base,
      sharedValidity: {
        available: true, quantity: s.validity.quantity, unit: s.validity.unit,
        supportingRangeConverted, conflictingRangeConverted, overlap, overlapExists: exists,
        outsideSharedRange, interpretation,
      },
    };
  };

  const claimReports: ClaimEvidenceReport["claims"] = [];
  for (const claim of claims) {
    const claimAccepted = linkReports.filter(link => link.claimId === claim.id && link.decision === "accepted");
    const claimPending = linkReports.filter(link => link.claimId === claim.id && link.decision === "pending");
    const claimRejected = linkReports.filter(link => link.claimId === claim.id && link.decision === "rejected");
    const supporting = claimAccepted.filter(link => link.stance === "supporting");
    const conflicting = claimAccepted.filter(link => link.stance === "conflicting");
    const inconclusive = claimAccepted.filter(link => link.stance === "inconclusive");
    const acceptedCounts = { supporting: supporting.length, conflicting: conflicting.length, inconclusive: inconclusive.length };
    let status: ClaimEvidenceReport["claims"][number]["status"];
    if (claimAccepted.length === 0) status = claimPending.length > 0 ? "awaiting-review" : "no-evidence";
    else if (supporting.length > 0 && conflicting.length > 0) status = "conflicting-evidence";
    else if (conflicting.length > 0) status = "contradicted";
    else if (supporting.length > 0) status = "supported";
    else status = "inconclusive";
    const assessmentReason = claimAccepted.length === 0
      ? claimPending.length > 0
        ? `No accepted links; ${claimPending.length} pending link(s) require review before assessment.`
        : "No evidence links are supplied for this claim."
      : `Accepted links: ${supporting.length} supporting, ${conflicting.length} conflicting, ${inconclusive.length} inconclusive${claimPending.length > 0 ? `; ${claimPending.length} pending link(s) await review` : ""}.`;
    const disagreements: Disagreement[] = [];
    for (const sLink of supporting) for (const cLink of conflicting) disagreements.push(buildDisagreement(sLink, cLink));
    const obsoleteCurveDependencies: ClaimEvidenceReport["claims"][number]["obsoleteCurveDependencies"] = [];
    for (const link of claimAccepted) {
      const obs = observationById.get(link.observationId) as ParsedObservation;
      if (!obs.materialCurveId) continue;
      const curve = curveById.get(obs.materialCurveId);
      if (curve && curve.isObsolete) {
        obsoleteCurveDependencies.push({
          linkId: link.id, observationId: obs.id, curveId: curve.id,
          revision: curve.revision, currentRevision: curve.currentRevision, reason: curve.reason ?? "Material curve is obsolete.",
        });
      }
    }
    claimReports.push({
      id: claim.id, statement: claim.statement, status, assessmentReason, acceptedCounts,
      pendingLinkIds: claimPending.map(link => link.id), rejectedLinkIds: claimRejected.map(link => link.id),
      pendingReview: claimPending.length > 0,
      competingEvidence: {
        supporting: supporting.map(summarize), conflicting: conflicting.map(summarize), inconclusive: inconclusive.map(summarize),
      },
      disagreements,
      dependsOnObsoleteCurve: obsoleteCurveDependencies.length > 0,
      obsoleteCurveDependencies,
    });
    for (const disagreement of disagreements) {
      const s = disagreement.supportingResult;
      const c = disagreement.conflictingResult;
      findings.push(`Claim "${claim.id}" disagreement: supporting "${disagreement.supportingObservationId}" (${round(s.value)}${s.unit ? ` ${s.unit}` : ""}; ${s.source.kind} "${s.source.reference}") vs conflicting "${disagreement.conflictingObservationId}" (${round(c.value)}${c.unit ? ` ${c.unit}` : ""}; ${c.source.kind} "${c.source.reference}"): ${disagreement.sharedValidity.interpretation}`);
    }
    if (claimPending.length > 0 && claimAccepted.length === 0) {
      findings.push(`Claim "${claim.id}" is awaiting review: ${claimPending.length} pending link(s) (${claimPending.map(link => link.id).join(", ")}); no accepted evidence counts yet.`);
    }
    if (obsoleteCurveDependencies.length > 0) {
      const curveIds = [...new Set(obsoleteCurveDependencies.map(item => item.curveId))];
      findings.push(`Claim "${claim.id}" depends on obsolete material curve(s): ${curveIds.join(", ")}.`);
    }
  }

  const obsoleteMaterialCurves = curves.map(curve => {
    const affectedObservationIds = new Set<string>();
    const affectedClaimIds = new Set<string>();
    const pendingCurveLinkIds: string[] = [];
    for (const link of linkReports) {
      const obs = observationById.get(link.observationId) as ParsedObservation;
      if (obs.materialCurveId !== curve.id) continue;
      if (link.decision === "accepted") {
        affectedObservationIds.add(obs.id);
        affectedClaimIds.add(link.claimId);
      } else if (link.decision === "pending") {
        pendingCurveLinkIds.push(link.id);
      }
    }
    return {
      curveId: curve.id, revision: curve.revision, currentRevision: curve.currentRevision,
      obsolete: curve.isObsolete, reason: curve.reason,
      affectedClaimIds: [...affectedClaimIds].sort(), affectedObservationIds: [...affectedObservationIds].sort(),
      pendingLinkIds: [...new Set(pendingCurveLinkIds)].sort(),
    };
  });
  for (const curve of obsoleteMaterialCurves) {
    if (curve.obsolete) {
      findings.push(`Obsolete material curve "${curve.curveId}" (${curve.reason}): affected claim(s) ${curve.affectedClaimIds.length > 0 ? curve.affectedClaimIds.join(", ") : "none"}${curve.pendingLinkIds.length > 0 ? `; pending review link(s) ${curve.pendingLinkIds.join(", ")}` : ""}.`);
    }
  }
  let obsoleteCurveQuery: ClaimEvidenceReport["obsoleteCurveQuery"] = null;
  if (options.queryObsoleteMaterialCurveId !== undefined) {
    const curve = curveById.get(options.queryObsoleteMaterialCurveId.trim()) as ParsedCurve;
    const entry = obsoleteMaterialCurves.find(item => item.curveId === curve.id) as ClaimEvidenceReport["obsoleteMaterialCurves"][number];
    obsoleteCurveQuery = {
      curveId: curve.id, available: true, obsolete: curve.isObsolete,
      revision: curve.revision, currentRevision: curve.currentRevision, reason: curve.reason,
      affectedClaimIds: entry.affectedClaimIds, affectedObservationIds: entry.affectedObservationIds,
    };
    findings.push(`Query obsolete material curve "${curve.id}": ${curve.isObsolete ? `obsolete (${curve.reason})` : "not obsolete"}; dependent claim(s) ${entry.affectedClaimIds.length > 0 ? entry.affectedClaimIds.join(", ") : "none"}.`);
  }

  const statusCounts = {
    supported: claimReports.filter(claim => claim.status === "supported").length,
    contradicted: claimReports.filter(claim => claim.status === "contradicted").length,
    "conflicting-evidence": claimReports.filter(claim => claim.status === "conflicting-evidence").length,
    inconclusive: claimReports.filter(claim => claim.status === "inconclusive").length,
    "awaiting-review": claimReports.filter(claim => claim.status === "awaiting-review").length,
    "no-evidence": claimReports.filter(claim => claim.status === "no-evidence").length,
  };
  const summary = {
    claimCount: claimReports.length, observationCount: observations.length, linkCount: linkReports.length,
    statusCounts,
    conflictingClaimIds: claimReports.filter(claim => claim.status === "conflicting-evidence" || claim.status === "contradicted").map(claim => claim.id),
    obsoleteCurveDependentClaimIds: claimReports.filter(claim => claim.dependsOnObsoleteCurve).map(claim => claim.id),
  };
  findings.push(`Evidence synthesis: ${summary.claimCount} claim(s), ${summary.observationCount} observation(s), ${summary.linkCount} link(s) (${review.acceptedLinks} accepted, ${review.pendingLinks} pending review, ${review.rejectedLinks} rejected); statuses supported ${statusCounts.supported}, contradicted ${statusCounts.contradicted}, conflicting-evidence ${statusCounts["conflicting-evidence"]}, inconclusive ${statusCounts.inconclusive}, awaiting-review ${statusCounts["awaiting-review"]}, no-evidence ${statusCounts["no-evidence"]}.`);
  if (review.required) findings.push(`Link review required: ${review.pendingLinks} proposed link(s) (${review.pendingLinkIds.join(", ")}) do not count until accepted.`);

  return {
    version: 1,
    materialCurves: curves,
    observations: observations.map(obs => ({
      ...obs,
      obsoleteMaterialCurve: (() => {
        if (!obs.materialCurveId) return null;
        const curve = curveById.get(obs.materialCurveId);
        return curve && curve.isObsolete ? { id: curve.id, reason: curve.reason ?? "Material curve is obsolete." } : null;
      })(),
    })),
    links: linkReports,
    pendingReviewLinks, claims: claimReports, obsoleteMaterialCurves, obsoleteCurveQuery, review, summary,
    findings: [...new Set(findings)],
    formula: "Only links with review.decision = 'accepted' count; a missing review defaults to pending (requiresReview=true) and rejected links are excluded from assessment. Accepted link counts by stance determine claim status: no accepted links -> awaiting-review if pending links exist else no-evidence; supporting>0 and conflicting>0 -> conflicting-evidence; conflicting>0 only -> contradicted; supporting>0 only -> supported; only inconclusive -> inconclusive. For each supporting × conflicting accepted observation pair, both results/sources are shown. Shared validity requires matching validity.quantity (case-insensitive) and convertible units; conflicting validity range is converted to the supporting range's unit: overlapMin = max(supportMin, conflictMinConverted), overlapMax = min(supportMax, conflictMaxConverted), overlapExists when overlapMin <= overlapMax + rangeTolerance × scale, overlap = [overlapMin, overlapMax] when it exists and null otherwise; outsideSharedRange = !overlapExists. A material curve is obsolete when obsolete=true, revision differs from a declared currentRevision, or supersededBy is present; a claim depends on an obsolete curve when any accepted link's observation names that curve. Pending links are listed for review and are not counted in claim status or obsolete-curve dependencies.",
    assumptions: [
      "Claims, observations, material curve metadata and links are explicit caller-supplied records; observation results and validity ranges are taken as reported, and source passage/run references are provenance strings rather than verified files.",
      "A link is only effective after explicit review with decision accepted; missing review or decision pending leaves the link awaiting review and excluded from counts, rejected links are ignored for assessment, and the tool never auto-accepts a proposed link.",
      "Supporting/conflicting/inconclusive stances are assigned by the reviewed link, not inferred from numeric values; the same observation may be linked with different stances to different claims, and one claim can have multiple evidence links.",
      "Validity ranges are compared only between supporting and conflicting observations of the same claim: quantities must match case-insensitively and units must be identical or convertible through the explicit linear unit table; otherwise shared validity is unavailable with a reason and both results remain visible.",
      "If ranges overlap within rangeTolerance they are reported as a shared-range disagreement; if they do not overlap, outsideSharedRange is true and the interpretation explicitly says to show both results rather than averaging or discarding one. Incompatible quantities/units produce unavailable shared validity with both results still shown.",
      "Obsolete material curves are detected from explicit revision/currentRevision differences, obsolete flags or supersededBy; only accepted links establish claim dependencies, while pending links that reference curves are listed separately for review and never counted as dependencies.",
    ],
    exclusions: [
      "No literature search, PDF reading, experiment interpretation, statistical meta-analysis or physical validation is performed; claims, observations, stances and review decisions are explicitly supplied records.",
      "Evidence stances are reviewed links only; the tool does not infer whether a numeric result supports or contradicts a claim, resolve disagreements by weighting, average conflicting observations, discard ranges or decide which study is correct.",
      "Validity comparison checks only equality of the declared validity quantity and linear unit conversion for one supporting-conflicting pair; it does not model multivariate validity envelopes, correlations between quantity/unit strings, uncertainty distributions or applicability outside the declared range.",
      "Material curve obsolescence is metadata-only (revision/currentRevision/obsolete/supersededBy); it does not compare curve data, recompute simulations, propagate obsolescence through derived observations or assess how much a result changes with a newer curve.",
      "The assessment statuses and findings are structured bookkeeping over accepted links, not a truth claim or causal inference; pending links require explicit review and no result is written, approved or executed by this tool.",
    ],
  };
}

export function claimEvidenceTool(): AppTool {
  return {
    name: "app__run_claim_evidence",
    description:
      "Read-only claim and contradictory-evidence audit over explicit claims, observations, material curves and proposed links. Each observation carries a result, validity range/unit and source passage or run; only accepted links count, while pending links are listed with review-required reasons and rejected links are excluded. Reports claim status (supported, contradicted, conflicting-evidence, inconclusive, awaiting-review, no-evidence), shows both results/sources for every supporting-vs-conflicting pair, converts and compares validity ranges to report shared overlap or outside-shared-range disagreement with reasons, identifies obsolete material-curve dependencies via revision/currentRevision/obsolete/supersededBy and answers which claims depend on a queried curve. Never infers stances, accepts links or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["claims", "observations"],
      properties: {
        rangeTolerance: { type: "number", minimum: 0 },
        queryObsoleteMaterialCurveId: { type: "string", minLength: 1 },
        claims: {
          type: "array", minItems: 1, maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["id", "statement"],
            properties: { id: { type: "string", minLength: 1 }, statement: { type: "string", minLength: 1 } },
          },
        },
        materialCurves: {
          type: "array", maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "revision"],
            properties: {
              id: { type: "string", minLength: 1 }, revision: { type: "string", minLength: 1 },
              currentRevision: { type: "string", minLength: 1 }, obsolete: { type: "boolean" }, supersededBy: { type: "string", minLength: 1 },
            },
          },
        },
        observations: {
          type: "array", minItems: 1, maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "kind", "result", "validity", "source"],
            properties: {
              id: { type: "string", minLength: 1 },
              kind: { type: "string", enum: ["experiment", "simulation", "literature", "calculation"] },
              result: {
                type: "object", additionalProperties: false, required: ["value"],
                properties: { value: { type: "number" }, unit: { type: "string", minLength: 1 }, description: { type: "string", minLength: 1 } },
              },
              validity: {
                type: "object", additionalProperties: false, required: ["quantity", "min", "max", "unit"],
                properties: {
                  quantity: { type: "string", minLength: 1 }, min: { type: "number" }, max: { type: "number" }, unit: { type: "string", minLength: 1 },
                },
              },
              source: {
                type: "object", additionalProperties: false, required: ["kind", "reference"],
                properties: { kind: { type: "string", enum: ["passage", "run"] }, reference: { type: "string", minLength: 1 } },
              },
              materialCurveId: { type: "string", minLength: 1 },
            },
          },
        },
        links: {
          type: "array", maxItems: 5000,
          items: {
            type: "object", additionalProperties: false, required: ["claimId", "observationId", "stance"],
            properties: {
              id: { type: "string", minLength: 1 }, claimId: { type: "string", minLength: 1 },
              observationId: { type: "string", minLength: 1 },
              stance: { type: "string", enum: ["supporting", "conflicting", "inconclusive"] },
              review: {
                type: "object", additionalProperties: false,
                properties: {
                  decision: { type: "string", enum: ["accepted", "rejected", "pending"] },
                  reviewer: { type: "string", minLength: 1 }, reason: { type: "string", minLength: 1 },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateClaimEvidence(args as unknown as ClaimEvidenceOptions),
  };
}
