/**
 * Boundary-load resultants and local frames over an explicit surface mesh
 * (pure, Electron-free).
 *
 * Integrates constant pressure or traction loads over declared boundary facets
 * (triangles, or quads split fan-wise into planar triangles) and reports the
 * resultant force and moment about a user-selected origin, globally and in an
 * optional right-handed orthonormal local frame, grouped by region. Pressure
 * acts opposite the chosen outward normal (selected by the facet `side`), so
 * flipping the shell side flips a pressure load; traction vectors are explicit
 * force-per-area directions (global or local-frame components). Coverage
 * checks compare supplied region area with an expected area, optional normal
 * references flag facets pointing the wrong way, and a closed consistently
 * wound manifold gets a signed-volume orientation check. Nothing is read from
 * disk, solved or written.
 */
import type { AppTool } from "../chat/appTools";
import { closedSurfaceKernel } from "./kkssCore";

export type NodeId = string | number;
export type Vec3 = [number, number, number];
export type ShellSide = "positive" | "negative";

export interface ResultantNode {
  id: NodeId;
  x: number;
  y: number;
  z: number;
}

export interface ResultantFacet {
  nodes: NodeId[];
  region?: string;
  side?: ShellSide;
}

export interface ResultantLoad {
  region: string;
  kind: "pressure" | "traction";
  pressure?: number;
  traction?: Vec3;
  tractionFrame?: "global" | "local";
  normalReference?: Vec3;
}

export interface CoverageCheckInput {
  region: string;
  expectedArea: number;
  tolerancePercent?: number;
  note?: string;
}

export interface LocalFrameInput {
  /** Three right-handed orthonormal global axes [ex, ey, ez]. */
  axes: [Vec3, Vec3, Vec3];
}

export interface LoadResultantsOptions {
  nodes: ResultantNode[];
  facets: ResultantFacet[];
  loads: ResultantLoad[];
  origin?: Vec3;
  localFrame?: LocalFrameInput;
  coverage?: CoverageCheckInput[];
  forceUnit?: string;
  lengthUnit?: string;
}

export interface RegionResultant {
  region: string;
  facetCount: number;
  validTriangleCount: number;
  totalArea: number;
  loadedFacetCount: number;
  loadedArea: number;
  loadedFraction: number;
  forceGlobal: Vec3;
  momentGlobal: Vec3;
  forceLocal?: Vec3;
  momentLocal?: Vec3;
}

export interface CoverageCheckResult {
  region: string;
  expectedArea: number;
  actualArea: number;
  loadedArea: number;
  loadedFraction: number;
  relativeErrorPercent: number;
  tolerancePercent: number;
  areaOk: boolean;
  loadApplied: boolean;
  ok: boolean;
  reason?: string;
  note?: string;
}

export interface InvertedFace {
  loadRegion: string;
  facetIndex: number;
  region: string;
  area: number;
  dot: number;
  outwardNormal: Vec3;
  referenceNormal: Vec3;
}

export interface ClosedSurfaceCheck {
  closed: boolean;
  edgeCount: number;
  unpairedEdgeCount: number;
  windingMismatchEdgeCount: number;
  consistentOrientation: boolean | null;
  signedVolume: number | null;
  outwardOrientation: boolean | null;
  reason?: string;
}

