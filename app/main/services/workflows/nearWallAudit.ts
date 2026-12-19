/**
 * Near-wall resolution and turbulence audit over explicit wall samples (pure,
 * Electron-free).
 *
 * Each wall sample carries a patch name, area and either an explicit y+ or a
 * wall distance combined with wall shear stress / friction velocity. The tool
 * computes kinematic viscosity nu = mu / rho, friction velocity u_tau =
 * sqrt(tau_w / rho) (or the supplied value) and y+ = y * u_tau / nu, classifies
 * area-weighted fractions against the selected wall treatment's applicable
 * range and an optional user/patch range, reports near-separation and
 * missing-shear areas, tracks area-weighted distributions and gives an
 * area-weighted patch summary with a measured-basis sizing proposal for a
 * target y+ (never a pre-solve prediction). Successive meshes are compared on
 * outside-range area fraction, mean y+ and unresolved area while naming added
 * or removed patches. Nothing is solved, read or written.
 */
import type { AppTool } from "../chat/appTools";

export type WallTreatment = "low-re" | "wall-function";
export type YPlusClassification = "below" | "in" | "above" | "unresolved";

export interface NearWallSampleInput {
  patch: string;
  area: number;
  wallDistance?: number;
  wallShearPa?: number;
  frictionVelocity?: number;
  yPlus?: number;
  nearSeparation?: boolean;
}
export interface NearWallMeshInput {
  id?: string;
  name?: string;
  samples: NearWallSampleInput[];
}
export interface PatchYPlusRange {
  patch: string;
  min?: number;
  max?: number;
}
export interface NearWallAuditOptions {
  fluid: { density: number; dynamicViscosity: number };
  treatment: WallTreatment;
  meshes: NearWallMeshInput[];
  yPlusRange?: { min?: number; max?: number };
  patchRanges?: PatchYPlusRange[];
  targetYPlus?: number;
}

export interface EffectiveRange {
  min: number;
  max: number | null;
  source: "patch" | "user" | "treatment";
}
export interface SampleAudit {
  patch: string;
  area: number;
  wallDistance: number | null;
  wallShearPa: number | null;
  frictionVelocityMPerS: number | null;
  frictionVelocitySource: "supplied" | "wallShear" | "derivedFromYPlus" | "unavailable";
  yPlus: number | null;
  yPlusSource: "supplied" | "frictionVelocity" | "wallShear" | "unavailable";
  unavailableReason?: string;
  nearSeparation: boolean;
  range: EffectiveRange;
  classification: YPlusClassification;
  treatmentRange: { min: number; max: number };
  treatmentClassification: YPlusClassification;
}
export interface PatchAudit {
  patch: string;
  totalArea: number;
  classifiedArea: number;
  unresolvedArea: number;
  inRangeArea: number;
  belowArea: number;
  aboveArea: number;
  inRangeFraction: number;
  belowFraction: number;
  aboveFraction: number;
  unresolvedFraction: number;
  outsideFraction: number;
  range: EffectiveRange;
  treatmentRange: { min: number; max: number };
  treatmentBelowArea: number;
  treatmentInArea: number;
  treatmentAboveArea: number;
  treatmentInRangeFraction: number;
  treatmentOutsideFraction: number;
  areaWeightedMeanYPlus: number | null;
  areaWeightedMedianYPlus: number | null;
  minYPlus: number | null;
  maxYPlus: number | null;
  nearSeparationArea: number;
  nearSeparationFraction: number;
  meanFrictionVelocityMPerS: number | null;
  frictionVelocityBasisArea: number;
  frictionVelocityBasisFraction: number;
  sizing: {
    targetYPlus: number;
    suggestedWallDistanceM: number;
    basis: string;
    basisAreaFraction: number;
    note: string;
  } | null;
  sizingUnavailableReason?: string;
  findings: string[];
}
export interface MeshAudit {
  id: string;
  name: string;
  fluid: { densityKgPerM3: number; dynamicViscosityPaS: number; kinematicViscosityM2PerS: number };
  treatment: WallTreatment;
  treatmentRange: { min: number; max: number };
  treatmentNote: string;
  totalArea: number;
  classifiedArea: number;
  unresolvedArea: number;
  nearSeparationArea: number;
  nearSeparationFraction: number;
  unresolvedFraction: number;
  outsideFraction: number;
  inRangeFraction: number;
  treatmentInRangeFraction: number;
  areaWeightedMeanYPlus: number | null;
  areaWeightedMedianYPlus: number | null;
  minYPlus: number | null;
  maxYPlus: number | null;
  missingShearArea: number;
  missingShearFraction: number;
  missingShearPatches: string[];
  patches: PatchAudit[];
  samples: SampleAudit[];
  findings: string[];
}
export interface MeshComparison {
  from: string;
  to: string;
  patchSetChanged: boolean;
  addedPatches: string[];
  removedPatches: string[];
  status: "improved" | "worsened" | "unchanged" | "incomparable";
  reason?: string;
  outsideFractionDelta: number | null;
  meanYPlusRatio: number | null;
  unresolvedFractionDelta: number | null;
  treatmentInRangeFractionDelta: number | null;
  patches: Array<{
    patch: string;
    status: "improved" | "worsened" | "unchanged";
    fromOutsideFraction: number;
    toOutsideFraction: number;
    outsideFractionDelta: number;
    fromMeanYPlus: number | null;
    toMeanYPlus: number | null;
    meanYPlusRatio: number | null;
    fromUnresolvedFraction: number;
    toUnresolvedFraction: number;
    note: string;
  }>;
  findings: string[];
}
export interface NearWallAuditReport {
  version: 1;
  fluid: { densityKgPerM3: number; dynamicViscosityPaS: number; kinematicViscosityM2PerS: number };
  treatment: WallTreatment;
  treatmentRange: { min: number; max: number };
  treatmentNote: string;
  yPlusRange: { min?: number; max?: number } | null;
  targetYPlus: number | null;
  meshes: MeshAudit[];
  comparisons: MeshComparison[];
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const TREATMENTS: Record<WallTreatment, { min: number; max: number; note: string }> = {
  "low-re": {
    min: 0, max: 1,
    note: "Low-Re / viscous-sublayer-resolved wall treatment: y+ should be within 0–1 (ideally below 1) with enough near-wall cells; wall functions are not appropriate.",
  },
  "wall-function": {
    min: 30, max: 300,
    note: "Log-law wall-function treatment: y+ should lie within 30–300 on attached boundary layers; near-separation, recirculation and low-Re regions may violate log-law assumptions.",
  },
};

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const nonEmpty = (value: unknown, name: string, max = 120): string => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} must be a non-empty string.`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${name} is limited to ${max} characters.`);
  return text;
};

