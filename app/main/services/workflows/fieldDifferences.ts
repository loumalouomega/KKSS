/**
 * Field differences on dissimilar 2D triangular meshes (pure, Electron-free).
 *
 * Compares two scalar nodal fields in a common coordinate frame (reference
 * coordinates by default, or optional deformed coordinates) at matched
 * physical times. Source/target P1 fields are linearly interpolated at
 * interior sample points of both meshes; overlap area is computed by triangle
 * clipping, unmapped samples are counted with area-weighted estimates,
 * field-difference norms (RMS/mean/max) are reported separately from an
 * a-posteriori interpolation-error estimate (P1 gradient-jump/h), and a mask
 * removes named element regions from both meshes (for a region removed in one
 * model). For the same linear field on two different discretizations the
 * difference and gradient-jump interpolation error both vanish; missing
 * overlap and unmapped samples remain separately visible. Nothing is written.
 */
import { fieldDifferencesHtml } from "./fieldDifferencesReport";
import type { AppTool } from "../chat/appTools";
import { fieldDifferencesKernel } from "./kkssCore";
import { polygonIntersectionArea, prepareClips } from "./polygonClipping";

type Vec2 = [number, number];
export interface FieldElementInput {
  nodes: [number, number, number];
  region?: string;
}
export interface FieldRunInput {
  id?: string;
  modelRevision?: string;
  time?: number;
  nodes: Vec2[];
  deformedNodes?: Vec2[];
  elements: FieldElementInput[];
  field: { name: string; unit?: string; values: number[] };
}
export interface FieldDifferencesOptions {
  includeHtml?: boolean;
  runA: FieldRunInput;
  runB: FieldRunInput;
  frame?: "reference" | "deformed";
  timeTolerance?: number;
  mask?: { excludeRegions?: string[] };
}
interface ParsedElement {
  index: number;
  nodeIds: [number, number, number];
  region: string | null;
  vertices: [Vec2, Vec2, Vec2];
  area: number;
  centroid: Vec2;
  characteristicSize: number;
  fieldGradient: Vec2;
  gradientJumpEstimate: number;
}
interface ParsedRun {
  modelRevision: string | null;
  id: string;
  time: number;
  nodeCount: number;
  hasDeformedNodes: boolean;
  fieldName: string;
  unit: string | null;
  coordinates: Vec2[];
  elements: ParsedElement[];
  totalArea: number;
  maskedElementCount: number;
  maskedArea: number;
  allRegions: string[];
  frameSource: "deformed" | "reference";
}
interface DirectionStats {
  direction: "A->B" | "B->A";
  sums: {
    weight: number;
    weightedSquaredDifference: number;
    weightedAbsoluteDifference: number;
    weightedSquaredInterpolationEstimate: number;
  };
  samplesTotal: number;
  mappedSamples: number;
  unmappedSamples: number;
  mappedWeight: number;
  unmappedWeight: number;
  rmsDifference: number | null;
  meanAbsoluteDifference: number | null;
  maxAbsoluteDifference: number | null;
  interpolationErrorRms: number | null;
  interpolationErrorMax: number | null;
}
export interface FieldDifferencesReport {
  version: 1;
  html?: string;
  sources: { A: FieldSource; B: FieldSource };
  settings: {
    frame: "reference" | "deformed";
    timeTolerance: number;
    excludeRegions: string[];
  };
  runs: {
    A: { id: string; time: number; fieldName: string; unit: string | null; nodeCount: number; elementCount: number; coordinateSource: "deformed" | "reference" };
    B: { id: string; time: number; fieldName: string; unit: string | null; nodeCount: number; elementCount: number; coordinateSource: "deformed" | "reference" };
    timesMatched: true;
  };
  field: { name: string; unit: string | null; unitsCompatible: true };
  regions: {
    regionsA: string[];
    regionsB: string[];
    onlyInA: string[];
    onlyInB: string[];
    excludedRegions: string[];
  };
  overlap: {
    areaA: number;
    areaB: number;
    overlapArea: number;
    uncoveredAreaA: number;
    uncoveredAreaB: number;
    coveredFractionA: number;
    coveredFractionB: number;
    maskedElementsA: number;
    maskedElementsB: number;
    maskedAreaA: number;
    maskedAreaB: number;
  };
  unmappedSamples: {
    totalSamples: number;
    mappedSamples: number;
    unmappedSamples: number;
    unmappedFraction: number;
    unmappedAreaEstimate: number;
    mappedAreaEstimate: number;
    examples: Array<{ direction: "A->B" | "B->A"; point: Vec2; region: string | null }>;
  };
  interpolationError: {
    method: "gradient-jump P1 estimate";
    estimateRms: number | null;
    estimateMax: number | null;
    reason?: string;
    A: { estimateRms: number | null; estimateMax: number | null; mappedSamples: number };
    B: { estimateRms: number | null; estimateMax: number | null; mappedSamples: number };
  };
  fieldDifference: {
    available: boolean;
    reason?: string;
    mappedSamples: number;
    rmsDifference: number | null;
    meanAbsoluteDifference: number | null;
    maxAbsoluteDifference: number | null;
    maxDifferenceAt: {
      direction: "A->B" | "B->A";
      point: Vec2;
      valueA: number;
      valueB: number;
      difference: number;
      sources: { A: FieldSampleSource | null; B: FieldSampleSource | null };
    } | null;
    byDirection: { aToB: DirectionStats; bToA: DirectionStats };
  };
  coverageSummary: string;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const round2 = (point: Vec2): Vec2 => [round(point[0]), round(point[1])];
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const sub2 = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const cross2 = (a: Vec2, b: Vec2): number => a[0] * b[1] - a[1] * b[0];
const dot2 = (a: Vec2, b: Vec2): number => a[0] * b[0] + a[1] * b[1];
const add2 = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
const scale2 = (a: Vec2, s: number): Vec2 => [a[0] * s, a[1] * s];

function parseVec2(raw: unknown, path: string): Vec2 {
  if (!Array.isArray(raw) || raw.length !== 2) throw new Error(`${path} must be an array of 2 finite numbers [x, y].`);
  return raw.map((value, index) => {
    if (!finite(value)) throw new Error(`${path}[${index}] must be a finite number.`);
    return value as number;
  }) as Vec2;
}
function parseString(value: unknown, path: string, maxLength = 120): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function triangleSignedDoubleArea(a: Vec2, b: Vec2, c: Vec2): number {
  return cross2(sub2(b, a), sub2(c, a));
}
function triangleArea(a: Vec2, b: Vec2, c: Vec2): number {
  return Math.abs(triangleSignedDoubleArea(a, b, c)) / 2;
}
function boundingBoxesOverlap(a: [Vec2, Vec2, Vec2], b: [Vec2, Vec2, Vec2], tolerance: number): boolean {
  const axMin = Math.min(a[0][0], a[1][0], a[2][0]), axMax = Math.max(a[0][0], a[1][0], a[2][0]);
  const ayMin = Math.min(a[0][1], a[1][1], a[2][1]), ayMax = Math.max(a[0][1], a[1][1], a[2][1]);
  const bxMin = Math.min(b[0][0], b[1][0], b[2][0]), bxMax = Math.max(b[0][0], b[1][0], b[2][0]);
  const byMin = Math.min(b[0][1], b[1][1], b[2][1]), byMax = Math.max(b[0][1], b[1][1], b[2][1]);
  return axMax + tolerance >= bxMin && bxMax + tolerance >= axMin && ayMax + tolerance >= byMin && byMax + tolerance >= ayMin;
}
function locatePoint(point: Vec2, vertices: [Vec2, Vec2, Vec2]): [number, number, number] | null {
  const [p0, p1, p2] = vertices;
  const det = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1]);
  if (Math.abs(det) <= 1e-18) return null;
  const l1 = ((point[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (point[1] - p0[1])) / det;
  const l2 = ((p1[0] - p0[0]) * (point[1] - p0[1]) - (point[0] - p0[0]) * (p1[1] - p0[1])) / det;
  const l0 = 1 - l1 - l2;
  const eps = 1e-11;
  if (l0 < -eps || l1 < -eps || l2 < -eps) return null;
  return [l0, l1, l2];
}
function shapeGradients(vertices: [Vec2, Vec2, Vec2]): [Vec2, Vec2, Vec2] {
  const [p0, p1, p2] = vertices;
  const det = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1]);
  const g0: Vec2 = [(p1[1] - p2[1]) / det, (p2[0] - p1[0]) / det];
  const g1: Vec2 = [(p2[1] - p0[1]) / det, (p0[0] - p2[0]) / det];
  const g2: Vec2 = [-(g0[0] + g1[0]), -(g0[1] + g1[1])];
  return [g0, g1, g2];
}