export interface LoadResultantReport {
  version: 1;
  units: { force?: string; length?: string };
  origin: Vec3;
  localFrame: { axes: [Vec3, Vec3, Vec3] } | null;
  regions: RegionResultant[];
  total: {
    facetCount: number;
    validTriangleCount: number;
    totalArea: number;
    loadedArea: number;
    forceGlobal: Vec3;
    momentGlobal: Vec3;
    forceLocal?: Vec3;
    momentLocal?: Vec3;
  };
  coverage: CoverageCheckResult[];
  invertedFaces: InvertedFace[];
  closedSurface: ClosedSurfaceCheck;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

interface ParsedTriangle {
  points: [Vec3, Vec3, Vec3];
  areaVec: Vec3;
  area: number;
  normal: Vec3;
  centroid: Vec3;
}

interface ParsedFacet {
  index: number;
  region: string;
  side: ShellSide;
  nodeIndices: number[];
  triangles: ParsedTriangle[];
  area: number;
  areaVec: Vec3;
}

interface ParsedLoad {
  index: number;
  region: string;
  kind: "pressure" | "traction";
  pressure?: number;
  tractionGlobal?: Vec3;
  normalReference: Vec3 | null;
}

interface RegionAccumulator {
  region: string;
  facetCount: number;
  validTriangleCount: number;
  totalArea: number;
  loadedFacetCount: number;
  loadedArea: number;
  forceGlobal: Vec3;
  momentGlobal: Vec3;
}

const round = (value: number): number => Number(value.toPrecision(12));
const roundVec = (value: Vec3): Vec3 => [round(value[0]), round(value[1]), round(value[2])];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const magnitude = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonEmpty = (value: unknown, name: string, max = 120): string => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} must be a non-empty string.`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${name} is limited to ${max} characters.`);
  return text;
};
const parseVec3 = (value: unknown, name: string): Vec3 => {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(finite)) throw new Error(`${name} must be an array of three finite numbers.`);
  return [value[0], value[1], value[2]];
};
function parseNodes(raw: unknown): { coords: Vec3[]; indicesById: Map<NodeId, number> } {
  if (!Array.isArray(raw) || raw.length < 3) throw new Error("nodes needs at least three nodes.");
  if (raw.length > 100000) throw new Error("nodes is limited to 100000 entries.");
  const coords: Vec3[] = [];
  const indicesById = new Map<NodeId, number>();
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`nodes[${i}] must be an object.`);
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" && typeof row.id !== "number") throw new Error(`nodes[${i}].id must be a string or number.`);
    if (typeof row.id === "string" && !row.id.trim()) throw new Error(`nodes[${i}].id must be non-empty.`);
    const id = row.id as NodeId;
    if (indicesById.has(id)) throw new Error(`Duplicate node id "${String(row.id)}".`);
    if (!finite(row.x) || !finite(row.y) || !finite(row.z)) throw new Error(`nodes[${i}] coordinates must be finite numbers.`);
    indicesById.set(id, coords.length);
    coords.push([row.x, row.y, row.z]);
  }
  return { coords, indicesById };
}

function parseLocalFrame(raw: unknown): [Vec3, Vec3, Vec3] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("localFrame must be an object with axes.");
  const axesRaw = (raw as Record<string, unknown>).axes;
  if (!Array.isArray(axesRaw) || axesRaw.length !== 3) throw new Error("localFrame.axes must contain three axis vectors.");
  const axes = axesRaw.map((axis, index) => parseVec3(axis, `localFrame.axes[${index}]`)) as [Vec3, Vec3, Vec3];
  for (let i = 0; i < 3; i++) {
    const length = magnitude(axes[i]);
    if (Math.abs(length - 1) > 1e-5) throw new Error(`localFrame.axes[${i}] must be a unit vector (length ${length}).`);
  }
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
    if (Math.abs(dot(axes[i], axes[j])) > 1e-5) throw new Error(`localFrame.axes[${i}] and axes[${j}] must be orthogonal.`);
  }
  const handedness = dot(axes[0], cross(axes[1], axes[2]));
  if (Math.abs(handedness - 1) > 1e-5) throw new Error("localFrame.axes must be a right-handed orthonormal basis (ex × ey = ez).");
  return axes;
}

