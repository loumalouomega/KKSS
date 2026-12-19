/**
 * Fracture-mechanics benchmark verification (pure, Electron-free).
 *
 * Evaluates explicit contour-integral output for a stationary edge crack in a
 * single-edge-cracked tension plate: contour energy-release-rate values,
 * boundary/material-discontinuity rejection reasons, contour-to-contour and
 * refinement-level convergence, plane-stress/plane-strain effective-modulus
 * conversion of J to K_I = sqrt(J E'), and comparison against the finite-width
 * mode-I reference stress intensity factor. Nothing is solved or written.
 */
import type { AppTool } from "../chat/appTools";

export type FractureCondition = "planeStress" | "planeStrain";

export interface FractureGeometryInput {
  crackLength: number;
  plateWidth: number;
  thickness: number;
  elasticModulus: number;
  poissonRatio: number;
  condition: FractureCondition;
  remoteStress: number;
  referenceStressIntensity?: number;
}

export interface FractureContourInput {
  id?: string;
  energyReleaseRate?: number | null;
  touchesBoundary?: boolean;
  boundaries?: string[];
  touchesMaterialDiscontinuity?: boolean;
  materialInterfaces?: string[];
}

export interface FractureRefinementInput {
  id?: string;
  meshSize: number;
  contours: FractureContourInput[];
}

export interface FractureBenchmarkOptions {
  geometry: FractureGeometryInput;
  refinements: FractureRefinementInput[];
  spreadTolerancePercent?: number;
  referenceTolerancePercent?: number;
}

export interface FractureContourResult {
  id: string;
  index: number;
  rawEnergyReleaseRate: number | null;
  valid: boolean;
  rejected: boolean;
  reasons: string[];
  energyReleaseRate: number | null;
  energyReleaseRatePerCrackAdvance: number | null;
  stressIntensityFactor: number | null;
  relativeErrorPercent: number | null;
  absoluteRelativeErrorPercent: number | null;
  withinReferenceTolerance: boolean | null;
}

export interface FractureSuccessiveContourComparison {
  fromContourId: string;
  toContourId: string;
  fromEnergyReleaseRate: number;
  toEnergyReleaseRate: number;
  difference: number;
  relativeChangePercent: number | null;
  reason?: string;
}

export interface FractureRefinementResult {
  id: string;
  meshSize: number;
  contours: FractureContourResult[];
  validContourCount: number;
  rejectedContourCount: number;
  meanEnergyReleaseRate: number | null;
  meanStressIntensityFactor: number | null;
  minEnergyReleaseRate: number | null;
  maxEnergyReleaseRate: number | null;
  rangeEnergyReleaseRate: number | null;
  rangePercent: number | null;
  meanRelativeErrorPercent: number | null;
  maxAbsoluteRelativeErrorPercent: number | null;
  spreadAssessable: boolean;
  spreadReason?: string;
  spreadWithinTolerance: boolean;
  referenceRecovered: boolean;
  referenceRecoveredReason?: string;
  successiveContourComparisons: FractureSuccessiveContourComparison[];
  findings: string[];
}

export interface FractureRefinementChange {
  fromRefinementId: string;
  toRefinementId: string;
  fromMeshSize: number;
  toMeshSize: number;
  fromMeanEnergyReleaseRate: number;
  toMeanEnergyReleaseRate: number;
  difference: number;
  relativeChangePercent: number;
}

export interface FractureRejectedContour {
  refinementId: string;
  contourId: string;
  reasons: string[];
}

