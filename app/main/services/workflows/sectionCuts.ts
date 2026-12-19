/**
 * Section cuts and free-body equilibrium over explicit stress facets, point
 * forces and isolated-side external terms (pure, Electron-free).
 *
 * A cut's unit `normal` is the outward normal of the isolated side (pointing
 * from the isolated body into the removed part). Stress facets integrate
 * Cauchy traction t = σ n (Voigt [σxx, σyy, σzz, σxy, σyz, σzx]) over the cut
 * polygon area; point internal forces act on the isolated side at their
 * points. Each included contribution contributes force F and moment about the
 * cut's `referencePoint` r: M = (x − r) × F + supplied free couple. The
 * resultant is transformed into right-handed local axes (local x/y/z) and
 * decomposed into axial/shear and torque/bending components. Isolated-side
 * external terms — applied, reaction and inertia (inertia supplied explicitly
 * as a force/moment, e.g. the D'Alembert inertial load) — are summed by kind
 * and compared against the cut resultant in the free-body balance
 * ΣF_cut + ΣF_external = 0 and ΣM_cut + ΣM_external = 0. Residuals, scales,
 * relative residuals and explicit tolerances produce balanced/unbalanced/
 * indeterminate status; unresolved contributions (or a missing externalTerms
 * array) are listed and make the equilibrium indeterminate rather than
 * silently zero-filled. Every included term is reported with point, force,
 * free moment and moment about reference. Reversing the cut normal flips the
 * traction and therefore every cut resultant sign. Nothing is solved or
 * written.
 */
import type { AppTool } from "../chat/appTools";

type Vec3 = [number, number, number];
export interface StressFacetInput {
  nodes: Vec3[];
  /** Voigt [σxx, σyy, σzz, σxy, σyz, σzx] with σzx = σxz, constant over the facet. */
  stress: number[];
  label?: string;
}
export interface InternalForceInput {
  point: Vec3;
  force: Vec3;
  moment?: Vec3;
  label?: string;
}
export interface ExternalTermInput {
  kind: "applied" | "reaction" | "inertia";
  point?: Vec3;
  force?: Vec3;
  moment?: Vec3;
  label?: string;
  unresolved?: boolean;
  reason?: string;
}
export interface LocalFrameInput {
  x: Vec3;
  y: Vec3;
  z?: Vec3;
}
export interface SectionCutInput {
  id?: string;
  normal: Vec3;
  referencePoint?: Vec3;
  localFrame?: LocalFrameInput;
  stressFacets?: StressFacetInput[];
  internalForces?: InternalForceInput[];
  externalTerms?: ExternalTermInput[];
}
export interface SectionCutsOptions {
  cuts: SectionCutInput[];
  relativeTolerance?: number;
  absoluteTolerance?: number;
}
export type TermCategory = "cut-stress-facet" | "cut-internal-force" | "applied" | "reaction" | "inertia";
export interface TermContribution {
  id: string;
  category: TermCategory;
  kind: "applied" | "reaction" | "inertia" | null;
  label: string | null;
  included: boolean;
  unresolved: boolean;
  point: Vec3 | null;
  force: Vec3 | null;
  freeMoment: Vec3 | null;
  momentAboutReference: Vec3 | null;
  reason?: string;
}
export interface UnresolvedContribution {
  id: string;
  category: TermCategory;
  kind: "applied" | "reaction" | "inertia" | null;
  label: string | null;
  point: Vec3 | null;
  force: Vec3 | null;
  moment: Vec3 | null;
  reason: string;
}
export interface VectorPair {
  forceGlobal: Vec3;
  momentGlobal: Vec3;
  forceLocal: Vec3;
  momentLocal: Vec3;
}
export interface SectionCutResult {
  id: string;
  inputNormalNorm: number;
  unitNormal: Vec3;
  referencePoint: Vec3;
  localAxes: { x: Vec3; y: Vec3; z: Vec3 };
  stressFacetCount: number;
  internalForceCount: number;
  totalCutArea: number;
  degenerateFacetsSkipped: number;
  terms: TermContribution[];
  unresolvedTerms: UnresolvedContribution[];
  resultant: {
    forceGlobal: Vec3;
    momentGlobal: Vec3;
    forceLocal: Vec3;
    momentLocal: Vec3;
    components: { axial: number; shearY: number; shearZ: number; torque: number; bendingY: number; bendingZ: number };
  };
  external: {
    provided: boolean;
    applied: VectorPair & { count: number };
    reaction: VectorPair & { count: number };
    inertia: VectorPair & { count: number };
    total: VectorPair & { count: number };
  };
  balance: {
    status: "balanced" | "unbalanced" | "indeterminate";
    includedStatus: "balanced" | "unbalanced";
    forceResidualGlobal: Vec3;
    momentResidualGlobal: Vec3;
    forceResidualLocal: Vec3;
    momentResidualLocal: Vec3;
    forceScale: number;
    momentScale: number;
    relativeForceResidual: number;
    relativeMomentResidual: number;
    forceBalanced: boolean;
    momentBalanced: boolean;
    tolerances: { relative: number; absolute: number };
    reasons: string[];
  };
  findings: string[];
}
export interface SectionCutsReport {
  version: 1;
  cuts: SectionCutResult[];
  summary: { cutCount: number; balanced: number; unbalanced: number; indeterminate: number };
  settings: { relativeTolerance: number; absoluteTolerance: number };
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const roundVec = (value: Vec3): Vec3 => [round(value[0]), round(value[1]), round(value[2])];
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: Vec3): number => Math.sqrt(dot(a, a));
const ZERO: Vec3 = [0, 0, 0];