function parseRangeInput(raw: unknown, name: string): { min?: number; max?: number } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${name} must be an object {min?, max?}.`);
  const row = raw as Record<string, unknown>;
  if (row.min !== undefined && !nonNegative(row.min)) throw new Error(`${name}.min must be a non-negative finite number when given.`);
  if (row.max !== undefined && !positive(row.max)) throw new Error(`${name}.max must be a positive finite number when given.`);
  if (row.min === undefined && row.max === undefined) throw new Error(`${name} needs at least min or max.`);
  if (row.min !== undefined && row.max !== undefined && row.min >= row.max) throw new Error(`${name}.min must be less than max.`);
  return {
    ...(row.min !== undefined ? { min: row.min as number } : {}),
    ...(row.max !== undefined ? { max: row.max as number } : {}),
  };
}

function parseSamples(raw: unknown, meshIndex: number): NearWallSampleInput[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error(`meshes[${meshIndex}].samples needs at least one sample.`);
  if (raw.length > 5000) throw new Error(`meshes[${meshIndex}].samples is limited to 5000 samples.`);
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`meshes[${meshIndex}].samples[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    const patch = nonEmpty(row.patch, `meshes[${meshIndex}].samples[${index}].patch`);
    if (!positive(row.area)) throw new Error(`meshes[${meshIndex}].samples[${index}].area must be a positive finite number.`);
    if (row.wallDistance !== undefined && !nonNegative(row.wallDistance)) throw new Error(`meshes[${meshIndex}].samples[${index}].wallDistance must be a non-negative finite number when given.`);
    if (row.wallShearPa !== undefined && !nonNegative(row.wallShearPa)) throw new Error(`meshes[${meshIndex}].samples[${index}].wallShearPa must be a non-negative finite number when given.`);
    if (row.frictionVelocity !== undefined && !nonNegative(row.frictionVelocity)) throw new Error(`meshes[${meshIndex}].samples[${index}].frictionVelocity must be a non-negative finite number when given.`);
    if (row.yPlus !== undefined && !nonNegative(row.yPlus)) throw new Error(`meshes[${meshIndex}].samples[${index}].yPlus must be a non-negative finite number when given.`);
    if (row.nearSeparation !== undefined && typeof row.nearSeparation !== "boolean") throw new Error(`meshes[${meshIndex}].samples[${index}].nearSeparation must be a boolean when given.`);
    return {
      patch, area: row.area as number,
      ...(row.wallDistance !== undefined ? { wallDistance: row.wallDistance as number } : {}),
      ...(row.wallShearPa !== undefined ? { wallShearPa: row.wallShearPa as number } : {}),
      ...(row.frictionVelocity !== undefined ? { frictionVelocity: row.frictionVelocity as number } : {}),
      ...(row.yPlus !== undefined ? { yPlus: row.yPlus as number } : {}),
      ...(row.nearSeparation !== undefined ? { nearSeparation: row.nearSeparation as boolean } : {}),
    };
  });
}