export interface FractureBenchmarkReport {
  version: 1;
  geometry: {
    crackLength: number;
    plateWidth: number;
    thickness: number;
    elasticModulus: number;
    poissonRatio: number;
    condition: FractureCondition;
    remoteStress: number;
    alpha: number;
    geometryFactor: number;
    effectiveModulus: number;
    referenceStressIntensityFactor: number;
    referenceSource: "explicit" | "single-edge-tension";
    referenceEnergyReleaseRate: number;
  };
  refinements: FractureRefinementResult[];
  refinementTrend: Array<{
    refinementId: string;
    meshSize: number;
    validContourCount: number;
    rejectedContourCount: number;
    meanEnergyReleaseRate: number | null;
    meanStressIntensityFactor: number | null;
    meanRelativeErrorPercent: number | null;
    rangePercent: number | null;
    spreadWithinTolerance: boolean;
    referenceRecovered: boolean;
  }>;
  refinementChanges: FractureRefinementChange[];
  rejectedContours: FractureRejectedContour[];
  totalContourCount: number;
  rejectedContourCount: number;
  convergence: {
    assessable: boolean;
    reason?: string;
    allRefinementsReferenceRecovered: boolean;
    allContourSpreadsWithinTolerance: boolean;
    finestRefinementId: string | null;
    finestMeshSize: number | null;
    finestMeanEnergyReleaseRate: number | null;
    finestMeanStressIntensityFactor: number | null;
  };
  plotSvg: string;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const CONDITIONS: FractureCondition[] = ["planeStress", "planeStrain"];

function parseString(value: unknown, path: string, maxLength = 120): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 120): string | null {
  if (value === undefined) return null;
  return parseString(value, path, maxLength);
}
function parseBoolean(value: unknown, path: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean when given.`);
  return value;
}
function parseStringList(raw: unknown, path: string, maxItems = 100): string[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > maxItems) throw new Error(`${path} must be an array of up to ${maxItems} strings when given.`);
  const list = raw.map((item, index) => parseString(item, `${path}[${index}]`, 120));
  if (new Set(list).size !== list.length) throw new Error(`${path} repeats a value.`);
  return list;
}
function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function geometryFactorSingleEdgeTension(alpha: number): number {
  return 1.12 - 0.231 * alpha + 10.55 * alpha ** 2 - 21.72 * alpha ** 3 + 30.39 * alpha ** 4;
}

function fmt(value: number | null, digits = 6): string {
  if (value === null) return "n/a";
  if (value === 0) return "0";
  return Number(value.toPrecision(digits)).toExponential().replace("e+", "e");
}

function renderPlotSvg(rows: Array<{ id: string; meanG: number | null; minG: number | null; maxG: number | null }>, referenceG: number): string {
  const width = 560;
  const height = 220;
  const left = 64;
  const right = 24;
  const top = 26;
  const bottom = 46;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const values = rows.flatMap(row => [row.meanG ?? 0, row.minG ?? 0, row.maxG ?? 0]).concat(referenceG);
  const maxValue = Math.max(...values, 1e-30);
  const y = (value: number): number => top + plotH - (value / maxValue) * plotH;
  const slot = plotW / Math.max(rows.length, 1);
  const barW = Math.min(56, slot * 0.55);
  const bars = rows.map((row, index) => {
    const x = left + slot * index + (slot - barW) / 2;
    const mean = row.meanG ?? 0;
    const topY = y(mean);
    const barH = Math.max(0, y(0) - topY);
    const minY = row.minG === null ? null : y(row.minG);
    const maxY = row.maxG === null ? null : y(row.maxG);
    const spread = minY !== null && maxY !== null
      ? `<line x1="${round(x - 8)}" y1="${round(minY)}" x2="${round(x + barW + 8)}" y2="${round(minY)}" stroke="#555" stroke-width="1"/><line x1="${round(x - 8)}" y1="${round(maxY)}" x2="${round(x + barW + 8)}" y2="${round(maxY)}" stroke="#555" stroke-width="1"/><line x1="${round(x + barW / 2)}" y1="${round(minY)}" x2="${round(x + barW / 2)}" y2="${round(maxY)}" stroke="#555" stroke-width="1"/>`
      : "";
    return `<g><rect x="${round(x)}" y="${round(topY)}" width="${round(barW)}" height="${round(barH)}" fill="#3b82f6"/><text x="${round(x + barW / 2)}" y="${round(topY - 5)}" text-anchor="middle" font-size="10">${fmt(row.meanG, 3)}</text>${spread}<text x="${round(x + barW / 2)}" y="${height - bottom + 18}" text-anchor="middle" font-size="10">${escapeXml(row.id)}</text></g>`;
  }).join("");
  const refY = round(y(referenceG));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Fracture contour energy release rate convergence"><rect width="${width}" height="${height}" fill="#ffffff"/><line x1="${left}" y1="${top}" x2="${left}" y2="${height - bottom}" stroke="#333"/><line x1="${left}" y1="${height - bottom}" x2="${width - right}" y2="${height - bottom}" stroke="#333"/><line x1="${left}" y1="${refY}" x2="${width - right}" y2="${refY}" stroke="#dc2626" stroke-dasharray="4 3"/><text x="${left + 4}" y="${top - 10}" font-size="11">G (J/m²) — bars mean, whiskers contour range; dashed red = reference G</text>${bars}</svg>`;
}

