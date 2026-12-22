/**
 * Restraint and constraint audit over connected linear solids (pure,
 * Electron-free).
 *
 * For each connected component (node connectivity from elements), builds the
 * six rigid-body modes about the component centroid and projects the
 * prescribed displacement directions onto them. The nullspace of the
 * constraint rows gives the surviving translation/rotation modes; canonical
 * degrees of freedom (Tx, Ty, Tz, Rx, Ry, Rz) are reported as free, coupled or
 * constrained so regions and free directions are named explicitly.
 * Contradictory prescribed values on the same nodal direction over overlapping
 * closed time intervals are reported, contact-dependent restraints are kept
 * unresolved and excluded from the rank, and a deliberate free-free modal case
 * is distinguished from an under-constrained static support. The analysis is
 * limited to rigid-body modes: internal mechanisms need kinematic/stiffness
 * analysis and are not inferred from names or connectivity. Nothing is read
 * from disk, solved or written.
 */
import type { AppTool } from "../chat/appTools";

export type NodeId = string | number;
export type Vec3 = [number, number, number];
export type AxisDirection = "x" | "y" | "z" | Vec3;
export type CanonicalDof = "Tx" | "Ty" | "Tz" | "Rx" | "Ry" | "Rz";

export interface RestraintNode {
  id: NodeId;
  x: number;
  y: number;
  z: number;
  region?: string;
}

export interface RestraintElement {
  id?: string;
  nodes: NodeId[];
  region?: string;
}

export interface RestraintInterval {
  start?: number;
  end?: number;
}

export interface RestraintInput {
  id?: string;
  name?: string;
  kind?: "prescribed" | "contact";
  nodes?: NodeId[];
  region?: string;
  directions?: AxisDirection[];
  value?: number;
  timeInterval?: RestraintInterval;
}

export interface RestraintAuditOptions {
  nodes: RestraintNode[];
  elements: RestraintElement[];
  restraints?: RestraintInput[];
  analysisType?: "static" | "modal";
  valueTolerance?: number;
  rankTolerance?: number;
}

export interface DofStatus {
  projection: number;
  status: "free" | "coupled" | "constrained";
}

export interface SurvivingMode {
  id: string;
  translation: Vec3;
  rotation: Vec3;
  translationMagnitude: number;
  rotationMagnitude: number;
}

export interface IntervalRecord {
  start: number | null;
  end: number | null;
}

export interface Contradiction {
  componentId: string;
  nodeId: NodeId;
  direction: Vec3;
  valueA: number;
  valueB: number;
  restraintA: string;
  restraintB: string;
  intervalA: IntervalRecord;
  intervalB: IntervalRecord;
  overlap: IntervalRecord;
}

export interface ContactRestraintRecord {
  restraint: string;
  nodeCount: number;
  components: string[];
  regions: string[];
  note: string;
}

export interface ComponentAudit {
  id: string;
  nodeCount: number;
  elementCount: number;
  regions: string[];
  referencePoint: Vec3;
  referencePointConvention: string;
  constraintIds: string[];
  contactUnresolved: boolean;
  rank: number;
  nullity: number;
  status: "fully-constrained" | "under-constrained" | "unconstrained" | "contradictory";
  dofs: Record<CanonicalDof, DofStatus>;
  freeDofs: CanonicalDof[];
  coupledDofs: CanonicalDof[];
  constrainedDofs: CanonicalDof[];
  survivingModes: SurvivingMode[];
  contradictions: Contradiction[];
  findings: string[];
}

export interface RestraintAuditReport {
  version: 1;
  analysisType: "static" | "modal";
  components: ComponentAudit[];
  contradictions: Contradiction[];
  contactRestraints: ContactRestraintRecord[];
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

interface ParsedNode { id: NodeId; key: string; position: Vec3; region?: string }
interface ParsedElement { id?: string; nodes: number[]; region?: string }
interface ParsedRestraint {
  id: string;
  kind: "prescribed" | "contact";
  nodeIndices: number[];
  directions: Vec3[];
  value: number;
  interval: { start: number; end: number };
  intervalRecord: IntervalRecord;
}
interface ParsedDirection { canonical: Vec3; sign: 1 | -1 }

const DOF_NAMES: CanonicalDof[] = ["Tx", "Ty", "Tz", "Rx", "Ry", "Rz"];
const round = (value: number): number => Number(value.toPrecision(12));
const roundVec = (value: Vec3): Vec3 => [round(value[0]), round(value[1]), round(value[2])];
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonEmpty = (value: unknown, name: string, max = 160): string => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} must be a non-empty string.`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${name} is limited to ${max} characters.`);
  return text;
};
const nodeKey = (id: NodeId): string => `${typeof id}:${String(id)}`;
const dot = (a: number[], b: number[]): number => a.reduce((sum, value, index) => sum + value * b[index], 0);
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const magnitude = (a: number[]): number => Math.hypot(...a);
const normalize = (a: number[]): number[] => {
  const len = magnitude(a);
  if (!(len > 0) || !Number.isFinite(len)) throw new Error("Direction vector must be non-zero and finite.");
  return a.map(value => value / len);
};