function parseRun(raw: unknown, side: "A" | "B", frame: "reference" | "deformed"): ParsedRun {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`run${side} must be an object.`);
  const record = raw as unknown as Record<string, unknown>;
  const id = record.id === undefined ? side : parseString(record.id, `run${side}.id`, 80);
  const modelRevision = record.modelRevision === undefined ? null
    : parseString(record.modelRevision, `run${side}.modelRevision`, 160);
  const time = record.time === undefined ? 0 : record.time;
  if (!finite(time)) throw new Error(`run${side}.time must be a finite number when given.`);
  if (!Array.isArray(record.nodes) || record.nodes.length < 3 || record.nodes.length > 5000) throw new Error(`run${side}.nodes must contain 3 to 5000 points [x, y].`);
  const referenceNodes = record.nodes.map((node, index) => parseVec2(node, `run${side}.nodes[${index}]`));
  let coordinateSource: "reference" | "deformed" = "reference";
  let coordinates = referenceNodes;
  if (record.deformedNodes !== undefined) {
    if (!Array.isArray(record.deformedNodes) || record.deformedNodes.length !== referenceNodes.length) throw new Error(`run${side}.deformedNodes must contain ${referenceNodes.length} points [x, y].`);
    const deformed = record.deformedNodes.map((node, index) => parseVec2(node, `run${side}.deformedNodes[${index}]`));
    if (frame === "deformed") { coordinates = deformed; coordinateSource = "deformed"; }
  } else if (frame === "deformed") {
    coordinateSource = "reference";
  }
  if (!record.field || typeof record.field !== "object" || Array.isArray(record.field)) throw new Error(`run${side}.field must be an object {name, unit?, values}.`);
  const fieldRecord = record.field as unknown as Record<string, unknown>;
  const fieldName = parseString(fieldRecord.name, `run${side}.field.name`, 120);
  let unit: string | null = null;
  if (fieldRecord.unit !== undefined) unit = parseString(fieldRecord.unit, `run${side}.field.unit`, 40);
  if (!Array.isArray(fieldRecord.values) || fieldRecord.values.length !== referenceNodes.length) throw new Error(`run${side}.field.values must contain ${referenceNodes.length} finite numbers.`);
  const values = fieldRecord.values.map((value, index) => {
    if (!finite(value)) throw new Error(`run${side}.field.values[${index}] must be a finite number.`);
    return value as number;
  });
  if (!Array.isArray(record.elements) || record.elements.length < 1) throw new Error(`run${side}.elements needs at least one triangle.`);
  if (record.elements.length > 2000) throw new Error(`run${side}.elements is limited to 2000 triangles.`);
  const seenRegion = new Set<string>();
  const rawElements = record.elements.map((item, elementIndex) => {
    const path = `run${side}.elements[${elementIndex}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${path} must be an object.`);
    const row = item as unknown as Record<string, unknown>;
    if (!Array.isArray(row.nodes) || row.nodes.length !== 3) throw new Error(`${path}.nodes must contain exactly 3 node indices.`);
    const nodeIds = row.nodes.map((value, nodeIndex) => {
      if (!finite(value) || !Number.isInteger(value) || value < 0 || value >= referenceNodes.length) throw new Error(`${path}.nodes[${nodeIndex}] must be a valid integer node index.`);
      return value as number;
    }) as [number, number, number];
    if (new Set(nodeIds).size !== 3) throw new Error(`${path}.nodes must reference three distinct node indices.`);
    let region: string | null = null;
    if (row.region !== undefined) region = parseString(row.region, `${path}.region`, 120);
    const vertices: [Vec2, Vec2, Vec2] = [coordinates[nodeIds[0]], coordinates[nodeIds[1]], coordinates[nodeIds[2]]];
    const area = triangleArea(vertices[0], vertices[1], vertices[2]);
    const characteristic = Math.max(1, Math.hypot(...sub2(vertices[1], vertices[0])), Math.hypot(...sub2(vertices[2], vertices[0])), Math.hypot(...sub2(vertices[2], vertices[1])));
    if (area <= 1e-14 * characteristic * characteristic) throw new Error(`${path} has zero area.`);
    if (region) seenRegion.add(region); else seenRegion.add("");
    const centroid: Vec2 = [(vertices[0][0] + vertices[1][0] + vertices[2][0]) / 3, (vertices[0][1] + vertices[1][1] + vertices[2][1]) / 3];
    const gradients = shapeGradients(vertices);
    const fieldGradient: Vec2 = [
      gradients[0][0] * values[nodeIds[0]] + gradients[1][0] * values[nodeIds[1]] + gradients[2][0] * values[nodeIds[2]],
      gradients[0][1] * values[nodeIds[0]] + gradients[1][1] * values[nodeIds[1]] + gradients[2][1] * values[nodeIds[2]],
    ];
    const maxEdge = Math.max(Math.hypot(...sub2(vertices[1], vertices[0])), Math.hypot(...sub2(vertices[2], vertices[0])), Math.hypot(...sub2(vertices[2], vertices[1])));
    return { index: elementIndex, nodeIds, region, vertices, area, centroid, characteristicSize: maxEdge, fieldGradient, gradientJumpEstimate: 0 };
  });
  const allRegions = [...seenRegion].filter(Boolean).sort();
  return {
    id, modelRevision, time: time as number, nodeCount: referenceNodes.length, hasDeformedNodes: record.deformedNodes !== undefined,
    fieldName, unit, coordinates, elements: rawElements,
    totalArea: rawElements.reduce((sum, element) => sum + element.area, 0),
    maskedElementCount: 0, maskedArea: 0, allRegions, frameSource: coordinateSource,
  };
}
function applyMask(run: ParsedRun, excludedRegions: Set<string>): ParsedRun {
  if (excludedRegions.size === 0) return run;
  const kept: ParsedElement[] = [];
  let maskedElementCount = 0, maskedArea = 0;
  for (const element of run.elements) {
    if (element.region !== null && excludedRegions.has(element.region)) {
      maskedElementCount++;
      maskedArea += element.area;
    } else kept.push(element);
  }
  const activeRegions = [...new Set(kept.map(element => element.region).filter((region): region is string => region !== null))].sort();
  return {
    ...run, elements: kept, allRegions: activeRegions,
    totalArea: kept.reduce((sum, element) => sum + element.area, 0),
    maskedElementCount, maskedArea,
  };
}
function computeGradientJumps(run: ParsedRun): void {
  const nodeToElements = new Map<number, number[]>();
  for (let index = 0; index < run.elements.length; index++) {
    for (const nodeId of run.elements[index].nodeIds) {
      if (!nodeToElements.has(nodeId)) nodeToElements.set(nodeId, []);
      nodeToElements.get(nodeId)!.push(index);
    }
  }
  for (let index = 0; index < run.elements.length; index++) {
    const element = run.elements[index];
    const neighbourSet = new Set<number>();
    for (const nodeId of element.nodeIds) for (const neighbour of nodeToElements.get(nodeId) ?? []) neighbourSet.add(neighbour);
    let weightSum = 0;
    let gx = 0, gy = 0;
    for (const neighbour of neighbourSet) {
      const other = run.elements[neighbour];
      weightSum += other.area;
      gx += other.area * other.fieldGradient[0];
      gy += other.area * other.fieldGradient[1];
    }
    const patchGradient: Vec2 = weightSum > 0 ? [gx / weightSum, gy / weightSum] : [0, 0];
    const jump: Vec2 = [element.fieldGradient[0] - patchGradient[0], element.fieldGradient[1] - patchGradient[1]];
    element.gradientJumpEstimate = element.characteristicSize * Math.hypot(jump[0], jump[1]);
  }
}
// Locate a containing element in a run and return its field value + local element.
function evaluateAt(run: ParsedRun, values: number[], point: Vec2): { elementIndex: number; value: number; weights: [number, number, number] } | null {
  for (let index = 0; index < run.elements.length; index++) {
    const element = run.elements[index];
    const weights = locatePoint(point, element.vertices);
    if (!weights) continue;
    const value = weights[0] * values[element.nodeIds[0]] + weights[1] * values[element.nodeIds[1]] + weights[2] * values[element.nodeIds[2]];
    return { elementIndex: index, value, weights };
  }
  return null;
}