export function evaluateFractureBenchmark(options: FractureBenchmarkOptions): FractureBenchmarkReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Fracture-benchmark arguments must be an object.");
  if (!options.geometry || typeof options.geometry !== "object" || Array.isArray(options.geometry)) throw new Error("geometry must be an object.");
  const geo = options.geometry as unknown as Record<string, unknown>;
  for (const key of ["crackLength", "plateWidth", "thickness", "elasticModulus", "remoteStress"] as const) {
    if (!positive(geo[key])) throw new Error(`geometry.${key} must be a positive finite number.`);
  }
  if (!finite(geo.poissonRatio) || geo.poissonRatio < 0 || geo.poissonRatio >= 0.5) throw new Error("geometry.poissonRatio must satisfy 0 <= nu < 0.5.");
  if (!CONDITIONS.includes(geo.condition as FractureCondition)) throw new Error("geometry.condition must be planeStress or planeStrain.");
  let referenceStressIntensity: number | null = null;
  if (geo.referenceStressIntensity !== undefined) {
    if (!positive(geo.referenceStressIntensity)) throw new Error("geometry.referenceStressIntensity must be a positive finite number when given.");
    referenceStressIntensity = geo.referenceStressIntensity;
  }
  const crackLength = geo.crackLength as number;
  const plateWidth = geo.plateWidth as number;
  const thickness = geo.thickness as number;
  const elasticModulus = geo.elasticModulus as number;
  const poissonRatio = geo.poissonRatio as number;
  const remoteStress = geo.remoteStress as number;
  const condition = geo.condition as FractureCondition;
  const alpha = crackLength / plateWidth;
  if (!(alpha > 0) || alpha > 0.6) throw new Error("geometry.crackLength/plateWidth must satisfy 0 < a/W <= 0.6 for the single-edge-tension geometry factor.");
  const geometryFactor = geometryFactorSingleEdgeTension(alpha);
  const referenceKI = referenceStressIntensity ?? geometryFactor * remoteStress * Math.sqrt(Math.PI * crackLength);
  const referenceSource: "explicit" | "single-edge-tension" = referenceStressIntensity !== null ? "explicit" : "single-edge-tension";
  const effectiveModulus = condition === "planeStress" ? elasticModulus : elasticModulus / (1 - poissonRatio ** 2);
  const referenceG = referenceKI ** 2 / effectiveModulus;

  const spreadTolerancePercent = options.spreadTolerancePercent === undefined ? 2 : options.spreadTolerancePercent;
  if (!nonNegative(spreadTolerancePercent)) throw new Error("spreadTolerancePercent must be a non-negative finite number.");
  const referenceTolerancePercent = options.referenceTolerancePercent === undefined ? 5 : options.referenceTolerancePercent;
  if (!nonNegative(referenceTolerancePercent)) throw new Error("referenceTolerancePercent must be a non-negative finite number.");

  if (!Array.isArray(options.refinements) || options.refinements.length < 1) throw new Error("refinements needs at least one refinement level.");
  if (options.refinements.length > 100) throw new Error("refinements is limited to 100 entries.");
  const refinementIds = new Set<string>();
  const meshSizes = new Set<number>();
  const refinements: FractureRefinementResult[] = [];
  const findings: string[] = [];
  const rejectedContours: FractureRejectedContour[] = [];
  let totalContourCount = 0;

  findings.push(`Single-edge-cracked plate: a = ${round(crackLength)} m, W = ${round(plateWidth)} m, alpha = ${round(alpha)}, geometry factor Y = ${round(geometryFactor)}, thickness = ${round(thickness)} m, remote stress = ${round(remoteStress)} Pa; reference K_I = ${round(referenceKI)} Pa√m (${referenceSource === "explicit" ? "explicit reference stress intensity" : "single-edge-tension geometry-factor polynomial"}), reference G = ${round(referenceG)} J/m².`);
  findings.push(`Plane condition ${condition}: effective modulus E' = ${round(effectiveModulus)} Pa (${condition === "planeStress" ? "E" : "E/(1 - nu²)"}); conversion K_I = sqrt(G E') with G = J for a stationary elastic crack.`);

  for (let rIndex = 0; rIndex < options.refinements.length; rIndex++) {
    const rawRef = options.refinements[rIndex];
    const path = `refinements[${rIndex}]`;
    if (!rawRef || typeof rawRef !== "object" || Array.isArray(rawRef)) throw new Error(`${path} must be an object.`);
    const record = rawRef as unknown as Record<string, unknown>;
    const id = parseOptionalString(record.id, `${path}.id`, 80) ?? `refinement-${rIndex + 1}`;
    if (refinementIds.has(id)) throw new Error(`Duplicate refinement id "${id}".`);
    refinementIds.add(id);
    if (!positive(record.meshSize)) throw new Error(`${path}.meshSize must be a positive finite number.`);
    const meshSize = record.meshSize as number;
    if (meshSizes.has(meshSize)) throw new Error(`refinements repeats meshSize ${meshSize}.`);
    meshSizes.add(meshSize);
    if (!Array.isArray(record.contours) || record.contours.length < 1) throw new Error(`${path}.contours needs at least one contour.`);
    if (record.contours.length > 500) throw new Error(`${path}.contours is limited to 500 entries.`);
    const contourIds = new Set<string>();
    const contourRows: FractureContourResult[] = [];
    const refinementFindings: string[] = [];
    const usable: Array<{ id: string; g: number; ki: number; relativeError: number }> = [];

    for (let cIndex = 0; cIndex < record.contours.length; cIndex++) {
      const rawContour = record.contours[cIndex];
      const cPath = `${path}.contours[${cIndex}]`;
      if (!rawContour || typeof rawContour !== "object" || Array.isArray(rawContour)) throw new Error(`${cPath} must be an object.`);
      const crecord = rawContour as unknown as Record<string, unknown>;
      const contourId = parseOptionalString(crecord.id, `${cPath}.id`, 80) ?? `contour-${cIndex + 1}`;
      if (contourIds.has(contourId)) throw new Error(`${path}.contours repeats id "${contourId}".`);
      contourIds.add(contourId);
      const touchesBoundary = parseBoolean(crecord.touchesBoundary, `${cPath}.touchesBoundary`);
      const boundaries = parseStringList(crecord.boundaries, `${cPath}.boundaries`);
      const touchesMaterialDiscontinuity = parseBoolean(crecord.touchesMaterialDiscontinuity, `${cPath}.touchesMaterialDiscontinuity`);
      const materialInterfaces = parseStringList(crecord.materialInterfaces, `${cPath}.materialInterfaces`);
      let rawG: number | null = null;
      if (crecord.energyReleaseRate === undefined || crecord.energyReleaseRate === null) {
        rawG = null;
      } else if (!finite(crecord.energyReleaseRate)) {
        throw new Error(`${cPath}.energyReleaseRate must be a finite number or null.`);
      } else if (crecord.energyReleaseRate < 0) {
        throw new Error(`${cPath}.energyReleaseRate must be non-negative.`);
      } else {
        rawG = crecord.energyReleaseRate as number;
      }
      const reasons: string[] = [];
      if (rawG === null) reasons.push("Contour energy-release-rate output is missing.");
      if (touchesBoundary) {
        reasons.push(boundaries.length > 0 ? `Contour intersects other boundary/boundaries: ${boundaries.join(", ")}.` : "Contour intersects another boundary.");
      } else if (boundaries.length > 0) {
        reasons.push(`Contour intersects other boundary/boundaries: ${boundaries.join(", ")}.`);
      }
      if (touchesMaterialDiscontinuity) {
        reasons.push(materialInterfaces.length > 0 ? `Contour intersects material discontinuity/interfaces: ${materialInterfaces.join(", ")}.` : "Contour intersects a material discontinuity.");
      } else if (materialInterfaces.length > 0) {
        reasons.push(`Contour intersects material discontinuity/interfaces: ${materialInterfaces.join(", ")}.`);
      }
      totalContourCount += 1;
      if (reasons.length > 0) {
        contourRows.push({
          id: contourId, index: cIndex, rawEnergyReleaseRate: rawG, valid: false, rejected: true, reasons,
          energyReleaseRate: null, energyReleaseRatePerCrackAdvance: null, stressIntensityFactor: null,
          relativeErrorPercent: null, absoluteRelativeErrorPercent: null, withinReferenceTolerance: null,
        });
        rejectedContours.push({ refinementId: id, contourId, reasons });
        refinementFindings.push(`Contour ${contourId} rejected: ${reasons.join(" ")}`);
        continue;
      }
      const g = rawG as number;
      const ki = Math.sqrt(g * effectiveModulus);
      const relativeError = ((ki - referenceKI) / referenceKI) * 100;
      const absError = Math.abs(relativeError);
      const within = absError <= referenceTolerancePercent;
      usable.push({ id: contourId, g, ki, relativeError });
      contourRows.push({
        id: contourId, index: cIndex, rawEnergyReleaseRate: g, valid: true, rejected: false, reasons: [],
        energyReleaseRate: round(g), energyReleaseRatePerCrackAdvance: round(g * thickness),
        stressIntensityFactor: round(ki), relativeErrorPercent: round(relativeError),
        absoluteRelativeErrorPercent: round(absError), withinReferenceTolerance: within,
      });
      if (!within) refinementFindings.push(`Contour ${contourId} recovered K_I = ${round(ki)} Pa√m vs reference ${round(referenceKI)} Pa√m (${round(absError)}% error; tolerance ${referenceTolerancePercent}%).`);
    }

    let meanG: number | null = null;
    let meanKI: number | null = null;
    let minG: number | null = null;
    let maxG: number | null = null;
    let rangeG: number | null = null;
    let rangePercent: number | null = null;
    let meanRelativeError: number | null = null;
    let maxAbsError: number | null = null;
    let spreadAssessable = false;
    let spreadReason: string | undefined;
    let spreadWithinTolerance = false;
    let referenceRecovered = false;
    let referenceRecoveredReason: string | undefined;
    if (usable.length === 0) {
      spreadReason = "No usable contours; contour spread and reference recovery are unavailable.";
      referenceRecoveredReason = "No usable contour recovery is available; all contours were rejected or missing output.";
      refinementFindings.push(`${id}: no usable contours; rejected ${contourRows.length - usable.length}.`);
    } else {
      const gs = usable.map(item => item.g);
      const kis = usable.map(item => item.ki);
      meanG = gs.reduce((sum, value) => sum + value, 0) / gs.length;
      meanKI = kis.reduce((sum, value) => sum + value, 0) / kis.length;
      minG = Math.min(...gs);
      maxG = Math.max(...gs);
      rangeG = maxG - minG;
      rangePercent = meanG > 0 ? (rangeG / meanG) * 100 : null;
      meanRelativeError = ((meanKI - referenceKI) / referenceKI) * 100;
      maxAbsError = Math.max(...usable.map(item => Math.abs(item.relativeError)));
      spreadAssessable = usable.length >= 2;
      if (spreadAssessable) {
        spreadWithinTolerance = rangePercent !== null && rangePercent <= spreadTolerancePercent;
        if (!spreadWithinTolerance && rangePercent !== null) {
          refinementFindings.push(`${id}: contour spread ${round(rangePercent)}% exceeds tolerance ${spreadTolerancePercent}% (mean G ${round(meanG)} J/m², range ${round(minG)}–${round(maxG)}).`);
        }
      } else {
        spreadReason = "At least two usable contours are required to assess contour spread.";
        spreadWithinTolerance = false;
        refinementFindings.push(`${id}: only ${usable.length} usable contour; at least two are required to assess contour spread.`);
      }
      referenceRecovered = Math.abs(meanRelativeError) <= referenceTolerancePercent;
      if (!referenceRecovered) {
        referenceRecoveredReason = `Mean recovered K_I differs from reference by ${round(meanRelativeError)}% (tolerance ${referenceTolerancePercent}%).`;
        refinementFindings.push(`${id}: ${referenceRecoveredReason}`);
      }
      refinementFindings.push(`${id} (h = ${round(meshSize)}): ${usable.length} usable contour(s), ${contourRows.length - usable.length} rejected; mean G = ${round(meanG)} J/m², mean K_I = ${round(meanKI)} Pa√m (${round(meanRelativeError)}% vs reference), spread ${rangePercent === null ? "n/a" : `${round(rangePercent)}%`}, recovered = ${referenceRecovered}.`);
    }
    const successiveContourComparisons: FractureSuccessiveContourComparison[] = [];
    for (let i = 1; i < usable.length; i++) {
      const from = usable[i - 1];
      const to = usable[i];
      const diff = to.g - from.g;
      let relative: number | null = null;
      let reason: string | undefined;
      const denom = Math.max(Math.abs(from.g), Math.abs(to.g));
      if (denom <= 1e-12) reason = "Both energy release rates are near zero; relative change is undefined.";
      else relative = (diff / denom) * 100;
      successiveContourComparisons.push({
        fromContourId: from.id, toContourId: to.id,
        fromEnergyReleaseRate: round(from.g), toEnergyReleaseRate: round(to.g),
        difference: round(diff), relativeChangePercent: relative === null ? null : round(relative),
        ...(reason ? { reason } : {}),
      });
    }
    refinements.push({
      id, meshSize: round(meshSize), contours: contourRows,
      validContourCount: usable.length, rejectedContourCount: contourRows.length - usable.length,
      meanEnergyReleaseRate: meanG === null ? null : round(meanG),
      meanStressIntensityFactor: meanKI === null ? null : round(meanKI),
      minEnergyReleaseRate: minG === null ? null : round(minG),
      maxEnergyReleaseRate: maxG === null ? null : round(maxG),
      rangeEnergyReleaseRate: rangeG === null ? null : round(rangeG),
      rangePercent: rangePercent === null ? null : round(rangePercent),
      meanRelativeErrorPercent: meanRelativeError === null ? null : round(meanRelativeError),
      maxAbsoluteRelativeErrorPercent: maxAbsError === null ? null : round(maxAbsError),
      spreadAssessable, ...(spreadReason ? { spreadReason } : {}),
      spreadWithinTolerance,
      referenceRecovered, ...(referenceRecoveredReason ? { referenceRecoveredReason } : {}),
      successiveContourComparisons,
      findings: refinementFindings,
    });
    findings.push(...refinementFindings);
  }

  const refinementTrend = refinements.map(row => ({
    refinementId: row.id,
    meshSize: row.meshSize,
    validContourCount: row.validContourCount,
    rejectedContourCount: row.rejectedContourCount,
    meanEnergyReleaseRate: row.meanEnergyReleaseRate,
    meanStressIntensityFactor: row.meanStressIntensityFactor,
    meanRelativeErrorPercent: row.meanRelativeErrorPercent,
    rangePercent: row.rangePercent,
    spreadWithinTolerance: row.spreadWithinTolerance,
    referenceRecovered: row.referenceRecovered,
  }));
  const sortedCoarseToFine = [...refinements].sort((a, b) => b.meshSize - a.meshSize);
  const refinementChanges: FractureRefinementChange[] = [];
  for (let i = 1; i < sortedCoarseToFine.length; i++) {
    const from = sortedCoarseToFine[i - 1];
    const to = sortedCoarseToFine[i];
    if (from.meanEnergyReleaseRate === null || to.meanEnergyReleaseRate === null) continue;
    const difference = to.meanEnergyReleaseRate - from.meanEnergyReleaseRate;
    const denom = Math.max(Math.abs(from.meanEnergyReleaseRate), Math.abs(to.meanEnergyReleaseRate));
    const relative = denom <= 1e-12 ? 0 : (difference / denom) * 100;
    refinementChanges.push({
      fromRefinementId: from.id, toRefinementId: to.id,
      fromMeshSize: from.meshSize, toMeshSize: to.meshSize,
      fromMeanEnergyReleaseRate: from.meanEnergyReleaseRate, toMeanEnergyReleaseRate: to.meanEnergyReleaseRate,
      difference: round(difference), relativeChangePercent: round(relative),
    });
    if (Math.abs(relative) > spreadTolerancePercent) {
      findings.push(`Refinement change ${from.id} → ${to.id} (h ${from.meshSize} → ${to.meshSize}): mean G changed by ${round(relative)}% (${round(difference)} J/m²), exceeding spread tolerance ${spreadTolerancePercent}%.`);
    } else {
      findings.push(`Refinement change ${from.id} → ${to.id} (h ${from.meshSize} → ${to.meshSize}): mean G changed by ${round(relative)}% (${round(difference)} J/m²) within spread tolerance ${spreadTolerancePercent}%.`);
    }
  }

  const usableRefinements = refinements.filter(row => row.validContourCount > 0);
  const allRefinementsReferenceRecovered = refinements.length > 0 && refinements.every(row => row.referenceRecovered);
  const allContourSpreadsWithinTolerance = refinements.length > 0 && refinements.every(row => row.spreadWithinTolerance);
  const finest = sortedCoarseToFine[sortedCoarseToFine.length - 1] ?? null;
  let convergenceAssessable = false;
  let convergenceReason: string | undefined;
  if (usableRefinements.length === 0) convergenceReason = "No usable contours were supplied; convergence is unavailable.";
  else if (refinements.length < 2) convergenceReason = "At least two refinement levels are required to assess convergence.";
  else convergenceAssessable = true;
  if (!convergenceAssessable && convergenceReason) findings.push(`Convergence not assessable: ${convergenceReason}`);
  else findings.push(`Refinement convergence: ${refinements.length} level(s); all reference recovered = ${allRefinementsReferenceRecovered}, all contour spreads within ${spreadTolerancePercent}% = ${allContourSpreadsWithinTolerance}; finest ${finest?.id ?? "n/a"} mean G = ${finest?.meanEnergyReleaseRate === null || finest?.meanEnergyReleaseRate === undefined ? "n/a" : round(finest.meanEnergyReleaseRate)} J/m², mean K_I = ${finest?.meanStressIntensityFactor === null || finest?.meanStressIntensityFactor === undefined ? "n/a" : round(finest.meanStressIntensityFactor)} Pa√m.`);
  if (rejectedContours.length > 0) findings.push(`${rejectedContours.length} of ${totalContourCount} contour(s) rejected: ${rejectedContours.map(item => `${item.refinementId}/${item.contourId}`).join(", ")}.`);

  const plotSvg = renderPlotSvg(
    refinements.map(row => ({ id: row.id, meanG: row.meanEnergyReleaseRate, minG: row.minEnergyReleaseRate, maxG: row.maxEnergyReleaseRate })),
    referenceG,
  );

  return {
    version: 1,
    geometry: {
      crackLength: round(crackLength), plateWidth: round(plateWidth), thickness: round(thickness),
      elasticModulus: round(elasticModulus), poissonRatio, condition, remoteStress: round(remoteStress),
      alpha: round(alpha), geometryFactor: round(geometryFactor), effectiveModulus: round(effectiveModulus),
      referenceStressIntensityFactor: round(referenceKI), referenceSource,
      referenceEnergyReleaseRate: round(referenceG),
    },
    refinements, refinementTrend, refinementChanges, rejectedContours,
    totalContourCount, rejectedContourCount: rejectedContours.length,
    convergence: {
      assessable: convergenceAssessable, ...(convergenceReason ? { reason: convergenceReason } : {}),
      allRefinementsReferenceRecovered, allContourSpreadsWithinTolerance,
      finestRefinementId: finest?.id ?? null, finestMeshSize: finest?.meshSize ?? null,
      finestMeanEnergyReleaseRate: finest?.meanEnergyReleaseRate ?? null,
      finestMeanStressIntensityFactor: finest?.meanStressIntensityFactor ?? null,
    },
    plotSvg,
    findings: [...new Set(findings)],
    formula: "Stationary elastic crack: G = J for contour values given in J/m²; total energy release rate per unit crack advance = G × thickness. Effective modulus: E' = E for plane stress, E' = E/(1 - ν²) for plane strain. Mode-I conversion K_I = sqrt(G E'). Reference single-edge-cracked tension field: Y(α) = 1.12 - 0.231α + 10.55α² - 21.72α³ + 30.39α⁴ with α = a/W ≤ 0.6, K_I,ref = Y σ_remote sqrt(π a) (or an explicit referenceStressIntensity when given), G_ref = K_I,ref² / E'. Relative error = 100 × (K_I - K_I,ref)/K_I,ref. Contour spread percent = 100 × (max G - min G)/mean G over usable contours (requires at least two usable contours). Successive contour comparison = difference and relative change = 100 × (G_next - G_prev)/max(|G_prev|, |G_next|). Refinements are sorted coarse→fine by descending meshSize for refinement changes (relative change = 100 × (G_fine - G_coarse)/max(|G_fine|, |G_coarse|)).",
    assumptions: [
      "The crack is stationary and open under linear-elastic mode-I loading; the supplied contour values are supported contour-integral output (energy release rate J per unit crack area in J/m², taken as G = J for an elastic crack).",
      "The geometry is a single-edge-cracked plate in remote tension. Unless an explicit referenceStressIntensity is supplied, the reference K_I uses the standard polynomial geometry factor Y(α) for 0 < α = a/W ≤ 0.6; outside that range the tool refuses input rather than extrapolating the polynomial.",
      "The reference stress intensity factor depends on geometry and remote stress, while the J → K_I conversion depends on the declared plane condition: E' = E for plane stress and E' = E/(1 - ν²) for plane strain. Using the wrong condition is intentionally visible as a shifted recovered K_I.",
      "Contours explicitly flagged as touching another boundary (touchesBoundary or boundaries) or a material discontinuity (touchesMaterialDiscontinuity or materialInterfaces), or with missing energy-release-rate output, are rejected with reasons and excluded from every statistic and comparison.",
      "Contour order is the supplied order within a refinement, and refinement convergence sorts levels coarse→fine by descending meshSize; spread tolerance compares contour range and refinement changes as percentages of the relevant mean/max magnitude.",
      "Contour spread needs at least two usable contours in a refinement; with fewer the spread is marked unassessable with a reason and does not count as within tolerance.",
    ],
    exclusions: [
      "No finite-element solve, contour-integral numerical quadrature, crack-tip mesh generator or domain-integral computation is performed; caller-supplied contour energy-release-rate values are evaluated and compared.",
      "Only stationary mode-I elastic cracks in a single-edge-cracked tension plate are approximated by the built-in reference; mixed-mode, cohesive, elasto-plastic, dynamic, thermal and finite-deformation fracture are outside scope.",
      "No crack-growth or fatigue law is applied, and energy release rate per unit crack advance (G × thickness) is not integrated over a growth path.",
      "Contours touching boundaries/material interfaces are rejected rather than corrected (no path relocation or domain exclusion is attempted); missing values are never interpolated or inferred from other contours.",
      "The inline SVG is a deterministic summary of supplied mean energy-release-rate values with min/max contour whiskers and the reference dashed line; it is not a fitted convergence-rate law and contains no external assets or scripts.",
    ],
  };
}