function parseLoads(raw: unknown, axes: [Vec3, Vec3, Vec3] | null): ParsedLoad[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error("loads needs at least one load.");
  if (raw.length > 100) throw new Error("loads is limited to 100 entries.");
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`loads[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    const region = nonEmpty(row.region, `loads[${index}].region`);
    if (row.kind !== "pressure" && row.kind !== "traction") throw new Error(`loads[${index}].kind must be pressure or traction.`);
    let pressure: number | undefined;
    let tractionGlobal: Vec3 | undefined;
    if (row.kind === "pressure") {
      if (!finite(row.pressure)) throw new Error(`loads[${index}].pressure must be a finite number for a pressure load.`);
      pressure = row.pressure;
    } else {
      const vector = parseVec3(row.traction, `loads[${index}].traction`);
      if (row.tractionFrame !== undefined && row.tractionFrame !== "global" && row.tractionFrame !== "local") throw new Error(`loads[${index}].tractionFrame must be global or local.`);
      if (row.tractionFrame === "local") {
        if (!axes) throw new Error(`loads[${index}] uses tractionFrame "local" but no localFrame was supplied.`);
        tractionGlobal = [
          vector[0] * axes[0][0] + vector[1] * axes[1][0] + vector[2] * axes[2][0],
          vector[0] * axes[0][1] + vector[1] * axes[1][1] + vector[2] * axes[2][1],
          vector[0] * axes[0][2] + vector[1] * axes[1][2] + vector[2] * axes[2][2],
        ];
      } else {
        tractionGlobal = vector;
      }
    }
    let normalReference: Vec3 | null = null;
    if (row.normalReference !== undefined) {
      const reference = parseVec3(row.normalReference, `loads[${index}].normalReference`);
      const length = magnitude(reference);
      if (!(length > 0)) throw new Error(`loads[${index}].normalReference must be a non-zero vector.`);
      normalReference = scale(reference, 1 / length);
    }
    return {
      index, region, kind: row.kind,
      ...(pressure !== undefined ? { pressure } : {}),
      ...(tractionGlobal ? { tractionGlobal } : {}),
      normalReference,
    };
  });
}

function parseCoverage(raw: unknown): Array<{ region: string; expectedArea: number; tolerancePercent: number; note?: string }> {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error("coverage must be an array when given.");
  if (raw.length > 100) throw new Error("coverage is limited to 100 checks.");
  const seen = new Set<string>();
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`coverage[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    const region = nonEmpty(row.region, `coverage[${index}].region`);
    if (seen.has(region)) throw new Error(`Duplicate coverage check for region "${region}".`);
    seen.add(region);
    if (!finite(row.expectedArea) || row.expectedArea <= 0) throw new Error(`coverage[${index}].expectedArea must be a positive finite number.`);
    const tolerancePercent = row.tolerancePercent === undefined ? 1 : row.tolerancePercent;
    if (!finite(tolerancePercent) || tolerancePercent < 0) throw new Error(`coverage[${index}].tolerancePercent must be a non-negative finite number.`);
    const note = row.note === undefined ? undefined : nonEmpty(row.note, `coverage[${index}].note`, 240);
    return { region, expectedArea: row.expectedArea, tolerancePercent, ...(note ? { note } : {}) };
  });
}

function triangleFromPoints(p0: Vec3, p1: Vec3, p2: Vec3): { triangle?: ParsedTriangle; degenerate: boolean } {
  const e1 = sub(p1, p0);
  const e2 = sub(p2, p0);
  const areaVec = scale(cross(e1, e2), 0.5);
  const area = magnitude(areaVec);
  const scaleEdges = magnitude(e1) * magnitude(e2);
  if (!(area > 0) || !Number.isFinite(area) || !(scaleEdges > 0) || area <= scaleEdges * 1e-12) {
    return { degenerate: true };
  }
  return {
    degenerate: false,
    triangle: {
      points: [p0, p1, p2],
      areaVec,
      area,
      normal: scale(areaVec, 1 / area),
      centroid: [(p0[0] + p1[0] + p2[0]) / 3, (p0[1] + p1[1] + p2[1]) / 3, (p0[2] + p1[2] + p2[2]) / 3],
    },
  };
}