const SAMPLE_WEIGHTS: Array<[number, number, number]> = [
  [2 / 3, 1 / 6, 1 / 6],
  [1 / 6, 2 / 3, 1 / 6],
  [1 / 6, 1 / 6, 2 / 3],
];
function samplePoint(element: ParsedElement, weights: [number, number, number]): Vec2 {
  return [
    weights[0] * element.vertices[0][0] + weights[1] * element.vertices[1][0] + weights[2] * element.vertices[2][0],
    weights[0] * element.vertices[0][1] + weights[1] * element.vertices[1][1] + weights[2] * element.vertices[2][1],
  ];
}

interface FieldDirectionCore {
  mappedSamples: number;
  unmappedSamples: number;
  mappedWeight: number;
  unmappedWeight: number;
  sumWDiff: number;
  sumWAbs: number;
  sumWDiff2: number;
  sumWInterp2: number;
  maxAbs: number;
  interpMax: number;
  fromInterpSum2: number;
  fromInterpWeight: number;
  toInterpSum2: number;
  toInterpWeight: number;
  maxInfo: { point: Vec2; valueFrom: number; valueTo: number; difference: number } | null;
  unmappedExamples: Array<{ point: Vec2; fromElement: number }>;
}

interface FieldDifferenceCore {
  overlapArea: number;
  aToB: FieldDirectionCore;
  bToA: FieldDirectionCore;
}