function parseNodes(raw: unknown): ParsedNode[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error("nodes needs at least one node.");
  if (raw.length > 50000) throw new Error("nodes is limited to 50000 entries.");
  const seen = new Set<string>();
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`nodes[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" && typeof row.id !== "number") throw new Error(`nodes[${index}].id must be a string or number.`);
    if (typeof row.id === "string" && !row.id.trim()) throw new Error(`nodes[${index}].id must be non-empty.`);
    const key = nodeKey(row.id);
    if (seen.has(key)) throw new Error(`Duplicate node id "${String(row.id)}".`);
    seen.add(key);
    if (!finite(row.x) || !finite(row.y) || !finite(row.z)) throw new Error(`nodes[${index}] coordinates must be finite numbers.`);
    const region = row.region === undefined ? undefined : nonEmpty(row.region, `nodes[${index}].region`, 120);
    return { id: row.id, key, position: [row.x, row.y, row.z], ...(region ? { region } : {}) };
  });
}

function parseElements(raw: unknown, nodes: ParsedNode[]): ParsedElement[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error("elements needs at least one element for connectivity.");
  if (raw.length > 50000) throw new Error("elements is limited to 50000 entries.");
  const indexByKey = new Map(nodes.map((node, index) => [node.key, index]));
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`elements[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    if (!Array.isArray(row.nodes) || row.nodes.length < 2 || row.nodes.length > 27) throw new Error(`elements[${index}].nodes must list 2–27 node ids.`);
    const unique = new Set<number>();
    const indices = row.nodes.map((id: unknown, i: number) => {
      if (typeof id !== "string" && typeof id !== "number") throw new Error(`elements[${index}].nodes[${i}] must be a string or number.`);
      const key = nodeKey(id as NodeId);
      if (!indexByKey.has(key)) throw new Error(`elements[${index}] references unknown node id "${String(id)}".`);
      const nodeIndex = indexByKey.get(key)!;
      unique.add(nodeIndex);
      return nodeIndex;
    });
    if (unique.size !== indices.length) throw new Error(`elements[${index}] repeats a node id.`);
    const id = row.id === undefined ? undefined : nonEmpty(row.id, `elements[${index}].id`, 120);
    const region = row.region === undefined ? undefined : nonEmpty(row.region, `elements[${index}].region`, 120);
    return { ...(id ? { id } : {}), nodes: indices, ...(region ? { region } : {}) };
  });
}

function parseDirection(raw: unknown, name: string): ParsedDirection {
  let vector: number[];
  if (raw === "x") vector = [1, 0, 0];
  else if (raw === "y") vector = [0, 1, 0];
  else if (raw === "z") vector = [0, 0, 1];
  else if (Array.isArray(raw) && raw.length === 3 && raw.every(finite)) vector = [raw[0], raw[1], raw[2]];
  else throw new Error(`${name} must be x, y, z or a [dx, dy, dz] array of three finite numbers.`);
  if (!(magnitude(vector) > 0)) throw new Error(`${name} must be a non-zero direction.`);
  const unit = normalize(vector);
  const first = unit.find(value => Math.abs(value) > 1e-12)!;
  const sign: 1 | -1 = first < 0 ? -1 : 1;
  const canonical = unit.map(value => value * sign) as Vec3;
  return { canonical, sign };
}

