/**
 * Nonmatching interface verification (pure, Electron-free).
 *
 * Inspects source and target interface patches before solving: facet areas,
 * orientations/unit normals, unit declarations, geometric overlap and
 * uncovered/unmapped areas computed by 2D triangle clipping in the common
 * interface plane, and mapping weight coverage. Tests a declared source-to-
 * target mapping matrix for constant and linear coordinate reproduction, and
 * for conservation of traction resultant force, moment about an origin and
 * interface work (traction · velocity). Consistent row-normalized mappings
 * target point-value reproduction, while conservative area-weighted mappings
 * target integral/resultant/work conservation; the report prints both check
 * families separately and names failed tests with tolerances. An in-plane
 * offset patch reduces overlap and reports its uncovered area/fractions.
 * Nothing is solved or written.
 */
import type { AppTool } from "../chat/appTools";
import { interfaceOverlapKernel } from "./kkssCore";

type Vec3 = [number, number, number];
type Vec2 = [number, number];
export interface InterfaceFacetInput {
  id?: string;
  nodes: Vec3[];
  traction?: Vec3;
  velocity?: Vec3;
}
export interface InterfacePatchUnits {
  length?: string;
  traction?: string;
}
export interface InterfacePatchInput {
  units?: InterfacePatchUnits;
  referenceNormal?: Vec3;
  facets: InterfaceFacetInput[];
}
export interface InterfaceMappingInput {
  method: "consistent" | "conservative";
  transfers: Array<{ target: string; weights: Array<{ source: string; weight: number }> }>;
}
export interface NonmatchingInterfaceOptions {
  source: InterfacePatchInput;
  target: InterfacePatchInput;
  mapping: InterfaceMappingInput;
  tolerance?: number;
  normalTolerance?: number;
  origin?: Vec3;
}
interface ParsedFacet {
  id: string;
  nodes: Vec3[];
  area: number;
  centroid: Vec3;
  unitNormal: Vec3;
  traction: Vec3 | null;
  velocity: Vec3 | null;
  triangles: Array<[Vec3, Vec3, Vec3]>;
}
interface ParsedPatch {
  id: "source" | "target";
  units: InterfacePatchUnits;
  referenceNormal: Vec3;
  patchNormal: Vec3;
  totalArea: number;
  facets: ParsedFacet[];
  flippedFacetIds: string[];
  localBasis: { e1: Vec3; e2: Vec3; origin: Vec3 };
}
interface ReproductionCheck {
  passed: boolean;
  tolerance: number;
  maxError: number;
  worstTarget: string | null;
  failedTargets: Array<{ target: string; error: number; expected?: number; actual?: number }>;
}
interface LinearReproduction extends ReproductionCheck {
  absoluteTolerance: number;
  characteristicLength: number;
  maxAbsoluteError: number;
  maxRelativeError: number;
  axisMaxError: [number, number, number];
}
interface VectorConservation {
  available: boolean;
  reason?: string;
  source: Vec3 | null;
  target: Vec3 | null;
  residual: Vec3 | null;
  residualMagnitude: number | null;
  sourceMagnitude: number | null;
  targetMagnitude: number | null;
  relativeResidual: number | null;
  passed: boolean | null;
}
interface ScalarConservation {
  available: boolean;
  reason?: string;
  source: number | null;
  target: number | null;
  residual: number | null;
  relativeResidual: number | null;
  passed: boolean | null;
}
export interface PatchSummary {
  id: "source" | "target";
  units: InterfacePatchUnits;
  facetCount: number;
  totalArea: number;
  referenceNormal: Vec3;
  patchNormal: Vec3;
  flippedFacetIds: string[];
  facets: Array<{ id: string; area: number; centroid: Vec3; unitNormal: Vec3; mapped: boolean }>;
}
export interface NonmatchingInterfaceReport {
  version: 1;
  settings: { tolerance: number; normalTolerance: number; origin: Vec3; method: "consistent" | "conservative" };
  source: PatchSummary;
  target: PatchSummary;
  units: {
    status: "match" | "mismatch" | "undeclared" | "partial";
    compatible: boolean;
    mismatches: string[];
    findings: string[];
  };
  normals: {
    sourcePatchNormal: Vec3;
    targetPatchNormal: Vec3;
    alignment: number;
    aligned: boolean;
    flippedFacetIds: { source: string[]; target: string[] };
  };
  coverage: {
    sourceArea: number;
    targetArea: number;
    overlapArea: number;
    uncoveredSourceArea: number;
    uncoveredTargetArea: number;
    sourceCoveredFraction: number;
    targetCoveredFraction: number;
    unmappedSourceFacets: Array<{ id: string; area: number; overlapArea: number; coveredFraction: number }>;
    unmappedTargetFacets: Array<{ id: string; area: number; overlapArea: number; coveredFraction: number }>;
    planeSeparation: number;
    complete: boolean;
  };
  mapping: {
    method: "consistent" | "conservative";
    targetRows: number;
    referencedSourceCount: number;
    unmappedTargets: string[];
    unmappedSources: string[];
    complete: boolean;
    rowSums: Array<{ target: string; rowSum: number }>;
  };
  constantReproduction: ReproductionCheck;
  linearReproduction: LinearReproduction;
  conservation: {
    force: VectorConservation;
    moment: VectorConservation;
    work: ScalarConservation;
    passed: boolean | null;
    reasons: string[];
  };
  allChecksPassed: boolean;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const roundVec = (v: Vec3): Vec3 => [round(v[0]), round(v[1]), round(v[2])];
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
const norm = (a: Vec3): number => Math.sqrt(dot(a, a));
const ZERO: Vec3 = [0, 0, 0];
const sub2 = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const cross2 = (a: Vec2, b: Vec2): number => a[0] * b[1] - a[1] * b[0];

function parseVec3(raw: unknown, path: string): Vec3 {
  if (!Array.isArray(raw) || raw.length !== 3) throw new Error(`${path} must be an array of 3 finite numbers.`);
  return raw.map((value, index) => {
    if (!finite(value)) throw new Error(`${path}[${index}] must be a finite number.`);
    return value as number;
  }) as Vec3;
}
function parseId(raw: unknown, path: string, fallback: string): string {
  if (raw === undefined) return fallback;
  if (typeof raw !== "string" || !raw.trim() || raw.length > 120) throw new Error(`${path} must be a non-empty string up to 120 characters when given.`);
  return raw.trim();
}
function parseFacet(raw: unknown, path: string, fallbackId: string): ParsedFacet {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
  const record = raw as unknown as Record<string, unknown>;
  const id = parseId(record.id, `${path}.id`, fallbackId);
  if (!Array.isArray(record.nodes) || record.nodes.length < 3 || record.nodes.length > 8) throw new Error(`${path}.nodes must contain 3 to 8 points [x, y, z].`);
  const nodes = record.nodes.map((node, nodeIndex) => parseVec3(node, `${path}.nodes[${nodeIndex}]`));
  const traction = record.traction === undefined ? null : parseVec3(record.traction, `${path}.traction`);
  const velocity = record.velocity === undefined ? null : parseVec3(record.velocity, `${path}.velocity`);
  const triangles: Array<[Vec3, Vec3, Vec3]> = [];
  let areaSum = 0;
  let centroidAccum: Vec3 = ZERO;
  let areaVector: Vec3 = ZERO;
  for (let i = 1; i + 1 < nodes.length; i++) {
    const p0 = nodes[0], p1 = nodes[i], p2 = nodes[i + 1];
    const triCross = cross(sub(p1, p0), sub(p2, p0));
    const area = 0.5 * norm(triCross);
    const characteristic = Math.max(1, norm(sub(p1, p0)), norm(sub(p2, p0)));
    if (area <= 1e-14 * characteristic * characteristic) continue;
    const centroid = scale(add(add(p0, p1), p2), 1 / 3);
    areaSum += area;
    centroidAccum = add(centroidAccum, scale(centroid, area));
    areaVector = add(areaVector, scale(triCross, 0.5));
    triangles.push([p0, p1, p2]);
  }
  if (!(areaSum > 0) || norm(areaVector) <= 1e-15) throw new Error(`${path} has zero area.`);
  const unitNormal = scale(areaVector, 1 / norm(areaVector));
  const centroid = scale(centroidAccum, 1 / areaSum);
  return { id, nodes, area: areaSum, centroid, unitNormal, traction, velocity, triangles };
}
function parsePatch(raw: unknown, id: "source" | "target"): ParsedPatch {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${id} must be an object.`);
  const record = raw as unknown as Record<string, unknown>;
  if (!Array.isArray(record.facets) || record.facets.length < 1) throw new Error(`${id}.facets needs at least one facet.`);
  if (record.facets.length > 2000) throw new Error(`${id}.facets is limited to 2000 entries.`);
  const seenIds = new Set<string>();
  const facets = record.facets.map((item, index) => {
    const facet = parseFacet(item, `${id}.facets[${index}]`, `facet-${index + 1}`);
    if (seenIds.has(facet.id)) throw new Error(`${id}.facets has duplicate id "${facet.id}".`);
    seenIds.add(facet.id);
    return facet;
  });
  let units: InterfacePatchUnits = {};
  if (record.units !== undefined) {
    if (!record.units || typeof record.units !== "object" || Array.isArray(record.units)) throw new Error(`${id}.units must be an object when given.`);
    const unitRecord = record.units as unknown as Record<string, unknown>;
    for (const key of Object.keys(unitRecord)) {
      if (key !== "length" && key !== "traction") throw new Error(`${id}.units supports length and traction only.`);
    }
    for (const key of ["length", "traction"] as const) {
      if (unitRecord[key] !== undefined) {
        if (typeof unitRecord[key] !== "string" || !unitRecord[key]!.trim() || (unitRecord[key] as string).length > 40) throw new Error(`${id}.units.${key} must be a non-empty string up to 40 characters when given.`);
        units = { ...units, [key]: (unitRecord[key] as string).trim() };
      }
    }
  }
  let referenceNormal: Vec3;
  if (record.referenceNormal !== undefined) {
    const parsed = parseVec3(record.referenceNormal, `${id}.referenceNormal`);
    const length = norm(parsed);
    if (!(length > 1e-15)) throw new Error(`${id}.referenceNormal must be a non-zero vector.`);
    referenceNormal = scale(parsed, 1 / length);
  } else {
    let areaSum: Vec3 = ZERO;
    let total = 0;
    for (const facet of facets) {
      areaSum = add(areaSum, scale(facet.unitNormal, facet.area));
      total += facet.area;
    }
    const avg = total > 0 ? scale(areaSum, 1 / total) : ZERO;
    const avgNorm = norm(avg);
    referenceNormal = avgNorm > 1e-12 ? scale(avg, 1 / avgNorm) : facetFirstNormal(facets);
  }
  let totalArea = 0;
  let areaSum: Vec3 = ZERO;
  for (const facet of facets) {
    totalArea += facet.area;
    areaSum = add(areaSum, scale(facet.unitNormal, facet.area));
  }
  const sumNorm = norm(areaSum);
  const patchNormal = sumNorm > 1e-12 ? scale(areaSum, 1 / sumNorm)
    : scale(facets.reduce((acc, facet) => add(acc, facet.unitNormal), ZERO), 1 / Math.max(1e-12, norm(facets.reduce((acc, facet) => add(acc, facet.unitNormal), ZERO))));
  const flippedFacetIds = facets.filter(facet => dot(facet.unitNormal, referenceNormal) < 0).map(facet => facet.id);
  const { e1, e2 } = planeBasis(patchNormal);
  const origin = facets[0].centroid;
  return { id, units, referenceNormal, patchNormal, totalArea, facets, flippedFacetIds, localBasis: { e1, e2, origin } };
}
function facetFirstNormal(facets: ParsedFacet[]): Vec3 {
  return [...facets].sort((a, b) => b.area - a.area)[0].unitNormal;
}
function planeBasis(normal: Vec3): { e1: Vec3; e2: Vec3 } {
  const helper: Vec3 = Math.abs(normal[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const e1raw = cross(normal, helper);
  const e1 = scale(e1raw, 1 / norm(e1raw));
  const e2 = cross(normal, e1);
  return { e1, e2 };
}
function project2d(point: Vec3, basis: { e1: Vec3; e2: Vec3; origin: Vec3 }): Vec2 {
  const relative = sub(point, basis.origin);
  return [dot(relative, basis.e1), dot(relative, basis.e2)];
}
function clipPolygonEdge(polygon: Vec2[], a: Vec2, b: Vec2): Vec2[] {
  if (polygon.length === 0) return [];
  const output: Vec2[] = [];
  const eps = 1e-14;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i], q = polygon[(i + 1) % polygon.length];
    const dp = cross2(sub2(b, a), sub2(p, a));
    const dq = cross2(sub2(b, a), sub2(q, a));
    const insideP = dp >= -eps, insideQ = dq >= -eps;
    if (insideP) output.push(p);
    if (insideP !== insideQ) {
      const denominator = dp - dq;
      if (Math.abs(denominator) > 1e-30) {
        const t = dp / denominator;
        output.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
  }
  return output;
}
function polygonSignedArea2(polygon: Vec2[]): number {
  let area2 = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    area2 += a[0] * b[1] - a[1] * b[0];
  }
  return area2;
}
function polygonIntersectionArea(subject: Vec2[], clipInput: Vec2[]): number {
  let output = subject;
  const clip = polygonSignedArea2(clipInput) < 0 ? [...clipInput].reverse() : clipInput;
  for (let i = 0; i < clip.length && output.length > 0; i++) {
    output = clipPolygonEdge(output, clip[i], clip[(i + 1) % clip.length]);
  }
  if (output.length < 3) return 0;
  let area2 = 0;
  for (let i = 0; i < output.length; i++) {
    const a = output[i], b = output[(i + 1) % output.length];
    area2 += a[0] * b[1] - a[1] * b[0];
  }
  return Math.abs(area2) / 2;
}
function triangleIntersectionArea(a: [Vec3, Vec3, Vec3], b: [Vec3, Vec3, Vec3], basis: { e1: Vec3; e2: Vec3; origin: Vec3 }): number {
  const subject = a.map(point => project2d(point, basis)) as Vec2[];
  const clip = b.map(point => project2d(point, basis)) as Vec2[];
  return polygonIntersectionArea(subject, clip);
}
function facetOverlapArea(source: ParsedFacet, target: ParsedFacet, basis: { e1: Vec3; e2: Vec3; origin: Vec3 }): number {
  let area = 0;
  for (const st of source.triangles) for (const tt of target.triangles) area += triangleIntersectionArea(st, tt, basis);
  return area;
}

export interface InterfaceOverlapResult {
  overlapArea: number;
  sourceFacetOverlap: number[];
  targetFacetOverlap: number[];
}

type InterfaceTriangles = ReadonlyArray<ReadonlyArray<[Vec3, Vec3, Vec3]>>;

/** TypeScript oracle/fallback for the interface overlap sweep. */
export function interfaceOverlapTs(
  sourceTriangles: InterfaceTriangles,
  targetTriangles: InterfaceTriangles,
  basis: { e1: Vec3; e2: Vec3; origin: Vec3 },
): InterfaceOverlapResult {
  const sourceFacetOverlap = new Array<number>(sourceTriangles.length).fill(0);
  const targetFacetOverlap = new Array<number>(targetTriangles.length).fill(0);
  let overlapArea = 0;
  for (let f = 0; f < sourceTriangles.length; f++) {
    let facetTotal = 0;
    for (let g = 0; g < targetTriangles.length; g++) {
      let area = 0;
      for (const st of sourceTriangles[f]) for (const tt of targetTriangles[g]) area += triangleIntersectionArea(st, tt, basis);
      facetTotal += area;
      targetFacetOverlap[g] += area;
      overlapArea += area;
    }
    sourceFacetOverlap[f] = facetTotal;
  }
  return { overlapArea, sourceFacetOverlap, targetFacetOverlap };
}

function interfaceOverlapWasm(
  sourceTriangles: InterfaceTriangles,
  targetTriangles: InterfaceTriangles,
  basis: { e1: Vec3; e2: Vec3; origin: Vec3 },
): InterfaceOverlapResult | undefined {
  const ns = sourceTriangles.length, nt = targetTriangles.length;
  const sourceCounts = sourceTriangles.map(triangles => triangles.length);
  const targetCounts = targetTriangles.map(triangles => triangles.length);
  const nst = sourceCounts.reduce((sum, count) => sum + count, 0);
  const ntt = targetCounts.reduce((sum, count) => sum + count, 0);
  const input = new Float64Array(9 + (ns + 1) + (nt + 1) + (nst + ntt) * 9);
  let offset = 0;
  input.set([...basis.e1, ...basis.e2, ...basis.origin], offset); offset += 9;
  let running = 0;
  input[offset++] = 0;
  for (const count of sourceCounts) { running += count; input[offset++] = running; }
  running = 0;
  input[offset++] = 0;
  for (const count of targetCounts) { running += count; input[offset++] = running; }
  for (const triangles of sourceTriangles) for (const triangle of triangles) for (const point of triangle) {
    input[offset++] = point[0]; input[offset++] = point[1]; input[offset++] = point[2];
  }
  for (const triangles of targetTriangles) for (const triangle of triangles) for (const point of triangle) {
    input[offset++] = point[0]; input[offset++] = point[1]; input[offset++] = point[2];
  }
  const out = interfaceOverlapKernel(input, ns, nt, nst, ntt);
  if (!out || out.length !== 1 + ns + nt) return undefined;
  return {
    overlapArea: out[0],
    sourceFacetOverlap: Array.from(out.subarray(1, 1 + ns)),
    targetFacetOverlap: Array.from(out.subarray(1 + ns, 1 + ns + nt)),
  };
}

export function interfaceOverlap(
  sourceTriangles: InterfaceTriangles,
  targetTriangles: InterfaceTriangles,
  basis: { e1: Vec3; e2: Vec3; origin: Vec3 },
): InterfaceOverlapResult {
  return interfaceOverlapWasm(sourceTriangles, targetTriangles, basis) ?? interfaceOverlapTs(sourceTriangles, targetTriangles, basis);
}

function unavailableVector(reason: string): VectorConservation {
  return {
    available: false, reason, source: null, target: null, residual: null,
    residualMagnitude: null, sourceMagnitude: null, targetMagnitude: null,
    relativeResidual: null, passed: null,
  };
}
function unavailableScalar(reason: string): ScalarConservation {
  return { available: false, reason, source: null, target: null, residual: null, relativeResidual: null, passed: null };
}

export function verifyNonmatchingInterface(options: NonmatchingInterfaceOptions): NonmatchingInterfaceReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Nonmatching interface arguments must be an object.");
  const tolerance = options.tolerance === undefined ? 1e-6 : options.tolerance;
  if (!nonNegative(tolerance)) throw new Error("tolerance must be a non-negative finite number.");
  const normalTolerance = options.normalTolerance === undefined ? 0.9 : options.normalTolerance;
  if (!finite(normalTolerance) || normalTolerance < -1 || normalTolerance > 1) throw new Error("normalTolerance must be a finite number in [-1, 1].");
  const origin = options.origin === undefined ? ZERO : parseVec3(options.origin, "origin");
  const source = parsePatch(options.source, "source");
  const target = parsePatch(options.target, "target");
  if (!options.mapping || typeof options.mapping !== "object" || Array.isArray(options.mapping)) throw new Error("mapping must be an object.");
  const mappingRecord = options.mapping as unknown as Record<string, unknown>;
  if (mappingRecord.method !== "consistent" && mappingRecord.method !== "conservative") throw new Error("mapping.method must be consistent or conservative.");
  const method = mappingRecord.method as "consistent" | "conservative";
  if (!Array.isArray(mappingRecord.transfers) || mappingRecord.transfers.length < 1) throw new Error("mapping.transfers needs at least one target row.");
  if (mappingRecord.transfers.length > 5000) throw new Error("mapping.transfers is limited to 5000 rows.");
  const sourceIds = new Set(source.facets.map(facet => facet.id));
  const targetById = new Map(target.facets.map(facet => [facet.id, facet]));
  const seenTargets = new Set<string>();
  const weightMatrix = new Map<string, Map<string, number>>();
  mappingRecord.transfers.forEach((row, index) => {
    const path = `mapping.transfers[${index}]`;
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error(`${path} must be an object.`);
    const record = row as unknown as Record<string, unknown>;
    const targetId = parseId(record.target, `${path}.target`, "");
    if (!targetId) throw new Error(`${path}.target must be a non-empty string.`);
    if (!targetById.has(targetId)) throw new Error(`${path}.target references unknown target facet "${targetId}".`);
    if (seenTargets.has(targetId)) throw new Error(`mapping.transfers repeats target "${targetId}".`);
    seenTargets.add(targetId);
    if (!Array.isArray(record.weights) || record.weights.length < 1 || record.weights.length > 5000) throw new Error(`${path}.weights must contain 1 to 5000 source weights.`);
    const rowMap = new Map<string, number>();
    record.weights.forEach((item, weightIndex) => {
      const weightPath = `${path}.weights[${weightIndex}]`;
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${weightPath} must be an object.`);
      const weightRecord = item as unknown as Record<string, unknown>;
      const sourceId = parseId(weightRecord.source, `${weightPath}.source`, "");
      if (!sourceId) throw new Error(`${weightPath}.source must be a non-empty string.`);
      if (!sourceIds.has(sourceId)) throw new Error(`${weightPath}.source references unknown source facet "${sourceId}".`);
      if (rowMap.has(sourceId)) throw new Error(`${path}.weights repeats source "${sourceId}".`);
      if (!finite(weightRecord.weight)) throw new Error(`${weightPath}.weight must be a finite number.`);
      rowMap.set(sourceId, weightRecord.weight as number);
    });
    weightMatrix.set(targetId, rowMap);
  });

  const findings: string[] = [];
  const unitMismatches: string[] = [];
  const unitFindings: string[] = [];
  const sourceDeclared = Object.keys(source.units).length > 0;
  const targetDeclared = Object.keys(target.units).length > 0;
  for (const key of ["length", "traction"] as const) {
    const a = source.units[key], b = target.units[key];
    if (a !== undefined && b !== undefined && a !== b) unitMismatches.push(`${key}: source "${a}" vs target "${b}".`);
    else if ((a === undefined) !== (b === undefined)) unitFindings.push(`${key} unit is declared on only one patch (${a ?? "source undeclared"} vs ${b ?? "target undeclared"}).`);
  }
  let unitsStatus: NonmatchingInterfaceReport["units"]["status"];
  if (!sourceDeclared && !targetDeclared) {
    unitsStatus = "undeclared";
    unitFindings.push("No length/traction units are declared on either patch; compatibility is assumed without verification.");
  } else if (unitMismatches.length > 0) unitsStatus = "mismatch";
  else if (unitFindings.length > 0) unitsStatus = "partial";
  else unitsStatus = "match";
  const unitsCompatible = unitsStatus === "match" || unitsStatus === "undeclared";
  for (const line of [...unitMismatches.map(item => `Unit mismatch (${item})`), ...unitFindings]) findings.push(line);

  const flipped = { source: source.flippedFacetIds, target: target.flippedFacetIds };
  const alignment = dot(source.patchNormal, target.patchNormal);
  const normalsAligned = alignment >= normalTolerance;
  if (flipped.source.length > 0) findings.push(`Source patch has ${flipped.source.length} facet(s) whose normal opposes its reference normal: ${flipped.source.join(", ")}.`);
  if (flipped.target.length > 0) findings.push(`Target patch has ${flipped.target.length} facet(s) whose normal opposes its reference normal: ${flipped.target.join(", ")}.`);
  if (!normalsAligned) findings.push(`Source and target patch normals are misaligned (alignment ${round(alignment)} < normalTolerance ${normalTolerance}).`);

  // Coverage by projected triangle intersection in source patch plane.
  const basis = source.localBasis;
  const coverage = interfaceOverlap(source.facets.map(facet => facet.triangles), target.facets.map(facet => facet.triangles), basis);
  const sourceOverlap = new Map<string, number>(source.facets.map((facet, index) => [facet.id, coverage.sourceFacetOverlap[index]]));
  const targetOverlap = new Map<string, number>(target.facets.map((facet, index) => [facet.id, coverage.targetFacetOverlap[index]]));
  let overlapArea = coverage.overlapArea;
  const sourceArea = source.totalArea, targetArea = target.totalArea;
  overlapArea = Math.min(overlapArea, sourceArea, targetArea);
  const uncoveredSourceArea = Math.max(0, sourceArea - overlapArea);
  const uncoveredTargetArea = Math.max(0, targetArea - overlapArea);
  const sourceCoveredFraction = sourceArea > 0 ? Math.min(1, overlapArea / sourceArea) : 0;
  const targetCoveredFraction = targetArea > 0 ? Math.min(1, overlapArea / targetArea) : 0;
  const unmappedSourceFacets = source.facets.map(facet => {
    const overlap = Math.min(facet.area, sourceOverlap.get(facet.id) ?? 0);
    return { id: facet.id, area: round(facet.area), overlapArea: round(overlap), coveredFraction: round(facet.area > 0 ? overlap / facet.area : 0), raw: overlap };
  }).filter(item => item.raw <= 1e-9 * Math.max(item.area, 1)).map(({ raw: _raw, ...rest }) => rest);
  const unmappedTargetFacets = target.facets.map(facet => {
    const overlap = Math.min(facet.area, targetOverlap.get(facet.id) ?? 0);
    return { id: facet.id, area: round(facet.area), overlapArea: round(overlap), coveredFraction: round(facet.area > 0 ? overlap / facet.area : 0), raw: overlap };
  }).filter(item => item.raw <= 1e-9 * Math.max(item.area, 1)).map(({ raw: _raw, ...rest }) => rest);
  const planeDeviationValues: number[] = [];
  const sourceOrigin = basis.origin;
  for (const facet of target.facets) {
    const relative = sub(facet.centroid, sourceOrigin);
    const distance = Math.abs(dot(relative, source.patchNormal));
    if (distance > 0) planeDeviationValues.push(distance);
  }
  const planeSeparation = planeDeviationValues.length > 0 ? round(Math.max(...planeDeviationValues)) : 0;
  const coverageComplete = uncoveredSourceArea <= tolerance * Math.max(sourceArea, 1) + 1e-12
    && uncoveredTargetArea <= tolerance * Math.max(targetArea, 1) + 1e-12;
  if (!coverageComplete) {
    findings.push(`Interface coverage incomplete: source covered ${round(sourceCoveredFraction)} (uncovered area ${round(uncoveredSourceArea)}), target covered ${round(targetCoveredFraction)} (uncovered area ${round(uncoveredTargetArea)}).`);
  } else {
    findings.push(`Interface coverage complete: overlap area ${round(overlapArea)}, source covered fraction ${round(sourceCoveredFraction)}, target covered fraction ${round(targetCoveredFraction)}.`);
  }
  if (unmappedSourceFacets.length > 0) findings.push(`Source facets with no target overlap: ${unmappedSourceFacets.map(item => item.id).join(", ")}.`);
  if (unmappedTargetFacets.length > 0) findings.push(`Target facets with no source overlap: ${unmappedTargetFacets.map(item => item.id).join(", ")}.`);
  if (planeSeparation > tolerance * Math.max(1, Math.sqrt(sourceArea))) {
    findings.push(`Target facets are separated from the source plane by up to ${planeSeparation}; projection overlap does not account for normal-direction gaps.`);
  }

  // Mapping coverage and reproduction.
  const referenceSourceIds = new Set<string>();
  for (const row of weightMatrix.values()) for (const [sourceId, weight] of row) if (Math.abs(weight) > 0) referenceSourceIds.add(sourceId);
  const unmappedTargets = target.facets.filter(facet => !weightMatrix.has(facet.id)).map(facet => facet.id);
  const unmappedSources = source.facets.filter(facet => !referenceSourceIds.has(facet.id)).map(facet => facet.id);
  const mappingComplete = unmappedTargets.length === 0 && unmappedSources.length === 0;
  if (unmappedTargets.length > 0) findings.push(`Mapping leaves target facets without a transfer row: ${unmappedTargets.join(", ")}.`);
  if (unmappedSources.length > 0) findings.push(`Mapping does not reference source facets: ${unmappedSources.join(", ")}.`);
  const rowSums: Array<{ target: string; rowSum: number }> = [];
  let constantMaxError = 0;
  let constantWorst: string | null = null;
  const constantFailed: Array<{ target: string; error: number; expected?: number; actual?: number }> = [];
  const axisMaxError: [number, number, number] = [0, 0, 0];
  let linearMaxAbsolute = 0;
  let linearWorst: string | null = null;
  const linearFailed: Array<{ target: string; error: number; expected?: number; actual?: number }> = [];
  const allCentroids = [...source.facets, ...target.facets].map(facet => facet.centroid);
  let characteristicLength = 0;
  for (let axis = 0; axis < 3; axis++) {
    const values = allCentroids.map(point => point[axis]);
    characteristicLength = Math.max(characteristicLength, Math.max(...values) - Math.min(...values));
  }
  if (!(characteristicLength > 1e-12)) characteristicLength = 1;
  for (const targetFacet of target.facets) {
    const row = weightMatrix.get(targetFacet.id);
    if (!row) continue;
    let rowSum = 0;
    const mappedCentroid: Vec3 = [0, 0, 0];
    for (const [sourceId, weight] of row) {
      rowSum += weight;
      const sourceFacet = source.facets.find(facet => facet.id === sourceId)!;
      for (let axis = 0; axis < 3; axis++) mappedCentroid[axis] += weight * sourceFacet.centroid[axis];
    }
    rowSums.push({ target: targetFacet.id, rowSum: round(rowSum) });
    const constantError = Math.abs(rowSum - 1);
    if (constantError > constantMaxError) { constantMaxError = constantError; constantWorst = targetFacet.id; }
    if (constantError > tolerance) constantFailed.push({ target: targetFacet.id, error: round(constantError), expected: 1, actual: round(rowSum) });
    for (let axis = 0; axis < 3; axis++) {
      const error = Math.abs(mappedCentroid[axis] - targetFacet.centroid[axis]);
      if (error > axisMaxError[axis]) axisMaxError[axis] = error;
      if (error > linearMaxAbsolute) { linearMaxAbsolute = error; linearWorst = targetFacet.id; }
      if (error > tolerance * characteristicLength) linearFailed.push({
        target: targetFacet.id, error: round(error), expected: round(targetFacet.centroid[axis]), actual: round(mappedCentroid[axis]),
      });
    }
  }
  const constantReproduction: ReproductionCheck = {
    passed: constantFailed.length === 0 && rowSums.length > 0,
    tolerance, maxError: round(constantMaxError), worstTarget: constantWorst, failedTargets: constantFailed,
  };
  const linearReproduction: LinearReproduction = {
    passed: linearFailed.length === 0 && rowSums.length > 0,
    tolerance, maxError: round(linearMaxAbsolute), worstTarget: linearWorst, failedTargets: linearFailed,
    absoluteTolerance: round(tolerance * characteristicLength), characteristicLength: round(characteristicLength),
    maxAbsoluteError: round(linearMaxAbsolute), maxRelativeError: round(linearMaxAbsolute / characteristicLength),
    axisMaxError: [round(axisMaxError[0]), round(axisMaxError[1]), round(axisMaxError[2])],
  };
  if (!constantReproduction.passed) findings.push(`Constant field reproduction failed: max |rowSum − 1| = ${constantReproduction.maxError} (tolerance ${tolerance})${constantWorst ? ` at target ${constantWorst}` : ""}.`);
  if (!linearReproduction.passed) findings.push(`Linear field reproduction failed: max coordinate residual ${linearReproduction.maxAbsoluteError} (relative ${linearReproduction.maxRelativeError}, tolerance ${tolerance})${linearWorst ? ` at target ${linearWorst}` : ""}.`);

  // Conservation tests over mapped target facets.
  const allTraction = source.facets.every(facet => facet.traction !== null);
  const anyTraction = source.facets.some(facet => facet.traction !== null);
  const allVelocity = source.facets.every(facet => facet.velocity !== null);
  const anyVelocity = source.facets.some(facet => facet.velocity !== null);
  let force: VectorConservation;
  let moment: VectorConservation;
  let work: ScalarConservation;
  const conservationReasons: string[] = [];
  const vectorPass = (sourceValue: Vec3, targetValue: Vec3): { passed: boolean; relative: number } => {
    const residual = sub(targetValue, sourceValue);
    const residualMagnitude = norm(residual);
    const sourceMagnitude = norm(sourceValue), targetMagnitude = norm(targetValue);
    const relative = residualMagnitude / Math.max(sourceMagnitude, targetMagnitude, 1e-12);
    const passed = relative <= tolerance || residualMagnitude <= 1e-12;
    return { passed, relative: round(relative) };
  };
  if (anyTraction && !allTraction) {
    const reason = "Source traction vectors are provided on only some facets; force/moment conservation is unavailable.";
    conservationReasons.push(reason);
    force = unavailableVector(reason);
    moment = unavailableVector(reason);
  } else if (!anyTraction) {
    const reason = "Source facets have no traction vectors; force/moment conservation is unavailable.";
    conservationReasons.push(reason);
    force = unavailableVector(reason);
    moment = unavailableVector(reason);
  } else {
    let sourceForce: Vec3 = ZERO, sourceMoment: Vec3 = ZERO;
    let targetForce: Vec3 = ZERO, targetMoment: Vec3 = ZERO;
    for (const facet of source.facets) {
      const traction = facet.traction!;
      const forceContribution = scale(traction, facet.area);
      sourceForce = add(sourceForce, forceContribution);
      sourceMoment = add(sourceMoment, cross(sub(facet.centroid, origin), forceContribution));
    }
    for (const targetFacet of target.facets) {
      const row = weightMatrix.get(targetFacet.id);
      if (!row) continue;
      let mappedTraction: Vec3 = ZERO;
      for (const [sourceId, weight] of row) {
        const sourceFacet = source.facets.find(facet => facet.id === sourceId)!;
        mappedTraction = add(mappedTraction, scale(sourceFacet.traction!, weight));
      }
      const forceContribution = scale(mappedTraction, targetFacet.area);
      targetForce = add(targetForce, forceContribution);
      targetMoment = add(targetMoment, cross(sub(targetFacet.centroid, origin), forceContribution));
    }
    const forceResult = vectorPass(sourceForce, targetForce);
    const momentResult = vectorPass(sourceMoment, targetMoment);
    force = {
      available: true, source: roundVec(sourceForce), target: roundVec(targetForce),
      residual: roundVec(sub(targetForce, sourceForce)), residualMagnitude: round(norm(sub(targetForce, sourceForce))),
      sourceMagnitude: round(norm(sourceForce)), targetMagnitude: round(norm(targetForce)),
      relativeResidual: forceResult.relative, passed: forceResult.passed,
    };
    moment = {
      available: true, source: roundVec(sourceMoment), target: roundVec(targetMoment),
      residual: roundVec(sub(targetMoment, sourceMoment)), residualMagnitude: round(norm(sub(targetMoment, sourceMoment))),
      sourceMagnitude: round(norm(sourceMoment)), targetMagnitude: round(norm(targetMoment)),
      relativeResidual: momentResult.relative, passed: momentResult.passed,
    };
    if (!forceResult.passed) { conservationReasons.push(`Force resultant residual ${round(norm(sub(targetForce, sourceForce)))} (relative ${forceResult.relative}) exceeds tolerance ${tolerance}.`); }
    if (!momentResult.passed) { conservationReasons.push(`Moment resultant residual ${round(norm(sub(targetMoment, sourceMoment)))} (relative ${momentResult.relative}) exceeds tolerance ${tolerance}.`); }
  }
  if (anyVelocity && !allVelocity) {
    const reason = "Source velocity vectors are provided on only some facets; interface work conservation is unavailable.";
    conservationReasons.push(reason);
    work = unavailableScalar(reason);
  } else if (!anyVelocity) {
    const reason = "Source facets have no velocity vectors; interface work conservation is unavailable.";
    conservationReasons.push(reason);
    work = unavailableScalar(reason);
  } else if (!allTraction) {
    const reason = "Interface work requires complete source traction and velocity vectors.";
    conservationReasons.push(reason);
    work = unavailableScalar(reason);
  } else {
    let sourceWork = 0;
    for (const facet of source.facets) sourceWork += facet.area * dot(facet.traction!, facet.velocity!);
    let targetWork = 0;
    for (const targetFacet of target.facets) {
      const row = weightMatrix.get(targetFacet.id);
      if (!row) continue;
      let mappedTraction: Vec3 = ZERO, mappedVelocity: Vec3 = ZERO;
      for (const [sourceId, weight] of row) {
        const sourceFacet = source.facets.find(facet => facet.id === sourceId)!;
        mappedTraction = add(mappedTraction, scale(sourceFacet.traction!, weight));
        mappedVelocity = add(mappedVelocity, scale(sourceFacet.velocity!, weight));
      }
      targetWork += targetFacet.area * dot(mappedTraction, mappedVelocity);
    }
    const residual = targetWork - sourceWork;
    const relative = Math.abs(residual) / Math.max(Math.abs(sourceWork), Math.abs(targetWork), 1e-12);
    const passed = relative <= tolerance || Math.abs(residual) <= 1e-12;
    work = {
      available: true, source: round(sourceWork), target: round(targetWork), residual: round(residual),
      relativeResidual: round(relative), passed,
    };
    if (!passed) conservationReasons.push(`Interface work residual ${round(residual)} (relative ${round(relative)}) exceeds tolerance ${tolerance}.`);
  }
  const conservationPassed = force.available && moment.available && work.available
    ? (force.passed === true && moment.passed === true && work.passed === true)
    : null;
  if (force.available && force.passed === false) findings.push(conservationReasons[0] ?? "Force resultant conservation failed.");
  if (moment.available && moment.passed === false) findings.push(conservationReasons.find(reason => reason.startsWith("Moment resultant")) ?? "Moment resultant conservation failed.");
  if (work.available && work.passed === false) findings.push(conservationReasons.find(reason => reason.startsWith("Interface work")) ?? "Interface work conservation failed.");
  if (!force.available || !moment.available || !work.available) {
    for (const reason of conservationReasons) findings.push(reason);
  }
  if (conservationPassed === true) findings.push(`Conservation passed: force, moment about origin, and interface work residuals are within tolerance ${tolerance}.`);

  const allChecksPassed = coverageComplete && normalsAligned && flipped.source.length === 0 && flipped.target.length === 0
    && unitsCompatible && mappingComplete && constantReproduction.passed && linearReproduction.passed
    && (conservationPassed === null || conservationPassed);
  findings.push(`${method === "consistent" ? "Consistent" : "Conservative"} mapping comparison: constant reproduction ${constantReproduction.passed ? "passed" : "failed"}, linear reproduction ${linearReproduction.passed ? "passed" : "failed"}, conservation ${conservationPassed === null ? "unavailable" : conservationPassed ? "passed" : "failed"}.`);

  const facetSummary = (patch: ParsedPatch, mappedIds: Set<string>): PatchSummary => ({
    id: patch.id, units: patch.units, facetCount: patch.facets.length, totalArea: round(patch.totalArea),
    referenceNormal: roundVec(patch.referenceNormal), patchNormal: roundVec(patch.patchNormal),
    flippedFacetIds: patch.flippedFacetIds,
    facets: patch.facets.map(facet => ({
      id: facet.id, area: round(facet.area), centroid: roundVec(facet.centroid), unitNormal: roundVec(facet.unitNormal),
      mapped: mappedIds.has(facet.id),
    })),
  });
  const mappedTargetIds = new Set(weightMatrix.keys());
  const sourceMappedIds = referenceSourceIds;

  return {
    version: 1,
    settings: { tolerance, normalTolerance, origin: roundVec(origin), method },
    source: facetSummary(source, sourceMappedIds),
    target: facetSummary(target, mappedTargetIds),
    units: { status: unitsStatus, compatible: unitsCompatible, mismatches: unitMismatches, findings: unitFindings },
    normals: {
      sourcePatchNormal: roundVec(source.patchNormal), targetPatchNormal: roundVec(target.patchNormal),
      alignment: round(alignment), aligned: normalsAligned, flippedFacetIds: flipped,
    },
    coverage: {
      sourceArea: round(sourceArea), targetArea: round(targetArea), overlapArea: round(overlapArea),
      uncoveredSourceArea: round(uncoveredSourceArea), uncoveredTargetArea: round(uncoveredTargetArea),
      sourceCoveredFraction: round(sourceCoveredFraction), targetCoveredFraction: round(targetCoveredFraction),
      unmappedSourceFacets, unmappedTargetFacets, planeSeparation, complete: coverageComplete,
    },
    mapping: {
      method, targetRows: weightMatrix.size, referencedSourceCount: referenceSourceIds.size,
      unmappedTargets, unmappedSources, complete: mappingComplete, rowSums,
    },
    constantReproduction, linearReproduction,
    conservation: { force, moment, work, passed: conservationPassed, reasons: [...new Set(conservationReasons)] },
    allChecksPassed,
    findings: [...new Set(findings)],
    formula: "Each facet polygon is fan-triangulated from its first node; 3D area and centroid are area-weighted triangle measures and facet normal is the normalized area vector. Geometric overlap projects source/target triangles onto the source plane basis (e1, e2 perpendicular to the patch normal), clips each convex triangle pair (Sutherland–Hodgman) and sums intersection area; uncovered area = patch area − overlap area and covered fraction = overlap / patch area. Mapping weights W_ts map source values to target values; constant reproduction requires Σ_s W_ts ≈ 1 per target row (error ≤ tolerance), and linear coordinate reproduction requires Σ_s W_ts c_s ≈ c_t per coordinate axis (max absolute error ≤ tolerance × characteristic centroid span). For interface traction t_s, mapped target traction t̂_t = Σ_s W_ts t_s; force F = Σ area t, moment M = Σ (centroid − origin) × (area t), and work W = Σ area t·v with mapped velocity v̂_t = Σ_s W_ts v_s. Conservation checks relative residual |target − source| / max(|source|, |target|, 1e-12) ≤ tolerance (or absolute residual ≤ 1e-12). Consistent mapping targets point-value reproduction; conservative mapping targets integral/resultant/work conservation.",
    assumptions: [
      "Facets are convex planar polygons with 3–8 vertices (fan triangulation); non-conforming source and target patches are assumed non-overlapping partitions of their respective interface surfaces so projected triangle intersection areas sum to patch overlap.",
      "Geometric coverage and overlap are evaluated by projection onto the source patch plane basis; in-plane offsets/rotations reduce overlap and uncovered areas as expected, while out-of-plane separation is reported as planeSeparation and is not itself subtracted from projected overlap.",
      "Facet orientation is taken from polygon winding; a patch's reference normal is the explicit referenceNormal when given, otherwise the normalized area-weighted normal (falling back to the largest facet normal when the sum vanishes). Facets with negative dot against the patch reference normal are reported flipped; source/target patch normals must align to at least normalTolerance.",
      "Units are labels only: length and traction units are compared when declared on both patches, a declaration on only one side or mismatch is flagged, and no unit conversion is performed. Both patches undeclared is treated as assumed compatibility with a finding.",
      "Mapping weights are explicit source-to-target linear weights; missing target rows or source facets with no non-zero reference are reported as mapping coverage gaps. Row-sum constant and centroid linear reproduction tests use per-target weights; they are algebraic properties of the mapping independent of the method label, and consistent/conservative comparisons report both families so a method is not assumed to satisfy an untested property.",
      "Traction and velocity are optional facet vectors supplied on source facets; force and moment conservation require a traction on every source facet, and interface work additionally requires a velocity on every source facet. Mapped target traction/velocity are linear combinations of source vectors with the same W_ts; source areas/centroids and target areas/centroids integrate the resultants about the explicitly supplied origin.",
      "Tolerance applies to constant row-sum error, linear relative coordinate error, coverage uncovered fractions (with a 1e-12 floor), and conservation relative residuals (with a 1e-12 absolute residual floor). Results are algebraic verification of supplied geometry and weights, not a solver accuracy claim.",
    ],
    exclusions: [
      "No solver, mesh projector, nearest-neighbour search, quadrature integration over curved surfaces or automatic weight construction is run; source/target polygons and the mapping weight matrix must be supplied explicitly in consistent units.",
      "Facets are assumed planar and convex; warped polygons, self-intersecting or overlapping partitions, curved interfaces, embedded cracks and multiple material surfaces are not handled beyond fan triangulation and projected triangle clipping.",
      "Coverage overlap is a planar projection and does not measure out-of-plane gaps, volume overlap, contact penetration or normal-direction resolution beyond the reported planeSeparation value.",
      "Force/moment/work conservation tests use constant per-facet traction/velocity vectors; higher-order fields, body forces, pressure variation within a facet and material-interface stress jumps require caller pre-integration and are not inferred.",
      "The consistent/conservative method label is descriptive guidance: the report always evaluates both point-value reproduction and integral/resultant/work conservation checks, and passing them does not replace a patch test on the actual solver mapping implementation.",
    ],
  };
}