function directionCoreTs(
  from: ParsedRun, fromValues: number[], to: ParsedRun, toValues: number[],
): FieldDirectionCore {
  let mappedSamples = 0, unmappedSamples = 0;
  let mappedWeight = 0, unmappedWeight = 0;
  let sumWDiff = 0, sumWAbs = 0, sumWDiff2 = 0, sumWInterp2 = 0;
  let maxAbs = -1;
  let maxInfo: FieldDirectionCore["maxInfo"] = null;
  const unmappedExamples: FieldDirectionCore["unmappedExamples"] = [];
  let interpMax = 0;
  let fromInterpSum2 = 0, fromInterpWeight = 0, toInterpSum2 = 0, toInterpWeight = 0;
  for (let fromIndex = 0; fromIndex < from.elements.length; fromIndex++) {
    const element = from.elements[fromIndex];
    for (let sampleIndex = 0; sampleIndex < SAMPLE_WEIGHTS.length; sampleIndex++) {
      const weights = SAMPLE_WEIGHTS[sampleIndex];
      const point = samplePoint(element, weights);
      const sampleWeight = element.area / SAMPLE_WEIGHTS.length;
      const fromValue = weights[0] * fromValues[element.nodeIds[0]] + weights[1] * fromValues[element.nodeIds[1]] + weights[2] * fromValues[element.nodeIds[2]];
      const located = evaluateAt(to, toValues, point);
      if (!located) {
        unmappedSamples++;
        unmappedWeight += sampleWeight;
        if (unmappedExamples.length < 10) unmappedExamples.push({ point, fromElement: fromIndex });
        continue;
      }
      const toValue = located.value;
      const difference = fromValue - toValue;
      const absDiff = Math.abs(difference);
      mappedSamples++;
      mappedWeight += sampleWeight;
      sumWDiff += sampleWeight * difference;
      sumWAbs += sampleWeight * absDiff;
      sumWDiff2 += sampleWeight * difference * difference;
      if (absDiff > maxAbs) {
        maxAbs = absDiff;
        maxInfo = { point, valueFrom: fromValue, valueTo: toValue, difference };
      }
      const toElement = to.elements[located.elementIndex];
      const eFrom = element.gradientJumpEstimate;
      const eTo = toElement.gradientJumpEstimate;
      const eInterp = Math.sqrt(0.5 * (eFrom * eFrom + eTo * eTo));
      sumWInterp2 += sampleWeight * eInterp * eInterp;
      if (eInterp > interpMax) interpMax = eInterp;
      fromInterpSum2 += sampleWeight * eFrom * eFrom;
      fromInterpWeight += sampleWeight;
      toInterpSum2 += sampleWeight * eTo * eTo;
      toInterpWeight += sampleWeight;
    }
  }
  return {
    mappedSamples, unmappedSamples, mappedWeight, unmappedWeight,
    sumWDiff, sumWAbs, sumWDiff2, sumWInterp2, maxAbs, interpMax,
    fromInterpSum2, fromInterpWeight, toInterpSum2, toInterpWeight, maxInfo, unmappedExamples,
  };
}

function fieldDifferenceCoreTs(
  runA: ParsedRun, valuesA: number[], runB: ParsedRun, valuesB: number[], bboxTolerance: number,
): FieldDifferenceCore {
  const clips = prepareClips(runB.elements.map(e => e.vertices));
  let overlapArea = 0;
  for (const elementA of runA.elements) {
    for (let i = 0; i < runB.elements.length; i++) {
      const elementB = runB.elements[i];
      if (!boundingBoxesOverlap(elementA.vertices, elementB.vertices, bboxTolerance)) continue;
      const area = polygonIntersectionArea(elementA.vertices, clips[i]);
      if (area <= 0) continue;
      overlapArea += area;
    }
  }
  return {
    overlapArea,
    aToB: directionCoreTs(runA, valuesA, runB, valuesB),
    bToA: directionCoreTs(runB, valuesB, runA, valuesA),
  };
}

function decodeDirectionCore(out: Float64Array, offset: number): FieldDirectionCore | undefined {
  if (offset + 51 > out.length) return undefined;
  const hasMax = out[offset + 14] !== 0;
  const exampleCount = out[offset + 20];
  if (!Number.isInteger(exampleCount) || exampleCount < 0 || exampleCount > 10) return undefined;
  const unmappedExamples: FieldDirectionCore["unmappedExamples"] = [];
  for (let i = 0; i < exampleCount; i++) {
    const base = offset + 21 + i * 3;
    unmappedExamples.push({ point: [out[base], out[base + 1]], fromElement: out[base + 2] });
  }
  return {
    mappedSamples: out[offset], unmappedSamples: out[offset + 1],
    mappedWeight: out[offset + 2], unmappedWeight: out[offset + 3],
    sumWDiff: out[offset + 4], sumWAbs: out[offset + 5], sumWDiff2: out[offset + 6], sumWInterp2: out[offset + 7],
    maxAbs: out[offset + 8], interpMax: out[offset + 9],
    fromInterpSum2: out[offset + 10], fromInterpWeight: out[offset + 11],
    toInterpSum2: out[offset + 12], toInterpWeight: out[offset + 13],
    maxInfo: hasMax ? {
      point: [out[offset + 15], out[offset + 16]],
      valueFrom: out[offset + 17], valueTo: out[offset + 18], difference: out[offset + 19],
    } : null,
    unmappedExamples,
  };
}

function fieldDifferenceCoreWasm(
  runA: ParsedRun, valuesA: number[], runB: ParsedRun, valuesB: number[], bboxTolerance: number,
): FieldDifferenceCore | undefined {
  const na = runA.coordinates.length, nb = runB.coordinates.length;
  const ea = runA.elements.length, eb = runB.elements.length;
  if (valuesA.length !== na || valuesB.length !== nb) return undefined;
  const input = new Float64Array(na * 3 + ea * 5 + nb * 3 + eb * 5);
  let offset = 0;
  // Layout matches the kernel: coords, values, ids, areas, jumps per run.
  for (const node of runA.coordinates) { input[offset++] = node[0]; input[offset++] = node[1]; }
  for (const value of valuesA) input[offset++] = value;
  for (const element of runA.elements) { input[offset++] = element.nodeIds[0]; input[offset++] = element.nodeIds[1]; input[offset++] = element.nodeIds[2]; }
  for (const element of runA.elements) input[offset++] = element.area;
  for (const element of runA.elements) input[offset++] = element.gradientJumpEstimate;
  for (const node of runB.coordinates) { input[offset++] = node[0]; input[offset++] = node[1]; }
  for (const value of valuesB) input[offset++] = value;
  for (const element of runB.elements) { input[offset++] = element.nodeIds[0]; input[offset++] = element.nodeIds[1]; input[offset++] = element.nodeIds[2]; }
  for (const element of runB.elements) input[offset++] = element.area;
  for (const element of runB.elements) input[offset++] = element.gradientJumpEstimate;
  const out = fieldDifferencesKernel(input, na, nb, ea, eb, bboxTolerance);
  if (!out || out.length !== 103) return undefined;
  const aToB = decodeDirectionCore(out, 1);
  const bToA = decodeDirectionCore(out, 52);
  if (!aToB || !bToA) return undefined;
  for (const example of aToB.unmappedExamples) if (example.fromElement >= ea) return undefined;
  for (const example of bToA.unmappedExamples) if (example.fromElement >= eb) return undefined;
  return { overlapArea: out[0], aToB, bToA };
}

function fieldDifferenceCoreDispatch(
  runA: ParsedRun, valuesA: number[], runB: ParsedRun, valuesB: number[], bboxTolerance: number,
): FieldDifferenceCore {
  return fieldDifferenceCoreWasm(runA, valuesA, runB, valuesB, bboxTolerance)
    ?? fieldDifferenceCoreTs(runA, valuesA, runB, valuesB, bboxTolerance);
}