function parseRestraints(raw: unknown, nodes: ParsedNode[]): { restraints: ParsedRestraint[]; issues: string[] } {
  if (raw === undefined) return { restraints: [], issues: [] };
  if (!Array.isArray(raw)) throw new Error("restraints must be an array when given.");
  if (raw.length > 200) throw new Error("restraints is limited to 200 entries.");
  const indexByKey = new Map(nodes.map((node, index) => [node.key, index]));
  const issues: string[] = [];
  const seenIds = new Set<string>();
  const restraints: ParsedRestraint[] = [];
  raw.forEach((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`restraints[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    const id = row.id === undefined
      ? row.name === undefined ? `restraint-${index + 1}` : nonEmpty(row.name, `restraints[${index}].name`, 120)
      : nonEmpty(row.id, `restraints[${index}].id`, 120);
    if (seenIds.has(id)) throw new Error(`Duplicate restraint id "${id}".`);
    seenIds.add(id);
    if (row.name !== undefined) nonEmpty(row.name, `restraints[${index}].name`, 120);
    const kind = row.kind === undefined ? "prescribed" : row.kind;
    if (kind !== "prescribed" && kind !== "contact") throw new Error(`restraints[${index}].kind must be prescribed or contact.`);

    const hasNodes = row.nodes !== undefined;
    const hasRegion = row.region !== undefined;
    if (hasNodes === hasRegion) throw new Error(`restraints[${index}] must supply exactly one of nodes or region.`);
    let nodeIndices: number[] = [];
    if (hasNodes) {
      if (!Array.isArray(row.nodes) || row.nodes.length < 1 || row.nodes.length > 50000) throw new Error(`restraints[${index}].nodes must list 1–50000 node ids.`);
      const unique = new Set<number>();
      for (const rawId of row.nodes) {
        if (typeof rawId !== "string" && typeof rawId !== "number") throw new Error(`restraints[${index}].nodes must contain string or number node ids.`);
        const key = nodeKey(rawId as NodeId);
        if (!indexByKey.has(key)) throw new Error(`restraints[${index}] references unknown node id "${String(rawId)}".`);
        unique.add(indexByKey.get(key)!);
      }
      nodeIndices = [...unique];
    } else {
      const region = nonEmpty(row.region, `restraints[${index}].region`, 120);
      nodeIndices = nodes.map((node, nodeIndex) => node.region === region ? nodeIndex : -1).filter(nodeIndex => nodeIndex >= 0);
      if (!nodeIndices.length) issues.push(`Restraint "${id}" targets region "${region}" which matches no nodes.`);
    }

    if (kind === "prescribed") {
      if (!Array.isArray(row.directions) || row.directions.length < 1 || row.directions.length > 6) throw new Error(`restraints[${index}].directions must list 1–6 directions for a prescribed restraint.`);
      const parsed = row.directions.map((direction, dirIndex) =>
        parseDirection(direction, `restraints[${index}].directions[${dirIndex}]`)
      );
      const uniqueDirections: Vec3[] = [];
      for (const direction of parsed) {
        if (uniqueDirections.some(existing => Math.abs(dot(existing, direction.canonical) - 1) <= 1e-9)) {
          throw new Error(`restraints[${index}].directions repeats the same canonical direction.`);
        }
        uniqueDirections.push(direction.canonical);
      }
      if (row.value !== undefined && !finite(row.value)) throw new Error(`restraints[${index}].value must be a finite number when given.`);
      const rawValue = (row.value as number | undefined) ?? 0;
      // Keep sign-specific values on the restraint by pairing each canonical
      // direction with its transformed value.
      const values = parsed.map(direction => direction.sign * rawValue);
      let start = Number.NEGATIVE_INFINITY;
      let end = Number.POSITIVE_INFINITY;
      if (row.timeInterval !== undefined) {
        if (!row.timeInterval || typeof row.timeInterval !== "object" || Array.isArray(row.timeInterval)) throw new Error(`restraints[${index}].timeInterval must be an object when given.`);
        const interval = row.timeInterval as Record<string, unknown>;
        if (interval.start !== undefined) {
          if (!finite(interval.start)) throw new Error(`restraints[${index}].timeInterval.start must be a finite number when given.`);
          start = interval.start;
        }
        if (interval.end !== undefined) {
          if (!finite(interval.end)) throw new Error(`restraints[${index}].timeInterval.end must be a finite number when given.`);
          end = interval.end;
        }
        if (start > end) throw new Error(`restraints[${index}].timeInterval.start must not exceed end.`);
      }
      // Each (canonical direction, transformed value) pair is a separate
      // constraint entry sharing the restraint identity.
      parsed.forEach((direction, dirIndex) => {
        restraints.push({
          id,
          kind, nodeIndices, directions: [direction.canonical],
          value: values[dirIndex], interval: { start, end },
          intervalRecord: { start: Number.isFinite(start) ? start : null, end: Number.isFinite(end) ? end : null },
        });
      });
      return;
    }
    // Contact-dependent restraint: kept unresolved, directions/value are not
    // counted in the rank.
    if (row.directions !== undefined) {
      if (!Array.isArray(row.directions) || row.directions.length > 6) throw new Error(`restraints[${index}].directions must be an array of at most 6 directions when given.`);
      row.directions.forEach((direction, dirIndex) => parseDirection(direction, `restraints[${index}].directions[${dirIndex}]`));
    }
    restraints.push({
      id, kind, nodeIndices, directions: [], value: 0,
      interval: { start: Number.NEGATIVE_INFINITY, end: Number.POSITIVE_INFINITY },
      intervalRecord: { start: null, end: null },
    });
  });
  return { restraints, issues };
}

function buildComponents(nodes: ParsedNode[], elements: ParsedElement[]): { components: Array<{ id: string; nodeIndices: number[]; elementIndices: number[] }> } {
  const parent = nodes.map((_, index) => index);
  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    while (parent[x] !== root) { const next = parent[x]; parent[x] = root; x = next; }
    return root;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  for (const element of elements) for (let i = 1; i < element.nodes.length; i++) union(element.nodes[0], element.nodes[i]);
  const groups = new Map<number, { nodeIndices: number[]; elementIndices: number[] }>();
  nodes.forEach((_, index) => {
    const root = find(index);
    const group = groups.get(root) ?? { nodeIndices: [], elementIndices: [] };
    group.nodeIndices.push(index);
    groups.set(root, group);
  });
  elements.forEach((element, index) => {
    const root = find(element.nodes[0]);
    groups.get(root)!.elementIndices.push(index);
  });
  const components = [...groups.values()]
    .sort((a, b) => Math.min(...a.nodeIndices) - Math.min(...b.nodeIndices))
    .map((group, index) => ({ id: `component-${index + 1}`, ...group }));
  return { components };
}

/** Row reduction of a flat N x 6 matrix, in place. Rows can number in the 100,000s, so nothing is allocated per row. */
function rref6(m: Float64Array, rankTolerance: number): { pivotColumns: number[]; pivotRows: number[][] } {
  const rows = m.length / 6;
  let maxAbs = 0;
  for (const value of m) maxAbs = Math.max(maxAbs, Math.abs(value));
  const threshold = rankTolerance * Math.max(1, maxAbs);
  const pivotColumns: number[] = [];
  for (let col = 0; col < 6 && pivotColumns.length < rows; col++) {
    const row = pivotColumns.length * 6;
    let best = row;
    for (let r = row + 6; r < m.length; r += 6) if (Math.abs(m[r + col]) > Math.abs(m[best + col])) best = r;
    const pivot = m[best + col];
    if (Math.abs(pivot) <= threshold) continue;
    for (let c = 0; c < 6; c++) {
      const value = m[best + c];
      m[best + c] = m[row + c];
      m[row + c] = value / pivot;
    }
    for (let r = 0; r < m.length; r += 6) {
      const factor = m[r + col];
      if (r === row || Math.abs(factor) <= threshold) continue;
      for (let c = 0; c < 6; c++) m[r + c] -= factor * m[row + c];
    }
    pivotColumns.push(col);
  }
  return { pivotColumns, pivotRows: pivotColumns.map((_, r) => Array.from(m.subarray(r * 6, r * 6 + 6))) };
}

function nullspace(rows: number[][], rankTolerance: number): { rank: number; basis: number[][] } {
  const flat = new Float64Array(rows.length * 6);
  rows.forEach((row, index) => flat.set(row, index * 6));
  const { pivotColumns, pivotRows } = rref6(flat, rankTolerance);
  const columns = 6;
  const rank = pivotColumns.length;
  const freeColumns = Array.from({ length: columns }, (_, col) => col).filter(col => !pivotColumns.includes(col));
  const basis: number[][] = [];
  for (const free of freeColumns) {
    const vector = new Array(columns).fill(0);
    vector[free] = 1;
    for (let r = 0; r < pivotColumns.length; r++) vector[pivotColumns[r]] = -pivotRows[r][free];
    basis.push(vector);
  }
  return { rank, basis };
}

function orthonormalize(basis: number[][]): number[][] {
  const out: number[][] = [];
  for (const vector of basis) {
    const current = [...vector];
    for (const unit of out) {
      const projection = dot(current, unit);
      for (let i = 0; i < current.length; i++) current[i] -= projection * unit[i];
    }
    const length = magnitude(current);
    if (length > 1e-10) out.push(current.map(value => value / length));
  }
  return out;
}

function compareIntervals(a: { start: number; end: number }, b: { start: number; end: number }): { overlapStart: number; overlapEnd: number } | null {
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.end, b.end);
  if (start > end) return null;
  return { overlapStart: start, overlapEnd: end };
}

function intervalRecordOf(start: number, end: number): IntervalRecord {
  return { start: Number.isFinite(start) ? start : null, end: Number.isFinite(end) ? end : null };
}

export function auditRestraints(options: RestraintAuditOptions): RestraintAuditReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Restraint audit arguments must be an object.");
  const nodes = parseNodes(options.nodes);
  const elements = parseElements(options.elements, nodes);
  const analysisType = options.analysisType === undefined ? "static" : options.analysisType;
  if (analysisType !== "static" && analysisType !== "modal") throw new Error("analysisType must be static or modal.");
  const valueTolerance = options.valueTolerance === undefined ? 1e-9 : options.valueTolerance;
  const rankTolerance = options.rankTolerance === undefined ? 1e-9 : options.rankTolerance;
  if (!finite(valueTolerance) || valueTolerance < 0) throw new Error("valueTolerance must be a non-negative finite number.");
  if (!finite(rankTolerance) || rankTolerance < 0) throw new Error("rankTolerance must be a non-negative finite number.");
  const { restraints, issues } = parseRestraints(options.restraints, nodes);
  if (restraints.some(restraint => !Number.isFinite(restraint.interval.start) && !Number.isFinite(restraint.interval.end))) {
    // finite intervals are optional; unbounded intervals are valid
  }
  const { components } = buildComponents(nodes, elements);

  const nodeToComponent = new Map<number, number>();
  components.forEach((component, componentIndex) => component.nodeIndices.forEach(nodeIndex => nodeToComponent.set(nodeIndex, componentIndex)));
  const componentReferencePoints: Vec3[] = components.map(component => component.nodeIndices.reduce<Vec3>((sum, index) => [
    sum[0] + nodes[index].position[0] / component.nodeIndices.length,
    sum[1] + nodes[index].position[1] / component.nodeIndices.length,
    sum[2] + nodes[index].position[2] / component.nodeIndices.length,
  ], [0, 0, 0]));

  const findings: string[] = [...issues];
  const topContradictions: Contradiction[] = [];
  const contactRestraintMap = new Map<string, ContactRestraintRecord>();

  // Group prescribed constraint occurrences per node/canonical direction for
  // contradiction detection and build per-component rows.
  const rowsByComponent: number[][][] = components.map(() => []);
  const constraintIdsByComponent: string[][] = components.map(() => []);
  const occurrencesByNode = new Map<number, Array<{ restraint: ParsedRestraint; direction: Vec3; value: number }>>();

  for (const restraint of restraints) {
    if (restraint.kind === "contact") {
      const componentIds = [...new Set(restraint.nodeIndices.map(nodeIndex => components[nodeToComponent.get(nodeIndex)!].id))].sort();
      const regions = [...new Set(restraint.nodeIndices.map(nodeIndex => nodes[nodeIndex].region).filter((region): region is string => !!region))].sort();
      contactRestraintMap.set(restraint.id, {
        restraint: restraint.id, nodeCount: restraint.nodeIndices.length, components: componentIds, regions,
        note: "Contact-dependent restraint is unresolved and excluded from rigid-body rank.",
      });
      if (restraint.nodeIndices.length) {
        findings.push(`Contact-dependent restraint "${restraint.id}" (${restraint.nodeIndices.length} node(s)${regions.length ? `, regions ${regions.join(", ")}` : ""}) is unresolved and not counted as a rigid-body restraint.`);
      }
      continue;
    }
    if (!restraint.nodeIndices.length) continue;
    const direction = restraint.directions[0];
    const componentIds = [...new Set(restraint.nodeIndices.map(nodeIndex => components[nodeToComponent.get(nodeIndex)!].id))].sort();
    for (const componentId of componentIds) {
      const componentIndex = components.findIndex(component => component.id === componentId);
      constraintIdsByComponent[componentIndex].push(restraint.id);
    }
    for (const nodeIndex of restraint.nodeIndices) {
      const componentIndex = nodeToComponent.get(nodeIndex)!;
      const reference = componentReferencePoints[componentIndex];
      const rho: Vec3 = [
        nodes[nodeIndex].position[0] - reference[0],
        nodes[nodeIndex].position[1] - reference[1],
        nodes[nodeIndex].position[2] - reference[2],
      ];
      const rotationPart = cross(rho, direction);
      rowsByComponent[componentIndex].push([...direction, ...rotationPart]);
      const list = occurrencesByNode.get(nodeIndex) ?? [];
      list.push({ restraint, direction, value: restraint.value });
      occurrencesByNode.set(nodeIndex, list);
    }
  }

  for (const component of components) {
    for (const nodeIndex of component.nodeIndices) {
      const occurrences = occurrencesByNode.get(nodeIndex);
      if (!occurrences || occurrences.length < 2) continue;
      for (let i = 0; i < occurrences.length; i++) {
        for (let j = i + 1; j < occurrences.length; j++) {
          const a = occurrences[i], b = occurrences[j];
          if (Math.abs(dot(a.direction, b.direction) - 1) > 1e-9) continue;
          if (Math.abs(a.value - b.value) <= valueTolerance * Math.max(1, Math.abs(a.value), Math.abs(b.value))) continue;
          const overlap = compareIntervals(a.restraint.interval, b.restraint.interval);
          if (!overlap) continue;
          const contradiction: Contradiction = {
            componentId: component.id,
            nodeId: nodes[nodeIndex].id,
            direction: roundVec(a.direction),
            valueA: a.value, valueB: b.value,
            restraintA: a.restraint.id, restraintB: b.restraint.id,
            intervalA: a.restraint.intervalRecord, intervalB: b.restraint.intervalRecord,
            overlap: intervalRecordOf(overlap.overlapStart, overlap.overlapEnd),
          };
          topContradictions.push(contradiction);
          findings.push(`Contradictory prescribed values on node ${String(nodes[nodeIndex].id)} along [${roundVec(a.direction).join(", ")}] between "${a.restraint.id}" (${a.value}) and "${b.restraint.id}" (${b.value}) over overlapping interval [${contradiction.overlap.start ?? "-inf"}, ${contradiction.overlap.end ?? "+inf"}]; component ${component.id} is ill-posed.`);
        }
      }
    }
  }

  const componentAudits: ComponentAudit[] = components.map((component, componentIndex) => {
    const referencePoint: Vec3 = componentReferencePoints[componentIndex];
    const regions = [...new Set([
      ...component.nodeIndices.map(index => nodes[index].region).filter((region): region is string => !!region),
      ...component.elementIndices.map(index => elements[index].region).filter((region): region is string => !!region),
    ])].sort();
    const { rank, basis } = nullspace(rowsByComponent[componentIndex], rankTolerance);
    const orthonormal = orthonormalize(basis);
    const nullity = 6 - rank;
    const componentContradictions = topContradictions.filter(contradiction => contradiction.componentId === component.id);
    const contactRestraints = [...contactRestraintMap.values()].filter(record => record.components.includes(component.id));
    const contactUnresolved = contactRestraints.length > 0;
    const dofs = {} as Record<CanonicalDof, DofStatus>;
    DOF_NAMES.forEach((name, index) => {
      const componentsOfProjection = orthonormal.map(unit => unit[index]);
      const projection = Math.min(1, Math.max(0, Math.hypot(...componentsOfProjection)));
      const status = projection >= 1 - 1e-6 ? "free" : projection <= 1e-6 ? "constrained" : "coupled";
      dofs[name] = { projection: round(projection), status };
    });
    const freeDofs = DOF_NAMES.filter(name => dofs[name].status === "free");
    const coupledDofs = DOF_NAMES.filter(name => dofs[name].status === "coupled");
    const constrainedDofs = DOF_NAMES.filter(name => dofs[name].status === "constrained");
    const survivingModes: SurvivingMode[] = orthonormal.map((vector, index) => {
      const translation: Vec3 = [round(vector[0]), round(vector[1]), round(vector[2])];
      const rotation: Vec3 = [round(vector[3]), round(vector[4]), round(vector[5])];
      return {
        id: `mode-${index + 1}`, translation, rotation,
        translationMagnitude: round(magnitude(translation)),
        rotationMagnitude: round(magnitude(rotation)),
      };
    });
    const status: ComponentAudit["status"] = componentContradictions.length ? "contradictory"
      : rank === 6 ? "fully-constrained"
      : rank === 0 ? "unconstrained"
      : "under-constrained";
    const componentFindings: string[] = [];
    if (componentContradictions.length) {
      componentFindings.push(`Component ${component.id} has ${componentContradictions.length} contradictory prescribed constraint pair(s); resolve them before trusting a restraint conclusion.`);
    }
    if (status === "unconstrained") {
      if (analysisType === "modal") componentFindings.push(`Component ${component.id}${regions.length ? ` (regions ${regions.join(", ")})` : ""} is free-free: all six rigid-body modes survive (${DOF_NAMES.join(", ")}), expected for a modal analysis but unconstrained for a static solve.`);
      else componentFindings.push(`Component ${component.id}${regions.length ? ` (regions ${regions.join(", ")})` : ""} is floating/unconstrained: all six rigid-body modes survive (${DOF_NAMES.join(", ")}).`);
    } else if (status === "under-constrained") {
      componentFindings.push(`Component ${component.id}${regions.length ? ` (regions ${regions.join(", ")})` : ""} is under-constrained: ${nullity} rigid-body mode(s) survive (free: ${freeDofs.join(", ") || "none"}; coupled: ${coupledDofs.join(", ") || "none"}); constrained: ${constrainedDofs.join(", ") || "none"}.`);
    } else if (status === "fully-constrained") {
      componentFindings.push(`Component ${component.id}${regions.length ? ` (regions ${regions.join(", ")})` : ""} has all six rigid-body modes constrained.`);
    }
    if (contactUnresolved) {
      componentFindings.push(`Component ${component.id} depends on contact restraint(s) ${contactRestraints.map(record => `"${record.restraint}"`).join(", ")}; contact restraint is unresolved and the rigid-body result counts only prescribed restraints.`);
    }
    return {
      id: component.id,
      nodeCount: component.nodeIndices.length,
      elementCount: component.elementIndices.length,
      regions,
      referencePoint: roundVec(referencePoint),
      referencePointConvention: "arithmetic mean of component node coordinates; rotations are reported about this point",
      constraintIds: [...new Set(constraintIdsByComponent[componentIndex])],
      contactUnresolved,
      rank,
      nullity,
      status,
      dofs,
      freeDofs,
      coupledDofs,
      constrainedDofs,
      survivingModes,
      contradictions: componentContradictions,
      findings: componentFindings,
    };
  });

  for (const component of componentAudits) findings.push(...component.findings);
  if (!components.length) findings.push("No connected components were formed from the supplied nodes and elements.");

  return {
    version: 1,
    analysisType,
    components: componentAudits,
    contradictions: topContradictions,
    contactRestraints: [...contactRestraintMap.values()],
    findings: [...new Set(findings)],
    formula: "For a connected component with reference point r0, a rigid displacement at node i is δ_i = t + ω × ρ_i with ρ_i = r_i - r0. A prescribed direction u (normalized, canonical sign folded into its value) gives the linear row [u, ρ_i × u] on the six rigid coordinates [tx, ty, tz, ωx, ωy, ωz]; the nullspace of all rows spans the surviving rigid-body modes, rank = constrained modes, nullity = 6 − rank. Canonical DOF projection for basis e_k is the norm of its orthogonal projection onto the nullspace: 1 (free), 0 (constrained) or between (coupled). Two prescribed values on the same node and parallel canonical direction conflict when they differ by more than valueTolerance and their closed time intervals overlap.",
    assumptions: [
      "Elements define connectivity only: every node listed in an element is connected to the element's other nodes, and elements do not supply stiffness; the projection uses only the six rigid-body modes of each connected component.",
      "Directions are unit vectors (x/y/z axes or explicit [dx, dy, dz]); opposite directions are folded to one canonical direction with the sign applied to the prescribed value.",
      "Reference point for rotations is the arithmetic mean of each component's node coordinates; changing the reference point changes translation/rotation decomposition of modes that mix both, but not the nullspace dimension or which canonical directions are free/coupled/constrained.",
      "Time intervals are closed [start, end] with omitted bounds unbounded; two constraints on the same nodal direction conflict only when their intervals intersect and their prescribed values differ by more than valueTolerance (default 1e-9 relative/absolute).",
      "Contact-dependent restraints (kind \"contact\") are unresolved and excluded from the rigid-body rank; they are reported with their nodes, regions and components so the conclusion stays conditional.",
      "An analysisType of \"modal\" only changes the wording of an unconstrained-component finding: free-free rigid modes are expected for a modal solve but remain unconstrained for a static solve.",
      "Only rigid-body modes are projected. An internal mechanism (relative motion of connected bodies inside one component, or a pin/roller kinematic chain) is not a rigid-body mode and requires a separate kinematic or stiffness-based mechanism check.",
    ],
    exclusions: [
      "No stiffness matrix, material property, finite-element solve, modal analysis or contact formulation is read or run; the audit evaluates geometric rigid-body constraints only.",
      "Prescribed non-zero values are checked for contradictions between constraints but are not superposed into a displacement field or compared with an equilibrium solution.",
      "Restraints on regions match node.region values only; element regions and Part names are not used to target nodes, and a region matching no nodes is reported as an issue.",
      "Contact-dependent restraint is never treated as a fixed support; a component whose only restraint is contact retains its free modes with an explicit unresolved finding.",
      "Internal mechanisms, buckling, material failure and mesh quality are outside this rigid-mode projection; it does not prove a model is physically stable.",
    ],
  };
}

export function restraintAuditTool(): AppTool {
  return {
    name: "app__run_restraint_audit",
    description:
      "Read-only restraint and constraint audit over connected solids defined by nodes and element connectivity: builds each component's six rigid-body modes about its centroid, projects prescribed displacement directions (x/y/z or explicit vectors, with opposite-direction sign folding) onto them via nullspace rank, and reports free/coupled/constrained canonical DOFs (Tx,Ty,Tz,Rx,Ry,Rz), surviving mode basis, implicated regions and constraint ids. Detects contradictory prescribed values on the same nodal direction over overlapping closed time intervals, reports contact-dependent restraints as unresolved and excluded from rank, and distinguishes free-free modal components from floating static ones. Limited to rigid-body modes (internal mechanisms require kinematic/stiffness analysis); never solves, reads or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["nodes", "elements"],
      properties: {
        nodes: {
          type: "array", minItems: 1, maxItems: 50000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "x", "y", "z"],
            properties: {
              id: { anyOf: [{ type: "string", minLength: 1 }, { type: "number" }] },
              x: { type: "number" }, y: { type: "number" }, z: { type: "number" },
              region: { type: "string", minLength: 1 },
            },
          },
        },
        elements: {
          type: "array", minItems: 1, maxItems: 50000,
          items: {
            type: "object", additionalProperties: false, required: ["nodes"],
            properties: {
              id: { type: "string", minLength: 1 },
              nodes: { type: "array", minItems: 2, maxItems: 27, items: { anyOf: [{ type: "string" }, { type: "number" }] }, description: "Connectivity only; any 2–27 distinct node ids." },
              region: { type: "string", minLength: 1 },
            },
          },
        },
        restraints: {
          type: "array", maxItems: 200,
          items: {
            type: "object", additionalProperties: false,
            properties: {
              id: { type: "string", minLength: 1 },
              name: { type: "string", minLength: 1 },
              kind: { type: "string", enum: ["prescribed", "contact"] },
              nodes: { type: "array", minItems: 1, maxItems: 50000, items: { anyOf: [{ type: "string" }, { type: "number" }] } },
              region: { type: "string", minLength: 1 },
              directions: {
                type: "array", minItems: 1, maxItems: 6,
                items: { anyOf: [{ type: "string", enum: ["x", "y", "z"] }, { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } }] },
              },
              value: { type: "number", description: "Prescribed displacement value along each direction (default 0)." },
              timeInterval: {
                type: "object", additionalProperties: false,
                properties: { start: { type: "number" }, end: { type: "number" } },
              },
            },
          },
        },
        analysisType: { type: "string", enum: ["static", "modal"] },
        valueTolerance: { type: "number", minimum: 0 },
        rankTolerance: { type: "number", minimum: 0 },
      },
    },
    invoke: async (args) => auditRestraints(args as unknown as RestraintAuditOptions),
  };
}