export function nonmatchingInterfaceTool(): AppTool {
  return {
    name: "app__run_nonmatching_interface",
    description:
      "Read-only nonmatching interface verification. Accepts source and target patches {units?: {length?, traction?}, referenceNormal?, facets:[{id?, nodes: [[x,y,z]... 3–8], traction?, velocity?}]}, a mapping {method:'consistent'|'conservative', transfers:[{target, weights:[{source, weight}]}]}, optional tolerance, normalTolerance and moment origin. Reports facet areas/centroids/normals, flipped facets, source/target normal alignment, unit match/mismatch/partial/undeclared status, projected triangle-overlap coverage with uncovered areas/fractions and unmapped facets, mapping coverage/unmapped sources/targets/row sums, constant row-sum and linear coordinate reproduction checks, traction resultant force/moment/interface work conservation residuals with tolerances, and findings/formula/assumptions/exclusions. An offset patch reports uncovered area; never solves or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["source", "target", "mapping"],
      properties: {
        tolerance: { type: "number", minimum: 0 },
        normalTolerance: { type: "number", minimum: -1, maximum: 1 },
        origin: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
        source: {
          type: "object", additionalProperties: false, required: ["facets"],
          properties: {
            units: {
              type: "object", additionalProperties: false,
              properties: { length: { type: "string", minLength: 1 }, traction: { type: "string", minLength: 1 } },
            },
            referenceNormal: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
            facets: {
              type: "array", minItems: 1, maxItems: 2000,
              items: {
                type: "object", additionalProperties: false, required: ["nodes"],
                properties: {
                  id: { type: "string", minLength: 1 },
                  nodes: { type: "array", minItems: 3, maxItems: 8, items: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } } },
                  traction: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                  velocity: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                },
              },
            },
          },
        },
        target: {
          type: "object", additionalProperties: false, required: ["facets"],
          properties: {
            units: {
              type: "object", additionalProperties: false,
              properties: { length: { type: "string", minLength: 1 }, traction: { type: "string", minLength: 1 } },
            },
            referenceNormal: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
            facets: {
              type: "array", minItems: 1, maxItems: 2000,
              items: {
                type: "object", additionalProperties: false, required: ["nodes"],
                properties: {
                  id: { type: "string", minLength: 1 },
                  nodes: { type: "array", minItems: 3, maxItems: 8, items: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } } },
                  traction: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                  velocity: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                },
              },
            },
          },
        },
        mapping: {
          type: "object", additionalProperties: false, required: ["method", "transfers"],
          properties: {
            method: { type: "string", enum: ["consistent", "conservative"] },
            transfers: {
              type: "array", minItems: 1, maxItems: 5000,
              items: {
                type: "object", additionalProperties: false, required: ["target", "weights"],
                properties: {
                  target: { type: "string", minLength: 1 },
                  weights: {
                    type: "array", minItems: 1, maxItems: 5000,
                    items: {
                      type: "object", additionalProperties: false, required: ["source", "weight"],
                      properties: { source: { type: "string", minLength: 1 }, weight: { type: "number" } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => verifyNonmatchingInterface(args as unknown as NonmatchingInterfaceOptions),
  };
}