function directionStatsFromCore(direction: "A->B" | "B->A", core: FieldDirectionCore): DirectionStats {
  return {
    sums: {
      weight: core.mappedWeight,
      weightedSquaredDifference: core.sumWDiff2,
      weightedAbsoluteDifference: core.sumWAbs,
      weightedSquaredInterpolationEstimate: core.sumWInterp2,
    },
    direction, samplesTotal: core.mappedSamples + core.unmappedSamples,
    mappedSamples: core.mappedSamples, unmappedSamples: core.unmappedSamples,
    mappedWeight: round(core.mappedWeight), unmappedWeight: round(core.unmappedWeight),
    rmsDifference: core.mappedWeight > 0 ? round(Math.sqrt(core.sumWDiff2 / core.mappedWeight)) : null,
    meanAbsoluteDifference: core.mappedWeight > 0 ? round(core.sumWAbs / core.mappedWeight) : null,
    maxAbsoluteDifference: core.mappedSamples > 0 ? round(core.maxAbs) : null,
    interpolationErrorRms: core.mappedWeight > 0 ? round(Math.sqrt(core.sumWInterp2 / core.mappedWeight)) : null,
    interpolationErrorMax: core.mappedSamples > 0 ? round(core.interpMax) : null,
  };
}

interface FieldSource {
  runId: string | null;
  modelRevision: string | null;
  time: number | null;
  fieldName: string;
  unit: string | null;
  coordinateSource: "reference" | "deformed";
}

function fieldSource(run: ParsedRun, input: FieldRunInput): FieldSource {
  return {
    runId: input.id === undefined ? null : run.id, modelRevision: run.modelRevision,
    time: input.time ?? null, fieldName: run.fieldName, unit: run.unit, coordinateSource: run.frameSource,
  };
}

interface FieldSampleSource extends FieldSource {
  elementIndex: number;
  region: string | null;
  nodeIndices: number[];
  nodeCoordinates: Vec2[];
  nodalValues: number[];
  weights: number[];
}

// Both kernels return the winning point and values. Replay only this sample before
// rounding. A source triangle must generate the sample, not just contain it.
function traceSample(run: ParsedRun, input: FieldRunInput, point: Vec2, value: number, sampled: boolean): FieldSampleSource | null {
  for (const element of run.elements) {
    const candidates = sampled ? SAMPLE_WEIGHTS : [locatePoint(point, element.vertices)];
    for (const weights of candidates) {
      if (!weights) continue;
      if (sampled) {
        const [x, y] = samplePoint(element, weights);
        if (x !== point[0] || y !== point[1]) continue;
      }
      const nodalValues = element.nodeIds.map(i => input.field.values[i]);
      const reconstructed = weights[0] * nodalValues[0] + weights[1] * nodalValues[1] + weights[2] * nodalValues[2];
      if (reconstructed !== value) continue;
      return {
        ...fieldSource(run, input),
        elementIndex: element.index, region: element.region, nodeIndices: [...element.nodeIds],
        nodeCoordinates: element.vertices.map(([x, y]): Vec2 => [x, y]), nodalValues, weights: [...weights],
      };
    }
  }
  return null;
}