function classify(value: number | null, range: EffectiveRange): YPlusClassification {
  if (value === null) return "unresolved";
  if (range.max !== null && value > range.max) return "above";
  if (value < range.min) return "below";
  return "in";
}

function weightedMean(entries: Array<{ area: number; value: number }>): number | null {
  if (!entries.length) return null;
  const area = entries.reduce((sum, entry) => sum + entry.area, 0);
  return area > 0 ? entries.reduce((sum, entry) => sum + entry.area * entry.value, 0) / area : null;
}

function weightedMedian(entries: Array<{ area: number; value: number }>): number | null {
  if (!entries.length) return null;
  const sorted = [...entries].sort((a, b) => a.value - b.value);
  const total = sorted.reduce((sum, entry) => sum + entry.area, 0);
  let cumulative = 0;
  for (const entry of sorted) {
    cumulative += entry.area;
    if (cumulative >= total / 2) return entry.value;
  }
  return sorted[sorted.length - 1].value;
}

export function auditNearWall(options: NearWallAuditOptions): NearWallAuditReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Near-wall audit arguments must be an object.");
  if (!options.fluid || typeof options.fluid !== "object" || Array.isArray(options.fluid)) throw new Error("fluid must be an object {density, dynamicViscosity}.");
  const fluidRaw = options.fluid as unknown as Record<string, unknown>;
  if (!positive(fluidRaw.density)) throw new Error("fluid.density must be a positive finite number.");
  if (!positive(fluidRaw.dynamicViscosity)) throw new Error("fluid.dynamicViscosity must be a positive finite number.");
  const density = fluidRaw.density as number;
  const dynamicViscosity = fluidRaw.dynamicViscosity as number;
  const nu = dynamicViscosity / density;
  if (options.treatment !== "low-re" && options.treatment !== "wall-function") throw new Error("treatment must be low-re or wall-function.");
  const treatment = options.treatment;
  const treatmentInfo = TREATMENTS[treatment];
  const treatmentRange = { min: treatmentInfo.min, max: treatmentInfo.max };

  const yPlusRange = options.yPlusRange === undefined ? null : parseRangeInput(options.yPlusRange, "yPlusRange");
  let targetYPlus: number | null = null;
  if (options.targetYPlus !== undefined) {
    if (!positive(options.targetYPlus)) throw new Error("targetYPlus must be a positive finite number when given.");
    targetYPlus = options.targetYPlus;
  }
  const patchRanges = new Map<string, { min?: number; max?: number }>();
  if (options.patchRanges !== undefined) {
    if (!Array.isArray(options.patchRanges)) throw new Error("patchRanges must be an array when given.");
    if (options.patchRanges.length > 100) throw new Error("patchRanges is limited to 100 entries.");
    options.patchRanges.forEach((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`patchRanges[${index}] must be an object.`);
      const row = item as unknown as Record<string, unknown>;
      const patch = nonEmpty(row.patch, `patchRanges[${index}].patch`);
      if (patchRanges.has(patch)) throw new Error(`Duplicate patchRanges entry for "${patch}".`);
      patchRanges.set(patch, parseRangeInput(row, `patchRanges[${index}]`));
    });
  }
  if (!Array.isArray(options.meshes) || options.meshes.length < 1) throw new Error("meshes needs at least one mesh.");
  if (options.meshes.length > 50) throw new Error("meshes is limited to 50 entries.");
  const seenMeshIds = new Set<string>();
  const parsedMeshes = options.meshes.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`meshes[${index}] must be an object.`);
    const row = item as unknown as Record<string, unknown>;
    const id = row.id === undefined ? `mesh-${index + 1}` : nonEmpty(row.id, `meshes[${index}].id`, 120);
    if (seenMeshIds.has(id)) throw new Error(`Duplicate mesh id "${id}".`);
    seenMeshIds.add(id);
    const name = row.name === undefined ? id : nonEmpty(row.name, `meshes[${index}].name`, 160);
    return { id, name, samples: parseSamples(row.samples, index) };
  });

  const rangeForPatch = (patch: string): EffectiveRange => {
    const patchRange = patchRanges.get(patch);
    if (patchRange) {
      return { min: patchRange.min ?? 0, max: patchRange.max ?? null, source: "patch" };
    }
    if (yPlusRange) return { min: yPlusRange.min ?? 0, max: yPlusRange.max ?? null, source: "user" };
    return { min: treatmentRange.min, max: treatmentRange.max, source: "treatment" };
  };

  const findings: string[] = [];
  const meshes: MeshAudit[] = parsedMeshes.map(mesh => {
    const meshFindings: string[] = [];
    const samples: SampleAudit[] = mesh.samples.map(sample => {
      const range = rangeForPatch(sample.patch);
      const wallDistance = sample.wallDistance ?? null;
      const wallShearPa = sample.wallShearPa ?? null;
      let frictionVelocity: number | null = null;
      let frictionVelocitySource: SampleAudit["frictionVelocitySource"] = "unavailable";
      if (sample.frictionVelocity !== undefined) {
        frictionVelocity = sample.frictionVelocity;
        frictionVelocitySource = "supplied";
      } else if (sample.wallShearPa !== undefined) {
        frictionVelocity = Math.sqrt(sample.wallShearPa / density);
        frictionVelocitySource = "wallShear";
      }
      let yPlus: number | null = null;
      let yPlusSource: SampleAudit["yPlusSource"] = "unavailable";
      let unavailableReason: string | undefined;
      if (sample.yPlus !== undefined) {
        yPlus = sample.yPlus;
        yPlusSource = "supplied";
        if (frictionVelocity === null && sample.wallDistance !== undefined && sample.wallDistance > 0) {
          frictionVelocity = (sample.yPlus * nu) / sample.wallDistance;
          frictionVelocitySource = "derivedFromYPlus";
        }
      } else if (sample.wallDistance === undefined) {
        unavailableReason = frictionVelocity === null
          ? "No wall shear, friction velocity or yPlus was supplied (missing wall shear), and wallDistance is missing."
          : "wallDistance is missing; yPlus cannot be computed from friction velocity / wall shear.";
      } else if (frictionVelocity === null) {
        unavailableReason = "No wall shear, friction velocity or yPlus was supplied (missing wall shear).";
      } else {
        yPlus = (sample.wallDistance * frictionVelocity) / nu;
        yPlusSource = sample.frictionVelocity !== undefined ? "frictionVelocity" : "wallShear";
      }
      const zeroShear = (sample.wallShearPa !== undefined && sample.wallShearPa === 0)
        || (sample.frictionVelocity !== undefined && sample.frictionVelocity === 0 && sample.wallShearPa === undefined);
      const nearSeparation = sample.nearSeparation === true || zeroShear;
      return {
        patch: sample.patch, area: sample.area,
        wallDistance: wallDistance === null ? null : round(wallDistance),
        wallShearPa: wallShearPa === null ? null : round(wallShearPa),
        frictionVelocityMPerS: frictionVelocity === null ? null : round(frictionVelocity),
        frictionVelocitySource,
        yPlus: yPlus === null ? null : round(yPlus),
        yPlusSource,
        ...(unavailableReason ? { unavailableReason } : {}),
        nearSeparation,
        range,
        classification: classify(yPlus, range),
        treatmentRange,
        treatmentClassification: classify(yPlus, { min: treatmentRange.min, max: treatmentRange.max, source: "treatment" }),
      };
    });

    const patchNames = [...new Set(samples.map(sample => sample.patch))].sort();
    const patches: PatchAudit[] = patchNames.map(patch => {
      const patchSamples = samples.filter(sample => sample.patch === patch);
      const totalArea = patchSamples.reduce((sum, sample) => sum + sample.area, 0);
      const classified = patchSamples.filter(sample => sample.classification !== "unresolved");
      const classifiedArea = classified.reduce((sum, sample) => sum + sample.area, 0);
      const unresolvedArea = totalArea - classifiedArea;
      const inRangeArea = patchSamples.filter(sample => sample.classification === "in").reduce((sum, sample) => sum + sample.area, 0);
      const belowArea = patchSamples.filter(sample => sample.classification === "below").reduce((sum, sample) => sum + sample.area, 0);
      const aboveArea = patchSamples.filter(sample => sample.classification === "above").reduce((sum, sample) => sum + sample.area, 0);
      const treatmentBelowArea = patchSamples.filter(sample => sample.treatmentClassification === "below").reduce((sum, sample) => sum + sample.area, 0);
      const treatmentInArea = patchSamples.filter(sample => sample.treatmentClassification === "in").reduce((sum, sample) => sum + sample.area, 0);
      const treatmentAboveArea = patchSamples.filter(sample => sample.treatmentClassification === "above").reduce((sum, sample) => sum + sample.area, 0);
      const yEntries = classified.filter(sample => sample.yPlus !== null).map(sample => ({ area: sample.area, value: sample.yPlus! }));
      const uEntries = patchSamples.filter(sample => !sample.nearSeparation && sample.frictionVelocityMPerS !== null && sample.frictionVelocityMPerS > 0).map(sample => ({ area: sample.area, value: sample.frictionVelocityMPerS! }));
      const meanYPlus = weightedMean(yEntries);
      const range = patchSamples[0].range;
      const nearSeparationArea = patchSamples.filter(sample => sample.nearSeparation).reduce((sum, sample) => sum + sample.area, 0);
      const frictionBasisArea = uEntries.reduce((sum, entry) => sum + entry.area, 0);
      const meanUTau = weightedMean(uEntries);
      const patchTarget = targetYPlus ?? (range.max !== null ? (range.min + range.max) / 2 : null);
      let sizing: PatchAudit["sizing"] = null;
      let sizingUnavailableReason: string | undefined;
      if (patchTarget === null) sizingUnavailableReason = "No targetYPlus was supplied and the effective range is unbounded; set targetYPlus to obtain a wall-distance suggestion.";
      else if (meanUTau === null || !(meanUTau > 0)) sizingUnavailableReason = "No positive measured friction velocity is available for this patch (missing wall shear/friction velocity/yPlus).";
      else {
        const suggestedWallDistanceM = (patchTarget * nu) / meanUTau;
        sizing = {
          targetYPlus: round(patchTarget),
          suggestedWallDistanceM: round(suggestedWallDistanceM),
          basis: "Area-weighted measured friction velocity from non-near-separation samples with supplied wall shear/friction velocity/yPlus on this mesh; this is a measured-basis sizing estimate for a revised mesh, not a pre-solve prediction.",
          basisAreaFraction: round(frictionBasisArea / totalArea),
          note: "Re-check after solving: near-separation regions, missing wall shear or a changed fluid state invalidate the basis.",
        };
      }
      const patchFindings: string[] = [];
      if (unresolvedArea > 0) {
        patchFindings.push(`Patch "${patch}" has ${round(unresolvedArea)} of ${round(totalArea)} area unresolved (${round((unresolvedArea / totalArea) * 100)}%): ${patchSamples.find(sample => sample.classification === "unresolved")?.unavailableReason ?? "missing wall data"}`);
      }
      if (belowArea > 0 || aboveArea > 0) {
        patchFindings.push(`Patch "${patch}" has out-of-range y+ area ${round(((belowArea + aboveArea) / totalArea) * 100)}% (below ${round((belowArea / totalArea) * 100)}%, above ${round((aboveArea / totalArea) * 100)}%) outside [${range.min}, ${range.max ?? "∞"}] (${range.source} range, ${treatment}).`);
      }
      if (nearSeparationArea > 0) {
        patchFindings.push(`Patch "${patch}" has near-separation area ${round((nearSeparationArea / totalArea) * 100)}%; ${treatment === "wall-function" ? "log-law wall-function assumptions may be unreliable there." : "resolve near-wall gradients carefully in this region."}`);
      }
      if (sizing && sizing.basisAreaFraction < 1) {
        patchFindings.push(`Patch "${patch}" sizing suggestion uses measured friction velocity on ${round(sizing.basisAreaFraction * 100)}% of patch area; missing wall-shear samples limit the basis.`);
      }
      return {
        patch, totalArea: round(totalArea), classifiedArea: round(classifiedArea), unresolvedArea: round(unresolvedArea),
        inRangeArea: round(inRangeArea), belowArea: round(belowArea), aboveArea: round(aboveArea),
        inRangeFraction: round(inRangeArea / totalArea), belowFraction: round(belowArea / totalArea),
        aboveFraction: round(aboveArea / totalArea), unresolvedFraction: round(unresolvedArea / totalArea),
        outsideFraction: round((belowArea + aboveArea) / totalArea),
        range, treatmentRange,
        treatmentBelowArea: round(treatmentBelowArea), treatmentInArea: round(treatmentInArea), treatmentAboveArea: round(treatmentAboveArea),
        treatmentInRangeFraction: round(treatmentInArea / totalArea),
        treatmentOutsideFraction: round((treatmentBelowArea + treatmentAboveArea) / totalArea),
        areaWeightedMeanYPlus: meanYPlus === null ? null : round(meanYPlus),
        areaWeightedMedianYPlus: weightedMedian(yEntries) === null ? null : round(weightedMedian(yEntries)!),
        minYPlus: yEntries.length ? round(Math.min(...yEntries.map(entry => entry.value))) : null,
        maxYPlus: yEntries.length ? round(Math.max(...yEntries.map(entry => entry.value))) : null,
        nearSeparationArea: round(nearSeparationArea), nearSeparationFraction: round(nearSeparationArea / totalArea),
        meanFrictionVelocityMPerS: meanUTau === null ? null : round(meanUTau),
        frictionVelocityBasisArea: round(frictionBasisArea), frictionVelocityBasisFraction: round(frictionBasisArea / totalArea),
        sizing, ...(sizingUnavailableReason ? { sizingUnavailableReason } : {}),
        findings: patchFindings,
      };
    });

    const totalArea = samples.reduce((sum, sample) => sum + sample.area, 0);
    const classifiedSamples = samples.filter(sample => sample.classification !== "unresolved");
    const classifiedArea = classifiedSamples.reduce((sum, sample) => sum + sample.area, 0);
    const unresolvedArea = totalArea - classifiedArea;
    const inRangeArea = samples.filter(sample => sample.classification === "in").reduce((sum, sample) => sum + sample.area, 0);
    const belowArea = samples.filter(sample => sample.classification === "below").reduce((sum, sample) => sum + sample.area, 0);
    const aboveArea = samples.filter(sample => sample.classification === "above").reduce((sum, sample) => sum + sample.area, 0);
    const nearSeparationArea = samples.filter(sample => sample.nearSeparation).reduce((sum, sample) => sum + sample.area, 0);
    const yEntries = classifiedSamples.filter(sample => sample.yPlus !== null).map(sample => ({ area: sample.area, value: sample.yPlus! }));
    const treatmentInArea = samples.filter(sample => sample.treatmentClassification === "in").reduce((sum, sample) => sum + sample.area, 0);
    const missingShearArea = samples.filter(sample => sample.classification === "unresolved").reduce((sum, sample) => sum + sample.area, 0);
    const missingShearPatches = [...new Set(samples.filter(sample => sample.classification === "unresolved").map(sample => sample.patch))].sort();
    for (const patch of patches) meshFindings.push(...patch.findings);
    if (unresolvedArea > 0) {
      meshFindings.push(`Mesh "${mesh.name}" has ${round((unresolvedArea / totalArea) * 100)}% unresolved wall area (missing wall shear or wall distance) on patch(es) ${missingShearPatches.join(", ")}; unresolved area is not counted as in range.`);
    }
    if (belowArea > 0 || aboveArea > 0) {
      meshFindings.push(`Mesh "${mesh.name}" out-of-range y+ area is ${round(((belowArea + aboveArea) / totalArea) * 100)}% (below ${round((belowArea / totalArea) * 100)}%, above ${round((aboveArea / totalArea) * 100)}%) for the effective range (${treatment} recommended ${treatmentRange.min}–${treatmentRange.max}).`);
    }
    if (nearSeparationArea > 0) {
      meshFindings.push(`Mesh "${mesh.name}" near-separation regions cover ${round((nearSeparationArea / totalArea) * 100)}% of wall area; treat wall-function or low-Re conclusions there as conditional.`);
    }
    return {
      id: mesh.id, name: mesh.name,
      fluid: { densityKgPerM3: density, dynamicViscosityPaS: dynamicViscosity, kinematicViscosityM2PerS: round(nu) },
      treatment, treatmentRange, treatmentNote: treatmentInfo.note,
      totalArea: round(totalArea), classifiedArea: round(classifiedArea), unresolvedArea: round(unresolvedArea),
      nearSeparationArea: round(nearSeparationArea), nearSeparationFraction: round(nearSeparationArea / totalArea),
      unresolvedFraction: round(unresolvedArea / totalArea),
      outsideFraction: round((belowArea + aboveArea) / totalArea),
      inRangeFraction: round(inRangeArea / totalArea),
      treatmentInRangeFraction: round(treatmentInArea / totalArea),
      areaWeightedMeanYPlus: weightedMean(yEntries) === null ? null : round(weightedMean(yEntries)!),
      areaWeightedMedianYPlus: weightedMedian(yEntries) === null ? null : round(weightedMedian(yEntries)!),
      minYPlus: yEntries.length ? round(Math.min(...yEntries.map(entry => entry.value))) : null,
      maxYPlus: yEntries.length ? round(Math.max(...yEntries.map(entry => entry.value))) : null,
      missingShearArea: round(missingShearArea),
      missingShearFraction: round(missingShearArea / totalArea),
      missingShearPatches, patches, samples, findings: [...new Set(meshFindings)],
    };
  });

  const comparisons: MeshComparison[] = [];
  for (let i = 1; i < meshes.length; i++) {
    const from = meshes[i - 1], to = meshes[i];
    const fromPatches = new Set(from.patches.map(patch => patch.patch));
    const toPatches = new Set(to.patches.map(patch => patch.patch));
    const added = [...toPatches].filter(patch => !fromPatches.has(patch)).sort();
    const removed = [...fromPatches].filter(patch => !toPatches.has(patch)).sort();
    const matched = from.patches.filter(patch => toPatches.has(patch.patch));
    const comparisonFindings: string[] = [];
    const patchComparisons = matched.map(fromPatch => {
      const toPatch = to.patches.find(patch => patch.patch === fromPatch.patch)!;
      const delta = toPatch.outsideFraction - fromPatch.outsideFraction;
      const status: "improved" | "worsened" | "unchanged" = delta < -1e-9 ? "improved" : delta > 1e-9 ? "worsened" : "unchanged";
      const ratio = fromPatch.areaWeightedMeanYPlus !== null && toPatch.areaWeightedMeanYPlus !== null && fromPatch.areaWeightedMeanYPlus !== 0
        ? round(toPatch.areaWeightedMeanYPlus / fromPatch.areaWeightedMeanYPlus) : null;
      const note = status === "improved" ? "Outside-range area fraction decreased."
        : status === "worsened" ? "Outside-range area fraction increased."
        : "Outside-range area fraction unchanged within tolerance.";
      return {
        patch: fromPatch.patch, status,
        fromOutsideFraction: fromPatch.outsideFraction, toOutsideFraction: toPatch.outsideFraction, outsideFractionDelta: round(delta),
        fromMeanYPlus: fromPatch.areaWeightedMeanYPlus, toMeanYPlus: toPatch.areaWeightedMeanYPlus, meanYPlusRatio: ratio,
        fromUnresolvedFraction: fromPatch.unresolvedFraction, toUnresolvedFraction: toPatch.unresolvedFraction,
        note,
      };
    });
    const outsideDelta = to.outsideFraction - from.outsideFraction;
    let status: MeshComparison["status"];
    let reason: string | undefined;
    if (!matched.length && (added.length || removed.length)) {
      status = "incomparable";
      reason = "The two meshes have no patch names in common; only added/removed patches are available.";
    } else if (from.classifiedArea === 0 || to.classifiedArea === 0) {
      status = "incomparable";
      reason = "At least one mesh has no classified y+ area; outside-range fractions cannot be compared.";
    } else {
      status = outsideDelta < -1e-9 ? "improved" : outsideDelta > 1e-9 ? "worsened" : "unchanged";
    }
    const meanRatio = from.areaWeightedMeanYPlus !== null && to.areaWeightedMeanYPlus !== null && from.areaWeightedMeanYPlus !== 0
      ? round(to.areaWeightedMeanYPlus / from.areaWeightedMeanYPlus) : null;
    const unresolvedDelta = to.unresolvedFraction - from.unresolvedFraction;
    if (status === "improved" && unresolvedDelta > 1e-9) {
      comparisonFindings.push(`Mesh "${to.name}" improves outside-range area fraction while unresolved area grows by ${round(unresolvedDelta * 100)}% compared with "${from.name}"; resolve missing wall data before treating it as an improvement.`);
    }
    if (added.length || removed.length) {
      comparisonFindings.push(`Patch set changed from "${from.name}" to "${to.name}": added ${added.join(", ") || "none"}; removed ${removed.join(", ") || "none"}.`);
    }
    if (status === "improved") comparisonFindings.push(`Mesh "${to.name}" improves outside-range area fraction by ${round(-outsideDelta * 100)}% relative to "${from.name}".`);
    if (status === "worsened") comparisonFindings.push(`Mesh "${to.name}" worsens outside-range area fraction by ${round(outsideDelta * 100)}% relative to "${from.name}".`);
    comparisons.push({
      from: from.id, to: to.id,
      patchSetChanged: added.length > 0 || removed.length > 0,
      addedPatches: added, removedPatches: removed,
      status, ...(reason ? { reason } : {}),
      outsideFractionDelta: round(outsideDelta),
      meanYPlusRatio: meanRatio,
      unresolvedFractionDelta: round(unresolvedDelta),
      treatmentInRangeFractionDelta: round(to.treatmentInRangeFraction - from.treatmentInRangeFraction),
      patches: patchComparisons,
      findings: comparisonFindings,
    });
  }
  for (const mesh of meshes) findings.push(...mesh.findings);
  for (const comparison of comparisons) findings.push(...comparison.findings);

  return {
    version: 1,
    fluid: { densityKgPerM3: density, dynamicViscosityPaS: dynamicViscosity, kinematicViscosityM2PerS: round(nu) },
    treatment, treatmentRange, treatmentNote: treatmentInfo.note,
    yPlusRange, targetYPlus, meshes, comparisons,
    findings: [...new Set(findings)],
    formula: "nu = mu / rho; u_tau = sqrt(tau_w / rho) when wall shear stress is supplied (or the supplied friction velocity); y+ = y × u_tau / nu; when y+ and wallDistance are supplied but wall shear is absent, u_tau = y+ × nu / y for the sizing basis. Area fractions are area-weighted sums per patch and overall: in/below/above/unresolved; outsideFraction = (below + above) / totalArea (unresolved is reported separately and never counted in range). The effective range is patchRanges (source patch), else yPlusRange (source user), else the treatment range (low-re 0–1, wall-function 30–300). Sizing suggestion: y_suggested = targetYPlus × nu / (area-weighted mean u_tau from measured samples), with targetYPlus explicit or the midpoint of a bounded effective range. Successive meshes compare outsideFraction, unresolvedFraction, treatmentInRangeFraction and mean-y+ ratio on matched patches and overall.",
    assumptions: [
      "Samples are supplied wall patches with areas and either explicit y+ or wall distance plus wall shear stress/friction velocity; precedence for y+ is explicit yPlus, then frictionVelocity, then wallShearPa, each requiring wallDistance when computing y+.",
      "Fluid properties are constant density and dynamic viscosity at the wall; nu = mu/rho and y+ = y u_tau / nu use the supplied length/velocity units consistently.",
      "Samples with no wall shear/friction velocity/y+ (or no wallDistance when computing from shear) are unresolved, not zero; unresolved area is reported separately and never counted as in range.",
      "A sample is flagged near-separation when nearSeparation=true or a supplied wall shear/friction velocity is exactly zero; the classification still reports its y+ against the ranges while warning that wall-function assumptions may fail there.",
      "The effective y+ range defaults to the selected treatment's applicable range unless overridden by yPlusRange or a patch-specific patchRanges entry; classification boundaries are inclusive (min <= y+ <= max).",
      "Sizing suggestions use the measured finite-sample friction velocity on the supplied mesh (area-weighted mean) and targetYPlus (explicit or effective-range midpoint); they are measured-basis extrapolations for a revised mesh, not pre-solve predictions from geometry or empirical correlations. Missing shear, near-separation and changed flow invalidate the basis.",
      "Successive meshes are compared pairwise in input order using area fractions and area-weighted means; patch-set changes are named and a missing common patch or zero classified area makes the comparison incomparable.",
    ],
    exclusions: [
      "No solver fields, mesh files, wall functions, turbulence model or boundary-layer equations are run or read; wall shear stress/friction velocity/y+ and areas are caller-supplied samples.",
      "No near-wall cell count, expansion ratio, cell height distribution, temperature-dependent viscosity, compressibility or rough-wall correction is inferred or checked.",
      "Out-of-range fractions and near-separation warnings do not prove a simulation is inaccurate; they flag where the selected wall treatment's assumptions are not supported by the supplied samples.",
      "A pre-solve sizing estimate from a friction-velocity correlation is outside this tool (only a measured-basis suggestion is returned), and no sampling of y+ inside the first cell or interpolation across patches is performed.",
      "A mesh improvement is an area-fraction comparison under the supplied range/treatment, not a validation of the flow solution or turbulence model quality.",
    ],
  };
}