function parseFacets(raw: unknown, coords: Vec3[], indicesById: Map<NodeId, number>, findings: string[]): ParsedFacet[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error("facets needs at least one facet.");
  if (raw.length > 100000) throw new Error("facets is limited to 100000 entries.");
  const facets: ParsedFacet[] = [];
  for (let index = 0; index < raw.length; index++) {
    const item = raw[index];
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`facets[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    if (!Array.isArray(row.nodes) || row.nodes.length < 3 || row.nodes.length > 4) throw new Error(`facets[${index}].nodes must list three or four node ids.`);
    const rawNodes = row.nodes;
    const nodeIds = new Array<number>(rawNodes.length);
    for (let i = 0; i < rawNodes.length; i++) {
      const id = rawNodes[i];
      if (typeof id !== "string" && typeof id !== "number") throw new Error(`facets[${index}].nodes[${i}] must be a string or number.`);
      const nodeIndex = indicesById.get(id as NodeId);
      if (nodeIndex === undefined) throw new Error(`facets[${index}] references unknown node id "${String(id)}".`);
      nodeIds[i] = nodeIndex;
    }
    const repeated = nodeIds.length === 3
      ? nodeIds[0] === nodeIds[1] || nodeIds[1] === nodeIds[2] || nodeIds[0] === nodeIds[2]
      : nodeIds[0] === nodeIds[1] || nodeIds[0] === nodeIds[2] || nodeIds[0] === nodeIds[3]
        || nodeIds[1] === nodeIds[2] || nodeIds[1] === nodeIds[3] || nodeIds[2] === nodeIds[3];
    if (repeated) throw new Error(`facets[${index}] repeats a node id.`);
    const region = row.region === undefined ? "default" : nonEmpty(row.region, `facets[${index}].region`);
    const side = row.side === undefined ? "positive" : row.side;
    if (side !== "positive" && side !== "negative") throw new Error(`facets[${index}].side must be positive or negative.`);
    const triangles: ParsedTriangle[] = [];
    let degenerateCount = 0;
    const p0 = coords[nodeIds[0]];
    const first = triangleFromPoints(p0, coords[nodeIds[1]], coords[nodeIds[2]]);
    if (first.triangle) triangles.push(first.triangle); else degenerateCount++;
    if (nodeIds.length === 4) {
      const second = triangleFromPoints(p0, coords[nodeIds[2]], coords[nodeIds[3]]);
      if (second.triangle) triangles.push(second.triangle); else degenerateCount++;
    }
    if (!triangles.length) {
      findings.push(`Facet ${index} in region "${region}" has zero area and was skipped.`);
      continue;
    }
    if (degenerateCount > 0) {
      findings.push(`Facet ${index} in region "${region}" had ${degenerateCount} degenerate triangle(s) skipped.`);
    }
    let areaVec: Vec3 = triangles[0].areaVec;
    let area = triangles[0].area;
    if (triangles.length > 1) {
      areaVec = add(areaVec, triangles[1].areaVec);
      area += triangles[1].area;
    }
    facets.push({ index, region, side, nodeIndices: nodeIds, triangles, area, areaVec });
  }
  return facets;
}

function toLocal(value: Vec3, axes: [Vec3, Vec3, Vec3]): Vec3 {
  return [round(dot(axes[0], value)), round(dot(axes[1], value)), round(dot(axes[2], value))];
}

interface ClosedSurfaceCore {
  edgeCount: number;
  unpairedEdgeCount: number;
  windingMismatchEdgeCount: number;
  signedVolume: number;
}

/** TypeScript oracle/fallback for the closed-surface edge, winding and volume audit. */
export function closedSurfaceCoreTs(facets: Pick<ParsedFacet, "nodeIndices" | "triangles">[]): ClosedSurfaceCore {
  const edges = new Map<number, { count: number; forward: number; backward: number }>();
  for (const facet of facets) {
    for (let i = 0; i < facet.nodeIndices.length; i++) {
      const a = facet.nodeIndices[i];
      const b = facet.nodeIndices[(i + 1) % facet.nodeIndices.length];
      if (a === b) continue;
      const forward = a < b;
      const key = forward ? a * 1000000 + b : b * 1000000 + a;
      const entry = edges.get(key) ?? { count: 0, forward: 0, backward: 0 };
      entry.count++;
      if (forward) entry.forward++; else entry.backward++;
      edges.set(key, entry);
    }
  }
  let unpairedEdgeCount = 0;
  let windingMismatchEdgeCount = 0;
  for (const edge of edges.values()) {
    if (edge.count !== 2) unpairedEdgeCount++;
    else if (edge.forward !== 1 || edge.backward !== 1) windingMismatchEdgeCount++;
  }
  let signedVolume = 0;
  for (const facet of facets) for (const triangle of facet.triangles) {
    const [p0, p1, p2] = triangle.points;
    signedVolume += dot(p0, cross(p1, p2)) / 6;
  }
  return { edgeCount: edges.size, unpairedEdgeCount, windingMismatchEdgeCount, signedVolume };
}

function closedSurfaceCoreWasm(
  facets: ParsedFacet[],
  coords: Vec3[],
): ClosedSurfaceCore | undefined {
  const nodeCount = coords.length;
  const facetCount = facets.length;
  if (nodeCount < 3 || nodeCount > 100000 || facetCount < 1 || facetCount > 100000) return undefined;
  const input = new Float64Array(nodeCount * 3 + facetCount * 5);
  let offset = 0;
  for (const point of coords) {
    input[offset++] = point[0]; input[offset++] = point[1]; input[offset++] = point[2];
  }
  for (const facet of facets) {
    const count = facet.nodeIndices.length;
    if (count !== 3 && count !== 4) return undefined;
    input[offset++] = count;
    for (let i = 0; i < count; i++) input[offset++] = facet.nodeIndices[i];
    if (count === 3) input[offset++] = 0;
  }
  const out = closedSurfaceKernel(input, nodeCount, facetCount);
  if (!out || out.length !== 4) return undefined;
  return {
    edgeCount: out[0], unpairedEdgeCount: out[1], windingMismatchEdgeCount: out[2], signedVolume: out[3],
  };
}

function closedSurfaceCore(facets: ParsedFacet[], coords: Vec3[]): ClosedSurfaceCore {
  return closedSurfaceCoreWasm(facets, coords) ?? closedSurfaceCoreTs(facets);
}

function checkClosedSurface(
  facets: ParsedFacet[],
  coords: Vec3[],
  findings: string[],
  coreFn: (facets: ParsedFacet[], coords: Vec3[]) => ClosedSurfaceCore = closedSurfaceCore,
): ClosedSurfaceCheck {
  const core = coreFn(facets, coords);
  const { edgeCount, unpairedEdgeCount, windingMismatchEdgeCount } = core;
  if (!edgeCount) {
    const reason = "No surface edges were available for a closed-surface check.";
    return { closed: false, edgeCount: 0, unpairedEdgeCount: 0, windingMismatchEdgeCount: 0, consistentOrientation: null, signedVolume: null, outwardOrientation: null, reason };
  }
  const closed = unpairedEdgeCount === 0;
  if (!closed) {
    const reason = `Mesh is not a closed two-manifold: ${unpairedEdgeCount} of ${edgeCount} edges are not shared by exactly two facets.`;
    return { closed: false, edgeCount, unpairedEdgeCount, windingMismatchEdgeCount, consistentOrientation: null, signedVolume: null, outwardOrientation: null, reason };
  }
  const signedVolume = core.signedVolume;
  const consistentOrientation = windingMismatchEdgeCount === 0;
  if (!consistentOrientation) {
    const reason = `Closed surface has inconsistent face winding on ${windingMismatchEdgeCount} of ${edgeCount} edges; face orientation cannot be inferred as outward.`;
    findings.push(reason);
    return { closed: true, edgeCount, unpairedEdgeCount, windingMismatchEdgeCount, consistentOrientation, signedVolume: round(signedVolume), outwardOrientation: null, reason };
  }
  const outwardOrientation = signedVolume > 0;
  if (!outwardOrientation) {
    const reason = `Closed surface faces are oriented inward (signed volume ${round(signedVolume)} <= 0); faces appear inverted relative to an outward orientation.`;
    findings.push(reason);
  }
  return { closed: true, edgeCount, unpairedEdgeCount, windingMismatchEdgeCount, consistentOrientation, signedVolume: round(signedVolume), outwardOrientation, ...(outwardOrientation ? {} : { reason: `Closed surface faces are oriented inward (signed volume ${round(signedVolume)} <= 0).` }) };
}

function computeLoadResultantsWith(
  options: LoadResultantsOptions,
  closedCoreFn: (facets: ParsedFacet[], coords: Vec3[]) => ClosedSurfaceCore,
): LoadResultantReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Load resultant arguments must be an object.");
  const { coords, indicesById } = parseNodes(options.nodes);
  const axes = options.localFrame ? parseLocalFrame(options.localFrame) : null;
  const origin = options.origin === undefined ? [0, 0, 0] as Vec3 : parseVec3(options.origin, "origin");
  const loads = parseLoads(options.loads, axes);
  const coverageInputs = parseCoverage(options.coverage);
  const findings: string[] = [];
  const facets = parseFacets(options.facets, coords, indicesById, findings);
  if (!facets.length) throw new Error("No facet has a positive area; there is nothing to integrate.");

  const forceUnit = options.forceUnit === undefined ? undefined : nonEmpty(options.forceUnit, "forceUnit", 40);
  const lengthUnit = options.lengthUnit === undefined ? undefined : nonEmpty(options.lengthUnit, "lengthUnit", 40);

  const loadsByRegion = new Map<string, ParsedLoad[]>();
  for (const load of loads) {
    const list = loadsByRegion.get(load.region) ?? [];
    list.push(load);
    loadsByRegion.set(load.region, list);
  }
  const regions = new Map<string, RegionAccumulator>();
  const invertedFaces: InvertedFace[] = [];

  for (const facet of facets) {
    let accumulator = regions.get(facet.region);
    if (!accumulator) {
      accumulator = {
        region: facet.region, facetCount: 0, validTriangleCount: 0, totalArea: 0,
        loadedFacetCount: 0, loadedArea: 0, forceGlobal: [0, 0, 0], momentGlobal: [0, 0, 0],
      };
      regions.set(facet.region, accumulator);
    }
    accumulator.facetCount++;
    accumulator.validTriangleCount += facet.triangles.length;
    accumulator.totalArea += facet.area;
    const facetLoads = loadsByRegion.get(facet.region) ?? [];
    if (facetLoads.length) {
      accumulator.loadedFacetCount++;
      accumulator.loadedArea += facet.area;
    }
    const representativeMagnitude = magnitude(facet.areaVec);
    const representativeNormal = representativeMagnitude > 0
      ? scale(facet.areaVec, (facet.side === "positive" ? 1 : -1) / representativeMagnitude)
      : null;
    if (representativeNormal) {
      for (const load of facetLoads) {
        if (!load.normalReference) continue;
        const alignment = dot(representativeNormal, load.normalReference);
        if (alignment < 0) {
          invertedFaces.push({
            loadRegion: load.region, facetIndex: facet.index, region: facet.region,
            area: round(facet.area), dot: round(alignment),
            outwardNormal: roundVec(representativeNormal), referenceNormal: roundVec(load.normalReference),
          });
        }
      }
    }
    for (const triangle of facet.triangles) {
      const arm = sub(triangle.centroid, origin);
      for (const load of facetLoads) {
        let traction: Vec3;
        if (load.kind === "pressure") {
          const outward = facet.side === "positive" ? triangle.normal : scale(triangle.normal, -1);
          traction = scale(outward, -load.pressure!);
        } else {
          traction = load.tractionGlobal!;
        }
        const force = scale(traction, triangle.area);
        const moment = cross(arm, force);
        accumulator.forceGlobal = add(accumulator.forceGlobal, force);
        accumulator.momentGlobal = add(accumulator.momentGlobal, moment);
      }
    }
  }

  for (const [region, regionLoads] of loadsByRegion) {
    if (!regions.has(region)) continue;
    const inverted = invertedFaces.filter(entry => entry.loadRegion === region);
    if (inverted.length) {
      const references = regionLoads.filter(load => load.normalReference).length;
      findings.push(`Region "${region}" has ${inverted.length} facet(s) whose outward normal opposes ${references > 1 ? "a declared reference normal" : "the declared reference normal"} (dot < 0); they are flagged, not flipped.`);
    }
  }
  const unknownLoadRegions = [...new Set(loads.filter(load => !regions.has(load.region)).map(load => load.region))];
  for (const region of unknownLoadRegions) findings.push(`Load region "${region}" matched no facets; its contribution is zero.`);

  const regionResults: RegionResultant[] = [...regions.values()]
    .sort((a, b) => a.region.localeCompare(b.region))
    .map(accumulator => ({
      region: accumulator.region,
      facetCount: accumulator.facetCount,
      validTriangleCount: accumulator.validTriangleCount,
      totalArea: round(accumulator.totalArea),
      loadedFacetCount: accumulator.loadedFacetCount,
      loadedArea: round(accumulator.loadedArea),
      loadedFraction: accumulator.totalArea > 0 ? round(accumulator.loadedArea / accumulator.totalArea) : 0,
      forceGlobal: roundVec(accumulator.forceGlobal),
      momentGlobal: roundVec(accumulator.momentGlobal),
      ...(axes ? { forceLocal: toLocal(accumulator.forceGlobal, axes), momentLocal: toLocal(accumulator.momentGlobal, axes) } : {}),
    }));

  const totalForce = [...regions.values()].reduce((sum, region) => add(sum, region.forceGlobal), [0, 0, 0] as Vec3);
  const totalMoment = [...regions.values()].reduce((sum, region) => add(sum, region.momentGlobal), [0, 0, 0] as Vec3);
  const total = {
    facetCount: [...regions.values()].reduce((sum, region) => sum + region.facetCount, 0),
    validTriangleCount: [...regions.values()].reduce((sum, region) => sum + region.validTriangleCount, 0),
    totalArea: round([...regions.values()].reduce((sum, region) => sum + region.totalArea, 0)),
    loadedArea: round([...regions.values()].reduce((sum, region) => sum + region.loadedArea, 0)),
    forceGlobal: roundVec(totalForce),
    momentGlobal: roundVec(totalMoment),
    ...(axes ? { forceLocal: toLocal(totalForce, axes), momentLocal: toLocal(totalMoment, axes) } : {}),
  };

  const coverage: CoverageCheckResult[] = coverageInputs.map(check => {
    const region = regions.get(check.region);
    const actualArea = region?.totalArea ?? 0;
    const loadedArea = region?.loadedArea ?? 0;
    const loadedFraction = actualArea > 0 ? loadedArea / actualArea : 0;
    const relativeErrorPercent = ((actualArea - check.expectedArea) / check.expectedArea) * 100;
    const areaOk = Math.abs(relativeErrorPercent) <= check.tolerancePercent;
    const loadApplied = (loadsByRegion.get(check.region)?.length ?? 0) > 0 && loadedArea > 0;
    const reasons: string[] = [];
    if (!region) reasons.push(`the mesh has no facets in region "${check.region}" (expected area ${check.expectedArea})`);
    else if (!areaOk) reasons.push(`supplied area ${round(actualArea)} differs from expected ${check.expectedArea} by ${round(relativeErrorPercent)}% (tolerance ${check.tolerancePercent}%)`);
    if (!loadApplied) reasons.push(`no load is assigned to the combined facets of region "${check.region}"`);
    const ok = areaOk && loadApplied;
    if (!ok) findings.push(`Coverage check for region "${check.region}" failed: ${reasons.join("; ")}.`);
    return {
      region: check.region,
      expectedArea: check.expectedArea,
      actualArea: round(actualArea),
      loadedArea: round(loadedArea),
      loadedFraction: round(loadedFraction),
      relativeErrorPercent: round(relativeErrorPercent),
      tolerancePercent: check.tolerancePercent,
      areaOk,
      loadApplied,
      ok,
      ...(reasons.length ? { reason: reasons.join("; ") } : {}),
      ...(check.note ? { note: check.note } : {}),
    };
  });

  const closedSurface = checkClosedSurface(facets, coords, findings, closedCoreFn);

  return {
    version: 1,
    units: { ...(forceUnit ? { force: forceUnit } : {}), ...(lengthUnit ? { length: lengthUnit } : {}) },
    origin,
    localFrame: axes ? { axes } : null,
    regions: regionResults,
    total,
    coverage,
    invertedFaces,
    closedSurface,
    findings: [...new Set(findings)],
    formula: "For each planar triangular facet of area A with centroid x_c and outward normal n_out (geometric normal times +1 for side positive, -1 for side negative): pressure traction t = -p n_out (so pressure pushes against the loaded face and flipping side flips its force); explicit traction t is used as supplied (local-frame components map to global via t = Σ c_i e_i). dF = t A; F_region = Σ dF; M_region = Σ (x_c - origin) × dF; local components are dot(axis, vector). A closed consistently wound surface has signed volume V = Σ p0 · (p1 × p2) / 6, positive when outward.",
    assumptions: [
      "Nodes, facets and loads share one consistent coordinate, length and force-per-area unit system; forceUnit/lengthUnit are labels only and no unit conversion is performed.",
      "Facets have three or four nodes and are split fan-wise into planar triangles; a constant load over each triangle is integrated exactly with the triangle centroid, so a warped quad is treated as its two planar triangles.",
      "A facet's geometric normal follows the right-hand rule from its listed node order; `side: \"positive\"` treats that normal as outward and `side: \"negative\"` treats its negation as outward.",
      "Pressure is positive when compressive against the chosen outward normal (it pushes into the body/face); negative pressure reverses the direction. Traction vectors are explicit force per area directions, independent of side, expressed in global components or in localFrame axes.",
      "The localFrame axes must be right-handed orthonormal; resultants are reported in global and local components about the same reference origin (default [0, 0, 0]).",
      "Coverage checks compare the actual supplied facet area (not an assumed CAD area) against the caller's expected region area within tolerancePercent (default 1%) and require a load assigned to the combined facets of that region.",
      "The closed-surface check applies only when every undirected edge is shared by exactly two facets; consistent opposite edge directions are required before signed volume establishes outward orientation.",
    ],
    exclusions: [
      "No mesh file, solver field, material property or pressure history is read; the caller supplies node coordinates, facets and constant load values.",
      "Non-constant traction/pressure variation within a facet, follower pressures, shell offset/thickness, hydrostatic gradients and contact distributions are not modelled.",
      "Inverted faces and partial coverage are reported as findings; faces are never re-oriented, merged or repaired automatically, and no missing area is invented.",
      "No coordinate, length or force unit conversion is applied and no stress, buckling or structural response is computed from the resultants.",
      "Moment is about the supplied origin only; translating the origin changes M by (origin_new - origin_old) × F, which this tool does not silently apply.",
    ],
  };
}