function compareFieldDifferencesWith(
  options: FieldDifferencesOptions,
  coreFn: (runA: ParsedRun, valuesA: number[], runB: ParsedRun, valuesB: number[], bboxTolerance: number) => FieldDifferenceCore,
): FieldDifferencesReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Field-difference arguments must be an object.");
  if (options.includeHtml !== undefined && typeof options.includeHtml !== "boolean") throw new Error("includeHtml must be a boolean.");
  const frame = options.frame === undefined ? "reference" : options.frame;
  if (frame !== "reference" && frame !== "deformed") throw new Error("frame must be reference or deformed.");
  const timeTolerance = options.timeTolerance === undefined ? 1e-9 : options.timeTolerance;
  if (!nonNegative(timeTolerance)) throw new Error("timeTolerance must be a non-negative finite number.");
  let excludeRegions: string[] = [];
  if (options.mask !== undefined) {
    if (!options.mask || typeof options.mask !== "object" || Array.isArray(options.mask)) throw new Error("mask must be an object when given.");
    const maskRecord = options.mask as unknown as Record<string, unknown>;
    if (maskRecord.excludeRegions !== undefined) {
      if (!Array.isArray(maskRecord.excludeRegions) || maskRecord.excludeRegions.length > 200) throw new Error("mask.excludeRegions must be an array of region names when given.");
      excludeRegions = maskRecord.excludeRegions.map((region, index) => parseString(region, `mask.excludeRegions[${index}]`, 120));
      if (new Set(excludeRegions).size !== excludeRegions.length) throw new Error("mask.excludeRegions repeats a region name.");
    }
  }
  const runARaw = parseRun(options.runA, "A", frame);
  const runBRaw = parseRun(options.runB, "B", frame);
  if (runARaw.id === runBRaw.id) throw new Error(`runA and runB must have distinct ids ("${runARaw.id}").`);
  if (runARaw.fieldName !== runBRaw.fieldName) throw new Error(`Field names differ: runA "${runARaw.fieldName}" vs runB "${runBRaw.fieldName}".`);
  if (runARaw.unit !== null && runBRaw.unit !== null && runARaw.unit !== runBRaw.unit) {
    throw new Error(`Field units differ: runA "${runARaw.unit}" vs runB "${runBRaw.unit}"; convert to a common unit first.`);
  }
  if (!(Math.abs(runARaw.time - runBRaw.time) <= timeTolerance * Math.max(1, Math.abs(runARaw.time), Math.abs(runBRaw.time)))) {
    throw new Error(`run times must match within timeTolerance: runA t=${runARaw.time} vs runB t=${runBRaw.time}.`);
  }
  const excludedSet = new Set(excludeRegions);
  const runA = applyMask(runARaw, excludedSet);
  const runB = applyMask(runBRaw, excludedSet);
  if (runA.elements.length === 0) throw new Error("runA has no elements left after applying mask.excludeRegions.");
  if (runB.elements.length === 0) throw new Error("runB has no elements left after applying mask.excludeRegions.");
  computeGradientJumps(runA);
  computeGradientJumps(runB);
  const valuesA = options.runA.field.values;
  const valuesB = options.runB.field.values;

  // Geometric overlap by triangle clipping and both interior-sample sweeps.
  const areaScale = Math.max(1, runA.totalArea, runB.totalArea);
  const bboxTolerance = 1e-9 * Math.sqrt(areaScale);
  const core = coreFn(runA, valuesA, runB, valuesB, bboxTolerance);
  const aCore = core.aToB, bCore = core.bToA;
  const aStats = directionStatsFromCore("A->B", aCore);
  const bStats = directionStatsFromCore("B->A", bCore);
  let overlapArea = Math.min(core.overlapArea, runA.totalArea, runB.totalArea);
  const uncoveredAreaA = Math.max(0, runA.totalArea - overlapArea);
  const uncoveredAreaB = Math.max(0, runB.totalArea - overlapArea);
  const coveredFractionA = runA.totalArea > 0 ? Math.min(1, overlapArea / runA.totalArea) : 0;
  const coveredFractionB = runB.totalArea > 0 ? Math.min(1, overlapArea / runB.totalArea) : 0;

  const totalMappedWeight = aCore.mappedWeight + bCore.mappedWeight;
  const totalUnmappedWeight = aCore.unmappedWeight + bCore.unmappedWeight;
  const totalMappedSamples = aStats.mappedSamples + bStats.mappedSamples;
  const totalUnmappedSamples = aStats.unmappedSamples + bStats.unmappedSamples;
  const totalSamples = totalMappedSamples + totalUnmappedSamples;
  const combinedSumWDiff2 = aCore.sumWDiff2 + bCore.sumWDiff2;
  const combinedSumWAbs = aCore.sumWAbs + bCore.sumWAbs;
  const combinedSumWInterp2 = aCore.sumWInterp2 + bCore.sumWInterp2;
  const combinedMaxAbs = Math.max(aCore.maxAbs, bCore.maxAbs);
  const fieldDifferenceAvailable = totalMappedSamples > 0 && totalMappedWeight > 0;
  const fieldDifferenceReason = fieldDifferenceAvailable ? undefined : "No mapped interior sample points exist between the two meshes.";
  let maxDifferenceAt: FieldDifferencesReport["fieldDifference"]["maxDifferenceAt"] = null;
  const fromA = !!aCore.maxInfo && (!bCore.maxInfo || aCore.maxAbs >= bCore.maxAbs);
  const peak = fromA ? aCore.maxInfo : bCore.maxInfo;
  if (fieldDifferenceAvailable && peak) {
    const valueA = fromA ? peak.valueFrom : peak.valueTo;
    const valueB = fromA ? peak.valueTo : peak.valueFrom;
    maxDifferenceAt = {
      direction: fromA ? "A->B" : "B->A", point: round2(peak.point),
      valueA: round(valueA), valueB: round(valueB), difference: round(valueA - valueB),
      sources: {
        A: traceSample(runA, options.runA, peak.point, valueA, fromA),
        B: traceSample(runB, options.runB, peak.point, valueB, !fromA),
      },
    };
  }
  const interpolationEstimateRms = totalMappedWeight > 0 ? round(Math.sqrt(combinedSumWInterp2 / totalMappedWeight)) : null;
  const interpolationEstimateMax = totalMappedSamples > 0 ? round(Math.max(aCore.interpMax, bCore.interpMax)) : null;
  const rmsDifference = fieldDifferenceAvailable ? round(Math.sqrt(combinedSumWDiff2 / totalMappedWeight)) : null;
  const meanAbsoluteDifference = fieldDifferenceAvailable ? round(combinedSumWAbs / totalMappedWeight) : null;
  const maxAbsoluteDifference = fieldDifferenceAvailable ? round(combinedMaxAbs) : null;

  const onlyInA = runA.allRegions.filter(region => !runB.allRegions.includes(region));
  const onlyInB = runB.allRegions.filter(region => !runA.allRegions.includes(region));
  const fieldUnit = runARaw.unit ?? runBRaw.unit ?? null;
  const findings: string[] = [];
  findings.push(`Field comparison "${runARaw.fieldName}" (unit ${fieldUnit ?? "undeclared"}) at matched time t=${runARaw.time} in the ${frame} frame; nodes ${runARaw.nodeCount}/${runBRaw.nodeCount}, elements ${runARaw.elements.length}/${runBRaw.elements.length}.`);
  if (fieldUnit === null) findings.push("Neither run declares a field unit. Values are compared as supplied.");
  else if (runARaw.unit === null || runBRaw.unit === null) findings.push(`Field unit is declared on only one run (using label "${fieldUnit}" for display only); values are compared as supplied.`);
  if (frame === "deformed") {
    findings.push(`Deformed-coordinate mapping selected: ${runARaw.hasDeformedNodes ? "runA" : "runA has no deformedNodes and uses reference coordinates"} / ${runBRaw.hasDeformedNodes ? "runB uses deformed coordinates" : "runB has no deformedNodes and uses reference coordinates"}; field differences are evaluated in deformed space.`);
  } else if (runARaw.hasDeformedNodes || runBRaw.hasDeformedNodes) {
    findings.push("Reference frame selected: reference nodes define geometric mapping even where deformedNodes are supplied; deformed coordinates are not used for comparison.");
  }
  if (excludeRegions.length > 0) findings.push(`Masked excluded regions [${excludeRegions.join(", ")}]: runA ${runA.maskedElementCount} element(s)/area ${round(runA.maskedArea)}, runB ${runB.maskedElementCount} element(s)/area ${round(runB.maskedArea)}.`);
  if (onlyInA.length > 0) findings.push(`Regions present only in runA: ${onlyInA.join(", ")}.`);
  if (onlyInB.length > 0) findings.push(`Regions present only in runB: ${onlyInB.join(", ")}.`);
  findings.push(`Overlap: areaA ${round(runA.totalArea)}, areaB ${round(runB.totalArea)}, overlap ${round(overlapArea)}, covered fractions ${round(coveredFractionA)} / ${round(coveredFractionB)}, uncovered areas ${round(uncoveredAreaA)} / ${round(uncoveredAreaB)}.`);
  findings.push(`Unmapped samples: ${totalUnmappedSamples}/${totalSamples} (fraction ${totalSamples > 0 ? round(totalUnmappedSamples / totalSamples) : 0}; area estimate ${round(totalUnmappedWeight)}; mapped area estimate ${round(totalMappedWeight)}).`);
  if (fieldDifferenceAvailable) {
    findings.push(`Field difference (A − B): RMS ${rmsDifference}, mean absolute ${meanAbsoluteDifference}, max absolute ${maxAbsoluteDifference}; interpolation error estimate (gradient-jump P1) RMS ${interpolationEstimateRms}, max ${interpolationEstimateMax}; coverage fractions ${round(coveredFractionA)} / ${round(coveredFractionB)} alongside the error norms.`);
  } else {
    findings.push(`Field difference unavailable: ${fieldDifferenceReason}`);
  }
  findings.push(`Coverage summary: covered A ${round(coveredFractionA)} (${round(runA.totalArea)} area), covered B ${round(coveredFractionB)} (${round(runB.totalArea)} area), overlap ${round(overlapArea)}, unmapped samples ${totalUnmappedSamples}, mapped samples ${totalMappedSamples}.`);

  const unmappedExamples = [
    ...aCore.unmappedExamples.map(item => ({ direction: "A->B" as const, point: round2(item.point), region: runA.elements[item.fromElement]?.region ?? null })),
    ...bCore.unmappedExamples.map(item => ({ direction: "B->A" as const, point: round2(item.point), region: runB.elements[item.fromElement]?.region ?? null })),
  ].slice(0, 10);

  const report: FieldDifferencesReport = {
    version: 1,
    sources: { A: fieldSource(runA, options.runA), B: fieldSource(runB, options.runB) },
    settings: { frame, timeTolerance, excludeRegions },
    runs: {
      A: { id: runARaw.id, time: runARaw.time, fieldName: runARaw.fieldName, unit: runARaw.unit, nodeCount: runARaw.nodeCount, elementCount: runARaw.elements.length, coordinateSource: runARaw.frameSource },
      B: { id: runBRaw.id, time: runBRaw.time, fieldName: runBRaw.fieldName, unit: runBRaw.unit, nodeCount: runBRaw.nodeCount, elementCount: runBRaw.elements.length, coordinateSource: runBRaw.frameSource },
      timesMatched: true,
    },
    field: { name: runARaw.fieldName, unit: fieldUnit, unitsCompatible: true },
    regions: { regionsA: runA.allRegions, regionsB: runB.allRegions, onlyInA, onlyInB, excludedRegions: excludeRegions },
    overlap: {
      areaA: round(runA.totalArea), areaB: round(runB.totalArea), overlapArea: round(overlapArea),
      uncoveredAreaA: round(uncoveredAreaA), uncoveredAreaB: round(uncoveredAreaB),
      coveredFractionA: round(coveredFractionA), coveredFractionB: round(coveredFractionB),
      maskedElementsA: runA.maskedElementCount, maskedElementsB: runB.maskedElementCount,
      maskedAreaA: round(runA.maskedArea), maskedAreaB: round(runB.maskedArea),
    },
    unmappedSamples: {
      totalSamples, mappedSamples: totalMappedSamples, unmappedSamples: totalUnmappedSamples,
      unmappedFraction: totalSamples > 0 ? round(totalUnmappedSamples / totalSamples) : 0,
      unmappedAreaEstimate: round(totalUnmappedWeight), mappedAreaEstimate: round(totalMappedWeight),
      examples: unmappedExamples,
    },
    interpolationError: {
      method: "gradient-jump P1 estimate",
      estimateRms: interpolationEstimateRms, estimateMax: interpolationEstimateMax,
      ...(interpolationEstimateRms === null ? { reason: "No mapped samples are available to estimate interpolation error." } : {}),
      A: { estimateRms: aStats.interpolationErrorRms, estimateMax: aStats.interpolationErrorMax, mappedSamples: aStats.mappedSamples },
      B: { estimateRms: bStats.interpolationErrorRms, estimateMax: bStats.interpolationErrorMax, mappedSamples: bStats.mappedSamples },
    },
    fieldDifference: {
      available: fieldDifferenceAvailable, ...(fieldDifferenceReason ? { reason: fieldDifferenceReason } : {}),
      mappedSamples: totalMappedSamples,
      rmsDifference, meanAbsoluteDifference, maxAbsoluteDifference, maxDifferenceAt,
      byDirection: { aToB: aStats, bToA: bStats },
    },
    coverageSummary: `covered A ${round(coveredFractionA)}, covered B ${round(coveredFractionB)}, overlap ${round(overlapArea)}, mapped samples ${totalMappedSamples}, unmapped samples ${totalUnmappedSamples}, RMS difference ${rmsDifference ?? "null"}, interpolation error estimate ${interpolationEstimateRms ?? "null"}`,
    findings: [...new Set(findings)],
    formula: "Each run is a 2D triangular mesh with scalar nodal P1 field values; element area and centroid are triangle measures, and the local field gradient is ∇f = Σ_i f_i ∇λ_i from the barycentric shape functions λ_i. Source/target element triangles are intersected in 2D to compute overlap area; covered fraction = overlap / patch area and uncovered area = patch area − overlap (clipped at zero). Each triangle contributes three interior sample points at barycentric coordinates (2/3,1/6,1/6), (1/6,2/3,1/6), (1/6,1/6,2/3), each weighted by element area / 3. For an A-to-B sample point inside both meshes, fields are evaluated by P1 interpolation f(x) = Σ_i λ_i f_i, difference d = f_A(x) − f_B(x); B-to-A samples mirror the check. Weighted RMS difference = sqrt(Σ w d² / Σ w), mean absolute difference = Σ w |d| / Σ w, max absolute difference = max |d|, and unmapped samples are interior points outside the other mesh with area estimate Σ w. Interpolation error is estimated a posteriori for each element as h_e |∇f_e − ∇f_patch| where ∇f_patch is the area-weighted average gradient over triangles sharing a node and h_e is the element's maximum edge length; mapped-sample interpolation error is sqrt(½(e_A² + e_B²)) weighted-RMS aggregated. Masks remove elements whose region is listed in excludeRegions from both meshes and report their count/area.",
    assumptions: [
      "Peak sources use zero-based input indices and P1 interpolation without nodal averaging. Run ids, times, revisions and units are null when not supplied.",
      "Supported meshes are 2D triangular P1 meshes with reference nodes (and optional deformedNodes); scalar nodal field values are finite. Comparisons use reference coordinates by default (common reference frame) or deformed coordinates when frame is 'deformed' and deformedNodes are provided, falling back to reference coordinates for a run without deformedNodes.",
      "Runs must have the same field name and matched physical times within timeTolerance × max(1, |tA|, |tB|); declared field units must agree when both are supplied (no conversion is performed), and an undeclared unit on one side is noted in findings while values are compared as supplied.",
      "Sample points are three interior barycentric points per element weighted by element area/3; a point is mapped when it lies inside a triangle of the other mesh (barycentric coordinates within 1e-11 inclusive), otherwise it is an unmapped sample. Overlap area comes from independent triangle clipping in 2D and unmapped area estimates from sample weights may differ slightly from uncovered geometric area on coarse meshes.",
      "Field differences and interpolation error use P1 interpolation of the supplied nodal values; for the same linear field on different triangulations of the same domain, interpolation is exact so both the difference and gradient-jump interpolation error estimate are zero while overlap coverage still reflects geometry.",
      "The interpolation-error estimate is an a-posteriori gradient-jump magnitude times element size (Zienkiewicz–Zhu style jump with area-weighted nodal patch average), not an exact error against an unknown continuous solution; linear fields have zero gradient jumps and zero estimate, while nonlinear fields produce a nonzero estimate reported separately from the field difference.",
      "Masking excludes elements whose region equals an excluded name from both runs before geometry, overlap, sampling and gradient-jump calculations; masked counts and areas are reported. Regions present in only one unmasked run are listed but not automatically masked; the caller can exclude them explicitly when a region was removed from one model.",
      "RMS/mean/max values combine A-to-B and B-to-A mapped samples weighted by their element-area sample weights; per-direction statistics are also reported. maxDifferenceAt records the largest signed difference A − B and its direction/point/values for one mesh orientation, and coverageSummary/findings quote coverage fractions alongside the norms.",
    ],
    exclusions: [
      "No 3D volume/surface mesh conversion, hanging-node treatment, nearest-neighbour extrapolation, conservative flux transfer, field smoothing or finite-element solve is performed; only explicit 2D triangular P1 meshes and scalar nodal fields are compared.",
      "Unmapped samples are not extrapolated or filled: points outside the other mesh are counted and listed as examples, never assigned values, and field-difference norms cover mapped interior samples only while overlap/unmapped metrics quantify coverage separately.",
      "The gradient-jump interpolation error is an estimate of local P1 interpolation error, not a rigorous bound, exact solution error or solver discretization error; it can be nonzero for any curved field and zero for linear fields even when the two meshes differ.",
      "Physical time matching is checked from the supplied run times only; transient interpolation between times, time-step revision comparison, boundary-condition compatibility and whether the nodal fields came from the same case/solver are not verified.",
      "Masking is by exact element region label strings; it does not infer removed geometric regions or detect region mismatch automatically, and undeclared material interfaces or sub-element partial masks cannot be represented.",
      "No files, project state or result readers are touched; coordinates, times, region labels and field values are caller-supplied and must share consistent units.",
    ],
  };
  if (options.includeHtml) report.html = fieldDifferencesHtml(report);
  return report;
}