export function nearWallAuditTool(): AppTool {
  return {
    name: "app__run_near_wall_audit",
    description:
      "Read-only near-wall resolution and turbulence audit over explicit wall samples on one or more meshes: given fluid density and dynamic viscosity, computes nu, friction velocity from wall shear stress (or supplied friction velocity) and y+ from wallDistance + friction velocity (or explicit yPlus). Classifies area-weighted below/in/above/unresolved fractions by patch and overall against the selected treatment range (low-re 0–1 or wall-function 30–300) or user/patch yPlusRange, reports area-weighted mean/median/min/max y+ distributions, missing wall shear/unresolved area and near-separation area, and gives measured-basis wall-distance sizing suggestions for targetYPlus or the range midpoint (not pre-solve predictions). Compares successive meshes on outside-range fraction, mean y+ ratio, unresolved and treatment-range fractions and added/removed patches. Never solves, reads or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["fluid", "treatment", "meshes"],
      properties: {
        fluid: {
          type: "object", additionalProperties: false, required: ["density", "dynamicViscosity"],
          properties: { density: { type: "number", exclusiveMinimum: 0 }, dynamicViscosity: { type: "number", exclusiveMinimum: 0 } },
        },
        treatment: { type: "string", enum: ["low-re", "wall-function"] },
        yPlusRange: {
          type: "object", additionalProperties: false,
          properties: { min: { type: "number", minimum: 0 }, max: { type: "number", exclusiveMinimum: 0 } },
        },
        patchRanges: {
          type: "array", maxItems: 100,
          items: {
            type: "object", additionalProperties: false, required: ["patch"],
            properties: {
              patch: { type: "string", minLength: 1 },
              min: { type: "number", minimum: 0 },
              max: { type: "number", exclusiveMinimum: 0 },
            },
          },
        },
        targetYPlus: { type: "number", exclusiveMinimum: 0 },
        meshes: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["samples"],
            properties: {
              id: { type: "string", minLength: 1 },
              name: { type: "string", minLength: 1 },
              samples: {
                type: "array", minItems: 1, maxItems: 5000,
                items: {
                  type: "object", additionalProperties: false, required: ["patch", "area"],
                  properties: {
                    patch: { type: "string", minLength: 1 },
                    area: { type: "number", exclusiveMinimum: 0 },
                    wallDistance: { type: "number", minimum: 0 },
                    wallShearPa: { type: "number", minimum: 0 },
                    frictionVelocity: { type: "number", minimum: 0 },
                    yPlus: { type: "number", minimum: 0 },
                    nearSeparation: { type: "boolean" },
                  },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => auditNearWall(args as unknown as NearWallAuditOptions),
  };
}