export function computeLoadResultants(options: LoadResultantsOptions): LoadResultantReport {
  return computeLoadResultantsWith(options, closedSurfaceCore);
}

/** Oracle/fallback path using only the TypeScript numeric core. */
export function computeLoadResultantsTs(options: LoadResultantsOptions): LoadResultantReport {
  return computeLoadResultantsWith(options, (facets) => closedSurfaceCoreTs(facets));
}

export function loadResultantsTool(): AppTool {
  return {
    name: "app__run_load_resultants",
    description:
      "Read-only load resultants over an explicit boundary mesh: integrates constant pressure or traction loads over triangular/quad facets (quads split fan-wise), reporting force and moment about a chosen origin globally and in an optional right-handed orthonormal localFrame, grouped by region. Pressure acts opposite the chosen outward normal selected by facet side (flipping side flips it); traction vectors are explicit global or local-frame force-per-area directions. Optional coverage checks compare supplied region area with expected area and require a load on that region; normalReference flags facets whose outward normal opposes it; a closed consistently wound manifold gets a signed-volume outward-orientation check. Reports inverted faces, findings, formula, assumptions and exclusions; never repairs, reads or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["nodes", "facets", "loads"],
      properties: {
        nodes: {
          type: "array", minItems: 3, maxItems: 100000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "x", "y", "z"],
            properties: {
              id: { anyOf: [{ type: "string", minLength: 1 }, { type: "number" }] },
              x: { type: "number" }, y: { type: "number" }, z: { type: "number" },
            },
          },
        },
        facets: {
          type: "array", minItems: 1, maxItems: 100000,
          items: {
            type: "object", additionalProperties: false, required: ["nodes"],
            properties: {
              nodes: { type: "array", minItems: 3, maxItems: 4, items: { anyOf: [{ type: "string" }, { type: "number" }] } },
              region: { type: "string", minLength: 1 },
              side: { type: "string", enum: ["positive", "negative"], description: "Loaded shell side; positive uses the listed winding normal as outward (default)." },
            },
          },
        },
        loads: {
          type: "array", minItems: 1, maxItems: 100,
          items: {
            type: "object", additionalProperties: false, required: ["region", "kind"],
            properties: {
              region: { type: "string", minLength: 1 },
              kind: { type: "string", enum: ["pressure", "traction"] },
              pressure: { type: "number", description: "Force per area; positive pushes against the loaded face (opposite chosen outward normal)." },
              traction: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" }, description: "Force per area vector in global or localFrame components." },
              tractionFrame: { type: "string", enum: ["global", "local"] },
              normalReference: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" }, description: "Expected outward normal direction for orientation checking; facets with dot < 0 are flagged inverted." },
            },
          },
        },
        origin: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" }, description: "Moment reference origin in global coordinates (default [0,0,0])." },
        localFrame: {
          type: "object", additionalProperties: false, required: ["axes"],
          properties: {
            axes: { type: "array", minItems: 3, maxItems: 3, items: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } } },
          },
        },
        coverage: {
          type: "array", maxItems: 100,
          items: {
            type: "object", additionalProperties: false, required: ["region", "expectedArea"],
            properties: {
              region: { type: "string", minLength: 1 },
              expectedArea: { type: "number", exclusiveMinimum: 0 },
              tolerancePercent: { type: "number", minimum: 0 },
              note: { type: "string" },
            },
          },
        },
        forceUnit: { type: "string", description: "Optional force-unit label, echoed only." },
        lengthUnit: { type: "string", description: "Optional length-unit label, echoed only." },
      },
    },
    invoke: async (args) => computeLoadResultants(args as unknown as LoadResultantsOptions),
  };
}