export function compareFieldDifferences(options: FieldDifferencesOptions): FieldDifferencesReport {
  return compareFieldDifferencesWith(options, fieldDifferenceCoreDispatch);
}

/** Oracle/fallback path using only the TypeScript numeric core. */
export function compareFieldDifferencesTs(options: FieldDifferencesOptions): FieldDifferencesReport {
  return compareFieldDifferencesWith(options, fieldDifferenceCoreTs);
}

export function fieldDifferencesTool(): AppTool {
  return {
    name: "app__run_field_differences",
    description:
      "Read-only field differences on dissimilar 2D triangular meshes. Accepts runA and runB {id?, modelRevision?, time?, nodes:[[x,y]...], deformedNodes?, elements:[{nodes:[i,j,k], region?}], field:{name, unit?, values[]}}, optional frame:'reference'|'deformed', timeTolerance and mask:{excludeRegions?}. Requires matching field name and time (throws on mismatch) and compares declared units. Reports overlap area/uncovered areas/covered fractions mapped from triangle clipping, unmapped sample counts/fractions/area estimates and examples, gradient-jump P1 interpolation-error estimate (RMS/max, per direction), field-difference RMS/mean absolute/max absolute with max difference point, original triangle indices, nodal values and P1 weights for each run, and per-direction statistics, region lists including only-in-one and masked counts/areas, coverageSummary, findings, formula, assumptions and exclusions. Same linear field on different triangulations yields zero difference and zero interpolation estimate; masks exclude named regions from both meshes. Set includeHtml for a standalone HTML report with weighted sums and embedded JSON. Never reads files, solves or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["runA", "runB"],
      properties: {
        includeHtml: { type: "boolean", description: "Return a standalone HTML report with embedded JSON in html." },
        frame: { type: "string", enum: ["reference", "deformed"] },
        timeTolerance: { type: "number", minimum: 0 },
        mask: {
          type: "object", additionalProperties: false,
          properties: { excludeRegions: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } } },
        },
        runA: {
          type: "object", additionalProperties: false, required: ["nodes", "elements", "field"],
          properties: {
            id: { type: "string", minLength: 1 },
            modelRevision: { type: "string", minLength: 1, maxLength: 160 },
            time: { type: "number" },
            nodes: { type: "array", minItems: 3, maxItems: 5000, items: { type: "array", minItems: 2, maxItems: 2, items: { type: "number" } } },
            deformedNodes: { type: "array", minItems: 3, maxItems: 5000, items: { type: "array", minItems: 2, maxItems: 2, items: { type: "number" } } },
            elements: {
              type: "array", minItems: 1, maxItems: 2000,
              items: {
                type: "object", additionalProperties: false, required: ["nodes"],
                properties: { nodes: { type: "array", minItems: 3, maxItems: 3, items: { type: "integer", minimum: 0 } }, region: { type: "string", minLength: 1 } },
              },
            },
            field: {
              type: "object", additionalProperties: false, required: ["name", "values"],
              properties: {
                name: { type: "string", minLength: 1 }, unit: { type: "string", minLength: 1 },
                values: { type: "array", minItems: 3, maxItems: 5000, items: { type: "number" } },
              },
            },
          },
        },
        runB: {
          type: "object", additionalProperties: false, required: ["nodes", "elements", "field"],
          properties: {
            id: { type: "string", minLength: 1 },
            modelRevision: { type: "string", minLength: 1, maxLength: 160 },
            time: { type: "number" },
            nodes: { type: "array", minItems: 3, maxItems: 5000, items: { type: "array", minItems: 2, maxItems: 2, items: { type: "number" } } },
            deformedNodes: { type: "array", minItems: 3, maxItems: 5000, items: { type: "array", minItems: 2, maxItems: 2, items: { type: "number" } } },
            elements: {
              type: "array", minItems: 1, maxItems: 2000,
              items: {
                type: "object", additionalProperties: false, required: ["nodes"],
                properties: { nodes: { type: "array", minItems: 3, maxItems: 3, items: { type: "integer", minimum: 0 } }, region: { type: "string", minLength: 1 } },
              },
            },
            field: {
              type: "object", additionalProperties: false, required: ["name", "values"],
              properties: {
                name: { type: "string", minLength: 1 }, unit: { type: "string", minLength: 1 },
                values: { type: "array", minItems: 3, maxItems: 5000, items: { type: "number" } },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => compareFieldDifferences(args as unknown as FieldDifferencesOptions),
  };
}