function parseVec3(raw: unknown, path: string): Vec3 {
  if (!Array.isArray(raw) || raw.length !== 3) throw new Error(`${path} must be an array of 3 finite numbers.`);
  return raw.map((value, index) => {
    if (!finite(value)) throw new Error(`${path}[${index}] must be a finite number.`);
    return value as number;
  }) as Vec3;
}
function parseLabel(raw: unknown, path: string): string | null {
  if (raw === undefined) return null;
  if (typeof raw !== "string" || !raw.trim() || raw.length > 160) throw new Error(`${path} must be a non-empty string up to 160 characters when given.`);
  return raw.trim();
}

function parseNormal(raw: unknown, path: string): { unit: Vec3; inputNorm: number } {
  const normal = parseVec3(raw, path);
  const length = norm(normal);
  if (!(length > 1e-15)) throw new Error(`${path} must be a non-zero vector.`);
  return { unit: scale(normal, 1 / length), inputNorm: length };
}

function parseLocalFrame(raw: unknown, path: string): { x: Vec3; y: Vec3; z: Vec3 } {
  if (raw === undefined) return { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object {x, y, z?} when given.`);
  const record = raw as unknown as Record<string, unknown>;
  const x = parseVec3(record.x, `${path}.x`);
  const y = parseVec3(record.y, `${path}.y`);
  const xNorm = norm(x), yNorm = norm(y);
  if (Math.abs(xNorm - 1) > 1e-6) throw new Error(`${path}.x must be a unit vector (norm ${xNorm}).`);
  if (Math.abs(yNorm - 1) > 1e-6) throw new Error(`${path}.y must be a unit vector (norm ${yNorm}).`);
  if (Math.abs(dot(x, y)) > 1e-6) throw new Error(`${path}.x and .y must be orthogonal (dot ${dot(x, y)}).`);
  const z = cross(x, y);
  if (record.z !== undefined) {
    const provided = parseVec3(record.z, `${path}.z`);
    const zNorm = norm(provided);
    if (Math.abs(zNorm - 1) > 1e-6) throw new Error(`${path}.z must be a unit vector (norm ${zNorm}).`);
    if (Math.abs(dot(x, provided)) > 1e-6 || Math.abs(dot(y, provided)) > 1e-6) throw new Error(`${path}.z must be orthogonal to .x and .y.`);
    if (dot(z, provided) < 1 - 1e-6) throw new Error(`${path} must be right-handed: z must equal x × y.`);
    return { x, y, z };
  }
  return { x, y, z };
}

function tractionFromVoigt(stress: number[], normal: Vec3): Vec3 {
  const [sxx, syy, szz, sxy, syz, szx] = stress;
  return [
    sxx * normal[0] + sxy * normal[1] + szx * normal[2],
    sxy * normal[0] + syy * normal[1] + syz * normal[2],
    szx * normal[0] + syz * normal[1] + szz * normal[2],
  ];
}

function toLocal(vector: Vec3, axes: { x: Vec3; y: Vec3; z: Vec3 }): Vec3 {
  return [dot(vector, axes.x), dot(vector, axes.y), dot(vector, axes.z)];
}

function parseTolerance(value: unknown, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (!nonNegative(value)) throw new Error(`${name} must be a non-negative finite number.`);
  return value;
}

export function evaluateSectionCuts(options: SectionCutsOptions): SectionCutsReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Section cuts arguments must be an object.");
  if (!Array.isArray(options.cuts) || options.cuts.length < 1) throw new Error("cuts needs at least one cut.");
  if (options.cuts.length > 200) throw new Error("cuts is limited to 200 entries.");
  const relativeTolerance = parseTolerance(options.relativeTolerance, "relativeTolerance", 1e-6);
  const absoluteTolerance = parseTolerance(options.absoluteTolerance, "absoluteTolerance", 1e-9);
  const seenCutIds = new Set<string>();
  const results: SectionCutResult[] = [];

  options.cuts.forEach((rawCut, cutIndex) => {
    if (!rawCut || typeof rawCut !== "object" || Array.isArray(rawCut)) throw new Error(`cuts[${cutIndex}] must be an object.`);
    const record = rawCut as unknown as Record<string, unknown>;
    const cutIdRaw = record.id === undefined ? `cut-${cutIndex + 1}` : record.id;
    if (typeof cutIdRaw !== "string" || !cutIdRaw.trim() || cutIdRaw.length > 80) throw new Error(`cuts[${cutIndex}].id must be a non-empty string up to 80 characters when given.`);
    const id = cutIdRaw.trim();
    if (seenCutIds.has(id)) throw new Error(`Duplicate cut id "${id}".`);
    seenCutIds.add(id);
    const findings: string[] = [];
    const { unit: unitNormal, inputNorm } = parseNormal(record.normal, `cuts[${cutIndex}].normal`);
    if (Math.abs(inputNorm - 1) > 1e-9) findings.push(`Cut ${id}: input normal length ${round(inputNorm)} was normalized to unit length.`);
    const referencePoint = record.referencePoint === undefined ? ZERO : parseVec3(record.referencePoint, `cuts[${cutIndex}].referencePoint`);
    const localAxes = parseLocalFrame(record.localFrame, `cuts[${cutIndex}].localFrame`);

    if (record.stressFacets !== undefined && !Array.isArray(record.stressFacets)) throw new Error(`cuts[${cutIndex}].stressFacets must be an array when given.`);
    const rawFacets = (record.stressFacets as unknown[] | undefined) ?? [];
    if (rawFacets.length > 2000) throw new Error(`cuts[${cutIndex}].stressFacets is limited to 2000 entries.`);
    if (record.internalForces !== undefined && !Array.isArray(record.internalForces)) throw new Error(`cuts[${cutIndex}].internalForces must be an array when given.`);
    const rawInternal = (record.internalForces as unknown[] | undefined) ?? [];
    if (rawInternal.length > 2000) throw new Error(`cuts[${cutIndex}].internalForces is limited to 2000 entries.`);
    if (rawFacets.length === 0 && rawInternal.length === 0) throw new Error(`cuts[${cutIndex}] needs at least one stress facet or internal force.`);
    if (record.externalTerms !== undefined && !Array.isArray(record.externalTerms)) throw new Error(`cuts[${cutIndex}].externalTerms must be an array when given.`);
    const rawExternal = record.externalTerms as unknown[] | undefined;
    if (rawExternal && rawExternal.length > 500) throw new Error(`cuts[${cutIndex}].externalTerms is limited to 500 entries.`);
    const externalProvided = rawExternal !== undefined;
    const externalTerms = rawExternal ?? [];

    const terms: TermContribution[] = [];
    const unresolvedTerms: UnresolvedContribution[] = [];
    let cutForce: Vec3 = ZERO;
    let cutMoment: Vec3 = ZERO;
    let totalCutArea = 0;
    let degenerateFacetsSkipped = 0;

    // Stress facets: polygon fan triangulation, constant Voigt stress, traction σ·n.
    rawFacets.forEach((facet, facetIndex) => {
      const facetPath = `cuts[${cutIndex}].stressFacets[${facetIndex}]`;
      if (!facet || typeof facet !== "object" || Array.isArray(facet)) throw new Error(`${facetPath} must be an object.`);
      const facetRecord = facet as unknown as Record<string, unknown>;
      if (!Array.isArray(facetRecord.nodes) || facetRecord.nodes.length < 3 || facetRecord.nodes.length > 8) throw new Error(`${facetPath}.nodes must contain 3 to 8 points [x, y, z].`);
      const nodes = facetRecord.nodes.map((node, nodeIndex) => parseVec3(node, `${facetPath}.nodes[${nodeIndex}]`));
      if (!Array.isArray(facetRecord.stress) || facetRecord.stress.length !== 6) throw new Error(`${facetPath}.stress must be a 6-component Voigt array [σxx, σyy, σzz, σxy, σyz, σzx].`);
      const stress = facetRecord.stress.map((value, stressIndex) => {
        if (!finite(value)) throw new Error(`${facetPath}.stress[${stressIndex}] must be a finite number.`);
        return value as number;
      });
      const label = parseLabel(facetRecord.label, `${facetPath}.label`);
      let areaSum = 0;
      let centroidAccum = ZERO;
      for (let i = 1; i + 1 < nodes.length; i++) {
        const p0 = nodes[0], p1 = nodes[i], p2 = nodes[i + 1];
        const areaVec = scale(cross(sub(p1, p0), sub(p2, p0)), 0.5);
        const area = norm(areaVec);
        const characteristic = Math.max(1, norm(sub(p1, p0)), norm(sub(p2, p0)));
        if (area <= 1e-14 * characteristic * characteristic) continue;
        const centroid = scale(add(add(p0, p1), p2), 1 / 3);
        areaSum += area;
        centroidAccum = add(centroidAccum, scale(centroid, area));
      }
      if (!(areaSum > 0)) {
        degenerateFacetsSkipped++;
        findings.push(`Cut ${id}: stress facet ${facetIndex + 1}${label ? ` (${label})` : ""} is degenerate (zero area) and was skipped.`);
        return;
      }
      const centroid = scale(centroidAccum, 1 / areaSum);
      const traction = tractionFromVoigt(stress, unitNormal);
      const force = scale(traction, areaSum);
      const freeMoment = ZERO;
      const momentAboutReference = add(cross(sub(centroid, referencePoint), force), freeMoment);
      totalCutArea += areaSum;
      cutForce = add(cutForce, force);
      cutMoment = add(cutMoment, momentAboutReference);
      terms.push({
        id: `facet-${facetIndex + 1}`, category: "cut-stress-facet", kind: null, label,
        included: true, unresolved: false, point: roundVec(centroid),
        force: roundVec(force), freeMoment: roundVec(freeMoment), momentAboutReference: roundVec(momentAboutReference),
      });
    });

    // Internal point forces acting on the isolated side.
    rawInternal.forEach((item, internalIndex) => {
      const itemPath = `cuts[${cutIndex}].internalForces[${internalIndex}]`;
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${itemPath} must be an object.`);
      const row = item as unknown as Record<string, unknown>;
      const point = parseVec3(row.point, `${itemPath}.point`);
      const force = parseVec3(row.force, `${itemPath}.force`);
      const freeMoment = row.moment === undefined ? ZERO : parseVec3(row.moment, `${itemPath}.moment`);
      const label = parseLabel(row.label, `${itemPath}.label`);
      const momentAboutReference = add(cross(sub(point, referencePoint), force), freeMoment);
      cutForce = add(cutForce, force);
      cutMoment = add(cutMoment, momentAboutReference);
      terms.push({
        id: `internal-${internalIndex + 1}`, category: "cut-internal-force", kind: null, label,
        included: true, unresolved: false, point: roundVec(point),
        force: roundVec(force), freeMoment: roundVec(freeMoment), momentAboutReference: roundVec(momentAboutReference),
      });
    });

    const emptyKind = (): VectorPair & { count: number } => ({
      forceGlobal: ZERO, momentGlobal: ZERO, forceLocal: ZERO, momentLocal: ZERO, count: 0,
    });
    const byKind: Record<"applied" | "reaction" | "inertia", VectorPair & { count: number }> = {
      applied: emptyKind(), reaction: emptyKind(), inertia: emptyKind(),
    };
    let externalForceSum: Vec3 = ZERO;
    let externalMomentSum: Vec3 = ZERO;
    let externalForceScale = 0;
    let externalMomentScale = 0;

    externalTerms.forEach((item, termIndex) => {
      const itemPath = `cuts[${cutIndex}].externalTerms[${termIndex}]`;
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${itemPath} must be an object.`);
      const row = item as unknown as Record<string, unknown>;
      if (row.kind !== "applied" && row.kind !== "reaction" && row.kind !== "inertia") throw new Error(`${itemPath}.kind must be applied, reaction or inertia.`);
      const kind = row.kind;
      const label = parseLabel(row.label, `${itemPath}.label`);
      if (row.unresolved !== undefined && typeof row.unresolved !== "boolean") throw new Error(`${itemPath}.unresolved must be a boolean when given.`);
      const unresolved = row.unresolved === true;
      const point = row.point === undefined ? null : parseVec3(row.point, `${itemPath}.point`);
      const force = row.force === undefined ? null : parseVec3(row.force, `${itemPath}.force`);
      const freeMoment = row.moment === undefined ? null : parseVec3(row.moment, `${itemPath}.moment`);
      const termId = `external-${termIndex + 1}`;
      if (unresolved) {
        let reason: string;
        if (row.reason === undefined) reason = "Marked unresolved by caller.";
        else if (typeof row.reason !== "string" || !row.reason.trim() || row.reason.length > 300) throw new Error(`${itemPath}.reason must be a non-empty string up to 300 characters when given.`);
        else reason = row.reason.trim();
        const unresolvedContribution: UnresolvedContribution = {
          id: termId, category: kind, kind, label, point: point === null ? null : roundVec(point),
          force: force === null ? null : roundVec(force), moment: freeMoment === null ? null : roundVec(freeMoment), reason,
        };
        unresolvedTerms.push(unresolvedContribution);
        terms.push({
          id: termId, category: kind, kind, label, included: false, unresolved: true,
          point: unresolvedContribution.point, force: unresolvedContribution.force,
          freeMoment: unresolvedContribution.moment, momentAboutReference: null, reason,
        });
        findings.push(`Cut ${id}: unresolved ${kind} contribution ${termId}${label ? ` (${label})` : ""} excluded from the included balance: ${reason}`);
        return;
      }
      if (point === null) throw new Error(`${itemPath}.point is required for a resolved external term.`);
      if (force === null && freeMoment === null) throw new Error(`${itemPath} must provide force or moment unless unresolved:true.`);
      const appliedForce = force ?? ZERO;
      const appliedFreeMoment = freeMoment ?? ZERO;
      const momentAboutReference = add(cross(sub(point, referencePoint), appliedForce), appliedFreeMoment);
      const bucket = byKind[kind];
      bucket.forceGlobal = add(bucket.forceGlobal, appliedForce);
      bucket.momentGlobal = add(bucket.momentGlobal, momentAboutReference);
      bucket.count++;
      externalForceSum = add(externalForceSum, appliedForce);
      externalMomentSum = add(externalMomentSum, momentAboutReference);
      externalForceScale += norm(appliedForce);
      externalMomentScale += norm(momentAboutReference);
      terms.push({
        id: termId, category: kind, kind, label, included: true, unresolved: false, point: roundVec(point),
        force: roundVec(appliedForce), freeMoment: roundVec(appliedFreeMoment), momentAboutReference: roundVec(momentAboutReference),
      });
    });

    const totalExternal: VectorPair & { count: number } = {
      forceGlobal: roundVec(externalForceSum), momentGlobal: roundVec(externalMomentSum),
      forceLocal: roundVec(toLocal(externalForceSum, localAxes)), momentLocal: roundVec(toLocal(externalMomentSum, localAxes)),
      count: byKind.applied.count + byKind.reaction.count + byKind.inertia.count,
    };
    const forOutput = (bucket: VectorPair & { count: number }): VectorPair & { count: number } => ({
      ...bucket, forceGlobal: roundVec(bucket.forceGlobal), momentGlobal: roundVec(bucket.momentGlobal),
      forceLocal: roundVec(toLocal(bucket.forceGlobal, localAxes)), momentLocal: roundVec(toLocal(bucket.momentGlobal, localAxes)),
    });
    const external = {
      provided: externalProvided, applied: forOutput(byKind.applied), reaction: forOutput(byKind.reaction),
      inertia: forOutput(byKind.inertia), total: totalExternal,
    };

    const resultantForceLocal = toLocal(cutForce, localAxes);
    const resultantMomentLocal = toLocal(cutMoment, localAxes);
    const forceResidual: Vec3 = add(cutForce, externalForceSum);
    const momentResidual: Vec3 = add(cutMoment, externalMomentSum);
    const forceScaleValue = norm(cutForce) + externalForceScale;
    const momentScaleValue = norm(cutMoment) + externalMomentScale;
    const relativeForceResidual = norm(forceResidual) / Math.max(forceScaleValue, 1e-12);
    const relativeMomentResidual = norm(momentResidual) / Math.max(momentScaleValue, 1e-12);
    const forceBalanced = norm(forceResidual) <= absoluteTolerance + relativeTolerance * forceScaleValue;
    const momentBalanced = norm(momentResidual) <= absoluteTolerance + relativeTolerance * momentScaleValue;
    const includedStatus: "balanced" | "unbalanced" = forceBalanced && momentBalanced ? "balanced" : "unbalanced";
    const reasons: string[] = [];
    if (!externalProvided) reasons.push("No externalTerms array was supplied to define the isolated-side free body; equilibrium cannot be confirmed.");
    if (unresolvedTerms.length > 0) reasons.push(`${unresolvedTerms.length} unresolved contribution(s) were excluded from the included balance; equilibrium is indeterminate.`);
    if (includedStatus === "balanced") {
      reasons.push(`Included terms leave force residual ${round(norm(forceResidual))} (relative ${round(relativeForceResidual)}) and moment residual ${round(norm(momentResidual))} (relative ${round(relativeMomentResidual)}), within tolerances.`);
    } else {
      reasons.push(`Included terms are unbalanced: force residual ${round(norm(forceResidual))} (relative ${round(relativeForceResidual)}), moment residual ${round(norm(momentResidual))} (relative ${round(relativeMomentResidual)}); force ${forceBalanced ? "satisfies" : "exceeds"} tolerance, moment ${momentBalanced ? "satisfies" : "exceeds"} tolerance.`);
    }
    const balanceStatus: "balanced" | "unbalanced" | "indeterminate" =
      !externalProvided || unresolvedTerms.length > 0 ? "indeterminate" : includedStatus;
    if (balanceStatus === "indeterminate") findings.push(`Cut ${id}: equilibrium is indeterminate (${reasons.join(" ")}).`);
    else if (balanceStatus === "balanced") findings.push(`Cut ${id}: cut resultant ${roundVec(cutForce)} balances included isolated-side terms ${roundVec(externalForceSum)}; included balance is balanced.`);
    else findings.push(`Cut ${id}: cut resultant ${roundVec(cutForce)} plus included isolated-side terms ${roundVec(externalForceSum)} leaves force residual ${roundVec(forceResidual)} and moment residual ${roundVec(momentResidual)}; included balance is unbalanced.`);
    findings.push(`Cut ${id}: included ${terms.filter(term => term.included).length} term(s) and listed ${unresolvedTerms.length} unresolved contribution(s).`);

    results.push({
      id,
      inputNormalNorm: round(inputNorm),
      unitNormal: roundVec(unitNormal),
      referencePoint: roundVec(referencePoint),
      localAxes: { x: roundVec(localAxes.x), y: roundVec(localAxes.y), z: roundVec(localAxes.z) },
      stressFacetCount: rawFacets.length,
      internalForceCount: rawInternal.length,
      totalCutArea: round(totalCutArea),
      degenerateFacetsSkipped,
      terms,
      unresolvedTerms,
      resultant: {
        forceGlobal: roundVec(cutForce), momentGlobal: roundVec(cutMoment),
        forceLocal: roundVec(resultantForceLocal), momentLocal: roundVec(resultantMomentLocal),
        components: {
          axial: round(resultantForceLocal[0]), shearY: round(resultantForceLocal[1]), shearZ: round(resultantForceLocal[2]),
          torque: round(resultantMomentLocal[0]), bendingY: round(resultantMomentLocal[1]), bendingZ: round(resultantMomentLocal[2]),
        },
      },
      external,
      balance: {
        status: balanceStatus, includedStatus,
        forceResidualGlobal: roundVec(forceResidual), momentResidualGlobal: roundVec(momentResidual),
        forceResidualLocal: roundVec(toLocal(forceResidual, localAxes)), momentResidualLocal: roundVec(toLocal(momentResidual, localAxes)),
        forceScale: round(forceScaleValue), momentScale: round(momentScaleValue),
        relativeForceResidual: round(relativeForceResidual), relativeMomentResidual: round(relativeMomentResidual),
        forceBalanced, momentBalanced,
        tolerances: { relative: relativeTolerance, absolute: absoluteTolerance },
        reasons,
      },
      findings,
    });
  });

  const summary = {
    cutCount: results.length,
    balanced: results.filter(result => result.balance.status === "balanced").length,
    unbalanced: results.filter(result => result.balance.status === "unbalanced").length,
    indeterminate: results.filter(result => result.balance.status === "indeterminate").length,
  };
  return {
    version: 1,
    cuts: results,
    summary,
    settings: { relativeTolerance, absoluteTolerance },
    formula: "For cut outward normal n (from isolated side into removed part), stress traction t = σ n with Voigt σ = [σxx, σyy, σzz, σxy, σyz, σzx] (σzx = σxz), t = [σxx nx + σxy ny + σzx nz, σxy nx + σyy ny + σyz nz, σzx nx + σyz ny + σzz nz]. A stress facet contributes F_facet = t A (A = polygon area by fan triangulation, centroid area-weighted) and M_facet = (x_centroid − r) × F_facet about reference point r. An internal point force contributes F and M = (x − r) × F + M_free. Cut resultant is F_cut = ΣF_terms, M_cut = ΣM_terms. External applied/reaction/inertia terms contribute F_term and M_term = (x_term − r) × F_term + M_free; external totals are summed by kind and in total. Local components are dot products with right-handed unit axes x, y, z = x × y: F_local = [F·x, F·y, F·z], M_local = [M·x, M·y, M·z]; components are axial = F_local_x, shearY = F_local_y, shearZ = F_local_z, torque = M_local_x, bendingY = M_local_y, bendingZ = M_local_z. Free-body equilibrium requires F_res = F_cut + ΣF_external = 0 and M_res = M_cut + ΣM_external = 0 about r; scales are forceScale = |F_cut| + Σ|F_external,i| and momentScale = |M_cut| + Σ|M_external,i|, relative residuals are |residual| / max(scale, 1e-12), and balance holds when |residual| <= absoluteTolerance + relativeTolerance × scale. Status is indeterminate when unresolved contributions exist or externalTerms was omitted, otherwise balanced/unbalanced from the force and moment checks.",
    assumptions: [
      "The cut normal is the unit outward normal of the isolated side pointing into the removed part; flipping the normal flips σ n and therefore every cut resultant force and moment sign. The tool normalizes a non-unit input normal and notes it, never silently keeping a scaled normal.",
      "Voigt stress is ordered [σxx, σyy, σzz, σxy, σyz, σzx] with symmetric σzx = σxz and constant over each facet polygon; facet winding is ignored and area is the positive fan-triangulated magnitude, with degenerate zero-area facets skipped and counted.",
      "Stress facets integrate traction t = σ n over the cut; internal point forces and external terms are supplied directly as force vectors and optional free moments acting on the isolated side. Moments are taken about the cut's referencePoint r; for beam stations set r on the cut to read section bending directly.",
      "Local axes default to global x/y/z; localFrame.x and y must be unit and orthogonal and z is x × y (provided z must match the same right-handed normal). Components follow the local frame: axial = local x force, shear = local y/z force, torque = local x moment, bending = local y/z moment regardless of the cut normal direction.",
      "External terms are explicit applied, reaction and inertia vectors supplied by the caller; inertia terms are the caller's inertial force/moment (for example the D'Alembert load) and no acceleration, mass, or reaction is inferred from geometry or stress. Balance sums applied + reaction + inertia + cut = 0; to isolate the opposite side one flips the cut normal and supplies that side's external terms.",
      "Resolved external terms require a point and a force or moment; unresolved terms (unresolved:true) are listed with reason and excluded from included sums, making status indeterminate even if included terms balance. Omitting externalTerms entirely also makes status indeterminate because the free-body external set was not defined; passing [] defines a free body with no external terms.",
      "Balance scales are |F_cut| + Σ|F_external included| and |M_cut| + Σ|M_external included|; a residual is balanced when its norm is at most absoluteTolerance + relativeTolerance × scale. includedStatus is always reported from included terms, while status is indeterminate whenever unresolved/omitted external evidence exists.",
      "Every included term (each stress facet, each internal point force and each resolved external term) is reported with point, force, freeMoment and momentAboutReference, and every unresolved contribution is listed separately with its available point/force/moment and reason; no term is silently dropped or zero-filled.",
    ],
    exclusions: [
      "No finite-element integration, shape-function quadrature, stress extrapolation or projection is performed; stress is constant per supplied facet and internal/external forces are point vectors supplied by the caller.",
      "Facet polygons are assumed planar and triangulated as a fan from the first node; warped facets, curved cut surfaces, body forces distributed over volume, tractions on external surfaces and pressure fields are not integrated.",
      "No material, yield, contact, geometric-nonlinearity or compatibility check is performed; equilibrium is a resultant force/moment balance on the supplied isolated free body only.",
      "Inertia terms are not derived from acceleration, density or mass distribution and reactions are not solved; reverse normal sign checks rely on supplying the corresponding opposite-side external terms rather than automatic side detection.",
      "Units are not declared, converted or checked; stress × area must be consistent with force units and force × length with moment units, and the caller must keep referencePoint and all point coordinates in one coordinate system.",
      "A cut with unresolved contributions or missing externalTerms never claims balanced equilibrium; includedStatus may still show the residual of known terms, but deciding whether unresolved terms close that residual requires additional evidence.",
    ],
  };
}

export function sectionCutsTool(): AppTool {
  return {
    name: "app__run_section_cuts",
    description:
      "Read-only section cuts and free-body equilibrium over explicit cut geometry and terms. Each cut has normal (unit outward normal of the isolated side; traction = σ·n; reversing flips all cut resultants), optional referencePoint (moment origin, default [0,0,0]), optional right-handed localFrame {x,y,z?} (z = x × y, defaults global axes), stressFacets [{nodes: 3–8 points, stress: 6 Voigt components [σxx,σyy,σzz,σxy,σyz,σzx] constant per facet, label?}] integrated over polygon area, and/or internalForces [{point, force, moment?, label?}] acting on the isolated side. Optional externalTerms [{kind:'applied'|'reaction'|'inertia', point?, force?, moment?, label?, unresolved?, reason?}] define the isolated-side free body; unresolved terms are listed and excluded from sums, and omitted externalTerms makes equilibrium indeterminate while [] defines zero external terms. Returns cut resultant force/moment globally and in local axes, components (axial/shearY/shearZ/torque/bendingY/bendingZ), external sums by kind, free-body residuals/scales/relative residuals, per-term included and unresolved contribution lists, balanced/unbalanced/indeterminate status with explicit tolerances, findings, formula, assumptions and exclusions. Never solves or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["cuts"],
      properties: {
        relativeTolerance: { type: "number", minimum: 0 },
        absoluteTolerance: { type: "number", minimum: 0 },
        cuts: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["normal"],
            properties: {
              id: { type: "string", minLength: 1 },
              normal: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
              referencePoint: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
              localFrame: {
                type: "object", additionalProperties: false, required: ["x", "y"],
                properties: {
                  x: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                  y: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                  z: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                },
              },
              stressFacets: {
                type: "array", maxItems: 2000,
                items: {
                  type: "object", additionalProperties: false, required: ["nodes", "stress"],
                  properties: {
                    nodes: {
                      type: "array", minItems: 3, maxItems: 8,
                      items: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                    },
                    stress: { type: "array", minItems: 6, maxItems: 6, items: { type: "number" } },
                    label: { type: "string", minLength: 1 },
                  },
                },
              },
              internalForces: {
                type: "array", maxItems: 2000,
                items: {
                  type: "object", additionalProperties: false, required: ["point", "force"],
                  properties: {
                    point: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                    force: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                    moment: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                    label: { type: "string", minLength: 1 },
                  },
                },
              },
              externalTerms: {
                type: "array", maxItems: 500,
                items: {
                  type: "object", additionalProperties: false, required: ["kind"],
                  properties: {
                    kind: { type: "string", enum: ["applied", "reaction", "inertia"] },
                    point: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                    force: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                    moment: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
                    label: { type: "string", minLength: 1 },
                    unresolved: { type: "boolean" },
                    reason: { type: "string", minLength: 1 },
                  },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateSectionCuts(args as unknown as SectionCutsOptions),
  };
}