export function fractureBenchmarkTool(): AppTool {
  return {
    name: "app__run_fracture_benchmark",
    description:
      "Read-only fracture-mechanics benchmark over explicit stationary edge-crack contour-integral output. Evaluates a single-edge-cracked tension plate (a/W ≤ 0.6, thickness, E, nu, planeStress/planeStrain, remote stress) with the finite-width geometry-factor reference or an explicit reference stress intensity factor; converts contour energy release rates G=J to mode-I K_I = sqrt(G E') using E for plane stress and E/(1-ν²) for plane strain; compares successive contours and coarse-to-fine refinement levels; rejects contours that touch other boundaries or material discontinuities (or have missing output) with reasons; reports residual spread, reference recovery, rejected contours, convergence summary, findings, formula, assumptions, exclusions and an inline SVG convergence plot. Never solves or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["geometry", "refinements"],
      properties: {
        spreadTolerancePercent: { type: "number", minimum: 0 },
        referenceTolerancePercent: { type: "number", minimum: 0 },
        geometry: {
          type: "object", additionalProperties: false, required: ["crackLength", "plateWidth", "thickness", "elasticModulus", "poissonRatio", "condition", "remoteStress"],
          properties: {
            crackLength: { type: "number", exclusiveMinimum: 0 },
            plateWidth: { type: "number", exclusiveMinimum: 0 },
            thickness: { type: "number", exclusiveMinimum: 0 },
            elasticModulus: { type: "number", exclusiveMinimum: 0 },
            poissonRatio: { type: "number", minimum: 0, exclusiveMaximum: 0.5 },
            condition: { type: "string", enum: ["planeStress", "planeStrain"] },
            remoteStress: { type: "number", exclusiveMinimum: 0 },
            referenceStressIntensity: { type: "number", exclusiveMinimum: 0 },
          },
        },
        refinements: {
          type: "array", minItems: 1, maxItems: 100,
          items: {
            type: "object", additionalProperties: false, required: ["meshSize", "contours"],
            properties: {
              id: { type: "string", minLength: 1 },
              meshSize: { type: "number", exclusiveMinimum: 0 },
              contours: {
                type: "array", minItems: 1, maxItems: 500,
                items: {
                  type: "object", additionalProperties: false,
                  properties: {
                    id: { type: "string", minLength: 1 },
                    energyReleaseRate: { type: ["number", "null"] },
                    touchesBoundary: { type: "boolean" },
                    boundaries: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
                    touchesMaterialDiscontinuity: { type: "boolean" },
                    materialInterfaces: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
                  },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateFractureBenchmark(args as unknown as FractureBenchmarkOptions),
  };
}
