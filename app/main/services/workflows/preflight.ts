/**
 * Pre-solve sanity checks against a study's live case settings and MDPA mesh.
 *
 * Pure: no Electron, no filesystem. `service.ts` supplies the recorded case
 * settings and the mesh text; the checks are deterministic and never run a
 * solver. Findings are `blocking` (the solve cannot be right: missing
 * material, missing/empty region, floating body, reversed pressure face) or
 * `advisory` (suspected unit mix). A check that cannot be evaluated is
 * `incomplete` with its reason and never reads as ready.
 */
import { cornerShape, strayMidNodes, tetShape } from "./meshShape";
import type { AppTool } from "../chat/appTools";
import { auditRestraints, type RestraintInput } from "./restraintAudit";
import { summarizeRegion } from "./regionSummary";

export type PreflightSeverity = "blocking" | "advisory";
export type PreflightCheck =
  | "mesh" | "region" | "material" | "floating-body" | "pressure-face" | "units" | "handoff" | "mesh-shape" | "face-flux" | "shell-law" | "whole-limit";

export interface PreflightFinding {
  check: PreflightCheck;
  severity: PreflightSeverity;
  message: string;
  /** SubModelPart path the finding points at, when it has one. */
  region?: string;
  /** Setting key (for example `YOUNG_MODULUS`) the finding points at. */
  key?: string;
  fix?: { kind: "studyStage"; stage: "geometry" | "mesh" | "case" };
}

export interface PreflightIncomplete { check: PreflightCheck; reason: string }

export interface PreflightReport {
  version: 1;
  /** `blocked` when any blocking finding exists, `incomplete` when none but a check could not run, else `ready`. */
  status: "blocked" | "incomplete" | "ready";
  findings: PreflightFinding[];
  incomplete: PreflightIncomplete[];
  checked: PreflightCheck[];
  mesh?: { nodes: number; elements: number; conditions: number; regions: number };
  assumptions: string[];
}

export interface MdpaGeometry {
  nodes: Map<number, [number, number, number]>;
  elements: { id: number; nodes: number[]; tet?: boolean; shape?: Shape; corners?: number; quadratic?: boolean; edgeNodes?: number }[];
  conditions: { id: number; nodes: number[]; edge2D?: boolean }[];
  regions: Map<string, { nodes: Set<number>; elements: Set<number>; conditions: Set<number> }>;
}

/** Below this share of the surface, a thin spot is not worth a warning. */
const THIN_SHARE = 0.05;

/** ", mostly in X": the smallest region holding most of these elements. */
function thinRegion(geometry: MdpaGeometry, ids: readonly number[]): string {
  const held = [...geometry.regions]
    .map(([name, region]) => ({ name, size: region.elements.size, count: ids.filter(id => region.elements.has(id)).length }))
    .filter(r => r.count > ids.length / 2)
    .sort((a, b) => a.size - b.size)[0];
  return held ? `, mostly in "${held.name}"` : "";
}

export const PREFLIGHT_LIMITS = { nodes: 50_000, elements: 50_000 };

type Json = unknown;
const record = (v: Json): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

type Shape = "hex" | "wedge" | "pyramid" | "face";

/**
 * What the element name says about its shape: the corner count and whether it
 * has mid-side nodes. Higher-order elements are judged by their corners.
 */
function elementShape(name: string): { tet?: boolean; shape?: Shape; corners?: number; quadratic?: boolean; edgeNodes?: number } {
  const [, space, count] = /([23])D(\d+)N$/.exec(name) ?? [];
  const n = Number(count);
  if (!count) return {};
  if (space === "2" || /Shell|Membrane/.test(name)) {
    const corners = n === 3 || n === 6 ? 3 : n === 4 || n === 8 || n === 9 ? 4 : 0;
    return corners ? { shape: "face", corners, ...(n > corners ? { edgeNodes: corners } : {}) } : {};
  }
  if (n === 4 || n === 10) return { tet: true, corners: 4, ...(n === 10 ? { quadratic: true, edgeNodes: 6 } : {}) };
  if (n === 8 || n === 20 || n === 27) return { shape: "hex", corners: 8, ...(n > 8 ? { edgeNodes: 12 } : {}) };
  if (n === 6 || n === 15) return { shape: "wedge", corners: 6, ...(n === 15 ? { edgeNodes: 9 } : {}) };
  if (n === 5 || n === 13) return { shape: "pyramid", corners: 5, ...(n === 13 ? { edgeNodes: 8 } : {}) };
  return {};
}

/** Reads nodes, element/condition connectivity and SubModelPart membership from MDPA text. */
export function parseMdpaGeometry(text: string): MdpaGeometry {
  const geometry: MdpaGeometry = { nodes: new Map(), elements: [], conditions: [], regions: new Map() };
  const stack: string[] = [];
  let block: (ReturnType<typeof elementShape> & { keyword: string; kind: "nodes" | "elements" | "conditions" | "smpNodes" | "smpElements" | "smpConditions" | "other"; edge2D?: boolean }) | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split("//", 1)[0].trim();
    if (!line) continue;
    const begin = /^Begin\s+(\S+)(?:\s+(\S+))?/.exec(line);
    if (begin && !block) {
      const [, keyword, name] = begin;
      if (keyword === "SubModelPart") {
        stack.push(name ?? "");
        const path = stack.join("/");
        if (!geometry.regions.has(path)) geometry.regions.set(path, { nodes: new Set(), elements: new Set(), conditions: new Set() });
        continue;
      }
      const kind = keyword === "Nodes" ? "nodes" : keyword === "Elements" ? "elements" : keyword === "Conditions" ? "conditions"
        : keyword === "SubModelPartNodes" ? "smpNodes" : keyword === "SubModelPartElements" ? "smpElements"
          : keyword === "SubModelPartConditions" ? "smpConditions" : "other";
      block = { keyword, kind, ...(kind === "elements" ? elementShape(name ?? "") : kind === "conditions" && /Line\w*2D[23]N$/.test(name ?? "") ? { edge2D: true } : {}) };
      continue;
    }
    if (/^End\s+SubModelPart\b/.test(line) && !block) { stack.pop(); continue; }
    const end = /^End\s+(\S+)/.exec(line);
    if (end && block && end[1] === block.keyword) { block = undefined; continue; }
    if (!block || block.kind === "other") continue;
    const parts = line.split(/\s+/);
    const region = stack.length ? geometry.regions.get(stack.join("/")) : undefined;
    switch (block.kind) {
      case "nodes": {
        const id = Number(parts[0]);
        if (parts.length >= 4) geometry.nodes.set(id, [Number(parts[1]), Number(parts[2]), Number(parts[3])]);
        break;
      }
      case "elements": geometry.elements.push({ id: Number(parts[0]), nodes: parts.slice(2).map(Number), ...(({ keyword: _, kind: __, ...shape }) => shape)(block) }); break;
      case "conditions": geometry.conditions.push({ id: Number(parts[0]), nodes: parts.slice(2).map(Number), ...(block.edge2D ? { edge2D: true } : {}) }); break;
      case "smpNodes": if (region) for (const p of parts) region.nodes.add(Number(p)); break;
      case "smpElements": if (region) for (const p of parts) region.elements.add(Number(p)); break;
      case "smpConditions": if (region) for (const p of parts) region.conditions.add(Number(p)); break;
    }
  }
  return geometry;
}

const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const centroid = (points: number[][]) => [0, 1, 2].map(i => points.reduce((s, p) => s + p[i], 0) / points.length);

const regionOf = (regions: Iterable<string>, path: string): string | undefined => {
  for (const r of regions) if (r === path) return r;
  return undefined;
};

interface AssignmentRow { conditionId: string; smpPath: string; values: Record<string, Json> }
const assignmentsOf = (settings: Json): AssignmentRow[] => {
  if (!record(settings) || !Array.isArray(settings.assignments)) return [];
  return settings.assignments.flatMap(entry => record(entry) && typeof entry.conditionId === "string" && typeof entry.smpPath === "string"
    ? [{ conditionId: entry.conditionId, smpPath: entry.smpPath, values: record(entry.values) ? entry.values : {} }] : []);
};
interface MaterialRow { smpPath: string; lawId: string; values: Record<string, Json> }
const materialsOf = (settings: Json): MaterialRow[] => {
  if (!record(settings) || !Array.isArray(settings.materials)) return [];
  return settings.materials.flatMap(entry => record(entry) && typeof entry.smpPath === "string"
    ? [{ smpPath: entry.smpPath, lawId: typeof entry.lawId === "string" ? entry.lawId : "material", values: record(entry.values) ? entry.values : {} }] : []);
};

const problemOf = (settings: Json): Record<string, Json> => {
  if (!record(settings) || !record(settings.values) || !record(settings.values.problem)) return {};
  return settings.values.problem;
};

export interface PreflightInput {
  caseSettings: Json;
  /** Elements of a mesh that is not MDPA: only their shapes can be checked. */
  shapeGeometry?: MdpaGeometry;
  /** MDPA text; undefined when the mesh is absent, unreadable or not MDPA. */
  mdpaText?: string;
  /** Why no geometry is available (named file, unreadable mesh, non-MDPA format). */
  meshUnavailableReason?: string;
  /** Part names from the CAD handoff manifest the mesh was exported with. */
  intentParts?: string[];
  /** Region list when only a listing (not geometry) is available. */
  regionListing?: string[];
}

function directionsOf(values: Record<string, Json>): ("x" | "y" | "z")[] {
  const axes: ("x" | "y" | "z")[] = ["x", "y", "z"];
  const c = values.constrained;
  if (Array.isArray(c)) return axes.filter((_, i) => c[i] === true);
  return c === false ? [] : axes;
}

/** Wave speed sqrt(E/ρ) of each material: m/s for SI input, mm/s for mm-tonne-N input. */
function unitSystemOf(speed: number): "m-N-s" | "mm-N-s" | "unknown" {
  if (speed >= 50 && speed <= 2e4) return "m-N-s";
  if (speed >= 5e4 && speed <= 2e7) return "mm-N-s";
  return "unknown";
}

/** Inside-out, folded, badly shaped and one-element-thick findings for the mesh's elements. */
export function shapeFindings(geometry: MdpaGeometry, structural: boolean): { findings: PreflightFinding[]; checked: boolean; broken: string[] } {
  const findings: PreflightFinding[] = [];
  const broken: string[] = [];
  let checked = false;
  const tets = geometry.elements.length <= PREFLIGHT_LIMITS.elements ? geometry.elements.filter(e => e.tet) : [];
  for (const [kind, name] of [["hex", "hexahedra"], ["wedge", "wedges"], ["pyramid", "pyramids"], ["face", "shell or 2D elements"]] as const) {
    const elements = geometry.elements.filter(e => e.shape === kind);
    if (!elements.length) continue;
    checked = true;
    const shape = cornerShape(geometry.nodes, elements.map(e => e.nodes.slice(0, e.corners)), kind);
    const say = (message: string) => findings.push({ check: "mesh-shape", severity: "advisory", message, fix: { kind: "studyStage", stage: "mesh" } });
    if (shape.folded) {
      const message = `${shape.folded} of ${shape.total} ${name} are folded over or inside out.`;
      say(message);
      broken.push(message);
    }
    if (shape.skewed) say(`${shape.skewed} of ${shape.total} ${name} are badly skewed, which spoils the solution around them. Improve or refine the mesh there.`);
  }

  const curved = geometry.elements.length <= PREFLIGHT_LIMITS.elements ? geometry.elements.filter(e => e.edgeNodes) : [];
  if (curved.length) {
    checked = true;
    const stray = strayMidNodes(geometry.nodes, curved as Required<(typeof curved)[number]>[]);
    if (stray) findings.push({ check: "mesh-shape", severity: "advisory", message: `${stray} of ${curved.length} higher-order elements have a mid-side node far from the middle of its edge, which distorts them.`, fix: { kind: "studyStage", stage: "mesh" } });
  }

  if (tets.length) {
    checked = true;
    const shape = tetShape(geometry.nodes, tets.map(e => e.nodes.slice(0, 4)));
    const say = (message: string) => findings.push({ check: "mesh-shape", severity: "advisory", message, fix: { kind: "studyStage", stage: "mesh" } });
    if (shape.insideOut) {
      const message = `${shape.insideOut} of ${shape.total} tetrahedra are inside out (negative volume).`;
      say(message);
      broken.push(message);
    }
    if (shape.flat) say(`${shape.flat} of ${shape.total} tetrahedra are nearly flat, which spoils the solution around them. Improve or refine the mesh there.`);
    // Quadratic tetrahedra bend well even one element thick.
    if (structural && !tets.some(e => e.quadratic)) {
      const advice = "Linear tetrahedra like this are much too stiff in bending: use at least two or three elements through the thickness.";
      if (shape.everyNodeOnSurface) say(`The mesh is one element thick everywhere (every node is on the surface). ${advice}`);
      else if (shape.thinShare > THIN_SHARE) say(`The mesh is one element thick over ${Math.round(100 * shape.thinShare)} % of its surface${thinRegion(geometry, shape.thin.map(i => tets[i]!.id))}. ${advice}`);
    }
  }
  return { findings, checked, broken };
}

export function runPreflight(input: PreflightInput): PreflightReport {
  const findings: PreflightFinding[] = [];
  const incomplete: PreflightIncomplete[] = [];
  const checked: PreflightCheck[] = [];
  const assignments = assignmentsOf(input.caseSettings);
  const materials = materialsOf(input.caseSettings);
  const problem = problemOf(input.caseSettings);

  let geometry: MdpaGeometry | undefined;
  let regionNames: string[] | undefined = input.regionListing;
  if (input.mdpaText !== undefined) {
    geometry = parseMdpaGeometry(input.mdpaText);
    regionNames = [...geometry.regions.keys()];
  } else {
    incomplete.push({ check: "mesh", reason: input.meshUnavailableReason ?? "No readable MDPA mesh is attached, so geometry checks (empty regions, floating body, pressure faces) did not run." });
  }

  // Missing/empty regions.
  if (regionNames) {
    checked.push("region");
    const seen = new Set<string>();
    for (const a of assignments) {
      const key = `${a.conditionId}\u0000${a.smpPath}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!regionOf(regionNames, a.smpPath)) {
        findings.push({ check: "region", severity: "blocking", region: a.smpPath, message: `Region "${a.smpPath}" used by ${a.conditionId} does not exist in the attached mesh.`, fix: { kind: "studyStage", stage: "mesh" } });
      } else if (geometry) {
        const r = geometry.regions.get(a.smpPath)!;
        if (r.nodes.size + r.elements.size + r.conditions.size === 0) {
          findings.push({ check: "region", severity: "blocking", region: a.smpPath, message: `Region "${a.smpPath}" used by ${a.conditionId} is empty (no nodes, elements or conditions).`, fix: { kind: "studyStage", stage: "mesh" } });
        }
      }
    }
  } else {
    incomplete.push({ check: "region", reason: "The region listing is unavailable, so assignments were not matched to mesh regions." });
  }

  // Parts the CAD handoff named that the mesh no longer has.
  if (regionNames && input.intentParts?.length) {
    checked.push("handoff");
    const names = new Set(regionNames.flatMap(r => [r, r.slice(r.lastIndexOf("/") + 1)]));
    const lost = input.intentParts.filter(name => !names.has(name));
    if (lost.length) findings.push({ check: "handoff", severity: "advisory", message: `The CAD handoff names ${lost.map(n => `"${n}"`).join(", ")}, but the attached mesh has no such part. Check that the mesh is the one exported with it.`, fix: { kind: "studyStage", stage: "mesh" } });
  }

  // Missing material: every `parts` region needs a material at or above its path.
  const partRegions = assignments.filter(a => a.conditionId === "parts").map(a => a.smpPath);
  if (partRegions.length > 0 || materials.length > 0) {
    checked.push("material");
    for (const part of new Set(partRegions)) {
      const covered = materials.some(m => part === m.smpPath || part.startsWith(`${m.smpPath}/`));
      if (!covered) findings.push({ check: "material", severity: "blocking", region: part, message: `Region "${part}" has no material assigned.`, fix: { kind: "studyStage", stage: "case" } });
    }
    for (const m of materials) {
      for (const key of ["YOUNG_MODULUS", "DENSITY"]) {
        const value = m.values[key];
        if (typeof value === "number" && !(value > 0)) {
          findings.push({ check: "material", severity: "blocking", region: m.smpPath, key, message: `${key} of "${m.smpPath}" is ${value}; it must be positive.`, fix: { kind: "studyStage", stage: "case" } });
        }
      }
    }
  }

  // Floating body (static structural cases with a displacement support).
  const supports = assignments.filter(a => a.conditionId === "displacement");
  // A structural case with no support at all is the most floating of all, so the problem type decides.
  const otherSupport = supports.length === 0 && assignments.some(a => /spring|rotation|link/i.test(String(a.conditionId)));
  const isStructural = supports.length > 0 || assignments.some(a => a.conditionId === "surfacePressure")
    || (record(input.caseSettings) && input.caseSettings.problemtypeId === "structural" && !otherSupport);
  if (otherSupport) incomplete.push({ check: "floating-body", reason: "The case is held only by springs, rotations or links, which the rigid-mode check does not read." });
  const analysis = String(problem.solverType ?? problem.analysisType ?? "static").toLowerCase();
  const staticSolve = isStructural && !/eigen|modal|dynamic/.test(analysis);
  if (staticSolve && geometry) {
    if (geometry.nodes.size > PREFLIGHT_LIMITS.nodes || geometry.elements.length > PREFLIGHT_LIMITS.elements) {
      incomplete.push({ check: "floating-body", reason: `The mesh exceeds the ${PREFLIGHT_LIMITS.nodes}-node/${PREFLIGHT_LIMITS.elements}-element limit of the rigid-mode audit, so the floating-body check did not run.` });
    } else if (geometry.elements.length === 0) {
      incomplete.push({ check: "floating-body", reason: "The mesh has no elements to connect." });
    } else {
      checked.push("floating-body");
      const restraints: RestraintInput[] = [];
      supports.forEach((s, i) => {
        const region = geometry!.regions.get(s.smpPath);
        const directions = directionsOf(s.values);
        if (region && region.nodes.size > 0 && directions.length > 0) {
          restraints.push({ id: `${s.smpPath}#${i}`, nodes: [...region.nodes], directions });
        }
      });
      const audit = auditRestraints({
        nodes: [...geometry.nodes].map(([id, p]) => ({ id, x: p[0], y: p[1], z: p[2] })),
        elements: geometry.elements.map(e => ({ nodes: e.nodes.filter(n => geometry!.nodes.has(n)) })).filter(e => e.nodes.length >= 2),
        restraints, analysisType: "static",
      });
      for (const c of audit.components) {
        if (c.status === "fully-constrained") continue;
        const free = c.freeDofs.length ? c.freeDofs.join(", ") : c.coupledDofs.join(", ");
        findings.push({
          check: "floating-body", severity: "blocking", region: c.regions[0],
          message: `${c.status === "unconstrained" ? "Floating body" : "Under-constrained body"} (component ${c.id}, ${c.nodeCount} nodes): rigid-body motion survives in ${free || "some directions"}; a static solve is singular${c.regions.length ? ` (regions ${c.regions.join(", ")})` : ""}.`,
          fix: { kind: "studyStage", stage: "case" },
        });
      }
      for (const x of audit.contradictions) findings.push({ check: "floating-body", severity: "blocking", message: `Contradictory prescribed displacements: ${JSON.stringify(x)}`, fix: { kind: "studyStage", stage: "case" } });
    }
  } else if (staticSolve && !geometry) {
    incomplete.push({ check: "floating-body", reason: "Needs the MDPA mesh geometry." });
  }

  // Kratos reads a face heat flux from the nodes. The generated case switches off
  // the neighbouring faces, except in a coupled case, where the coupling needs them.
  const coupledHeat = record(input.caseSettings) && input.caseSettings.problemtypeId === "conjugateHeatTransfer";
  for (const a of assignments.filter(a => coupledHeat && /faceHeatFlux$/.test(a.conditionId) && a.values.value !== 0)) {
    checked.push("face-flux");
    findings.push({ check: "face-flux", severity: "advisory", region: a.smpPath, message: `Faces that share an edge with "${a.smpPath}" also receive part of its heat flux, so more heat enters than the case asks for. A volume source (W/m³) in a thin Part avoids this.`, fix: { kind: "studyStage", stage: "case" } });
  }

  // Shell elements and materials the generated case cannot be solved with (each
  // pair was run on Kratos 10.4.3): the 8-component shell law suits only the
  // CS-DSG3 elements, and the 3D law is written without a thickness.
  const element = record(input.caseSettings) && record(input.caseSettings.values) && record(input.caseSettings.values.problem) ? String(input.caseSettings.values.problem.elementBase) : "";
  const andes = /^(ShellThinElement(Corotational)?|ShellThickElementCorotational)$/.test(element);
  for (const m of materials.filter(m => (andes && (m.lawId === "shell" || m.lawId === "linear_elastic_3d")) || (/^CSDSG3/.test(element) && m.lawId === "linear_elastic_3d"))) {
    checked.push("shell-law");
    findings.push({ check: "shell-law", severity: "blocking", region: m.smpPath, message: andes
      ? `The solve would fail: this shell element accepts none of the materials the case generator writes. Use the shell element "Shell thick CS-DSG3" with the Shell material.`
      : `The solve would fail: the 3D elastic material does not suit this shell element. Use the Shell material on "${m.smpPath}".`, fix: { kind: "studyStage", stage: "case" } });
  }

  // An optimisation limit given as a whole number: Kratos reads it as an integer and stops.
  const collections = record(input.caseSettings) && input.caseSettings.problemtypeId === "optimization" && record(input.caseSettings.collections) ? input.caseSettings.collections : undefined;
  for (const c of Array.isArray(collections?.constraints) ? collections.constraints : []) {
    if (!record(c) || !record(c.values) || c.values.refMode !== "value" || !Number.isInteger(c.values.refValue)) continue;
    checked.push("whole-limit");
    findings.push({ check: "whole-limit", severity: "blocking", message: `The solve would fail: the limit "${String(c.name)}" is a whole number, which Kratos 10.4 rejects. Change it slightly, for example to ${String(c.values.refValue)}.5.`, fix: { kind: "studyStage", stage: "case" } });
  }

  // A body's own weight needs the body: on a face it pushes only that face's share.
  for (const a of assignments.filter(a => a.conditionId === "selfWeight" && a.values.modulus !== 0)) {
    const region = geometry?.regions.get(a.smpPath);
    if (region && region.nodes.size && !region.elements.size) findings.push({ check: "region", severity: "advisory", region: a.smpPath, message: `Self weight is set on "${a.smpPath}", which holds no elements: only the elements touching its nodes get part of the weight, so most of it is missing. Set it on the solid Part instead.`, fix: { kind: "studyStage", stage: "case" } });
  }

  const shape = geometry ?? input.shapeGeometry;
  if (shape) {
    const structural = record(input.caseSettings) && input.caseSettings.problemtypeId === "structural";
    const found = shapeFindings(shape, structural);
    findings.push(...found.findings);
    if (found.checked) checked.push("mesh-shape");
  }

  // Reversed pressure faces.
  const pressures = assignments.filter(a => a.conditionId === "surfacePressure" && typeof a.values.value === "number" && a.values.value !== 0);
  if (pressures.length > 0) {
    if (!geometry) incomplete.push({ check: "pressure-face", reason: "Needs the MDPA mesh geometry." });
    else if (geometry.elements.length > PREFLIGHT_LIMITS.elements) incomplete.push({ check: "pressure-face", reason: "The mesh is too large for the face-orientation check." });
    else {
      checked.push("pressure-face");
      const byNode = new Map<number, number[]>();
      geometry.elements.forEach((e, i) => { for (const n of e.nodes) { const l = byNode.get(n); if (l) l.push(i); else byNode.set(n, [i]); } });
      const conditionById = new Map(geometry.conditions.map(c => [c.id, c]));
      for (const p of pressures) {
        const region = geometry.regions.get(p.smpPath);
        if (!region) continue;
        // Nodes but no faces anywhere below: the load has nothing to act on.
        const face = summarizeRegion(geometry, p.smpPath).faceLoad;
        if (!face.eligible && region.nodes.size > 0) {
          findings.push({ check: "pressure-face", severity: "blocking", region: p.smpPath, message: `Pressure on "${p.smpPath}" cannot be applied: ${face.reason}`, fix: { kind: "studyStage", stage: "case" } });
          continue;
        }
        let outward = 0, inward = 0, unknown = 0, edges = 0;
        for (const id of region.conditions) {
          const c = conditionById.get(id);
          // Generate turns the edges of a 2D body so that a positive pressure pushes on it.
          if (c?.edge2D) { edges++; continue; }
          const pts = c?.nodes.map(n => geometry!.nodes.get(n)).filter((q): q is [number, number, number] => !!q);
          if (!c || !pts || pts.length < 3 || pts.length !== c.nodes.length) { unknown++; continue; }
          const normal = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]));
          const owners = (byNode.get(c.nodes[0]) ?? []).filter(i => c.nodes.every(n => geometry!.elements[i].nodes.includes(n)));
          if (owners.length !== 1) { unknown++; continue; } // interior face or none: orientation not defined by one solid
          const el = geometry.elements[owners[0]];
          const ec = centroid(el.nodes.map(n => geometry!.nodes.get(n)).filter((q): q is [number, number, number] => !!q));
          const side = dot(normal, sub(centroid(pts), ec));
          if (side > 0) outward++; else if (side < 0) inward++; else unknown++;
        }
        const total = outward + inward;
        if (total === 0) {
          if (edges === 0) incomplete.push({ check: "pressure-face", reason: `Region "${p.smpPath}": no boundary facet could be matched to exactly one solid element, so its orientation is unknown.` });
        } else if (inward > outward) {
          findings.push({ check: "pressure-face", severity: "blocking", region: p.smpPath, message: `Pressure face "${p.smpPath}" is reversed: ${inward} of ${total} facets have winding normals pointing into the solid, so a positive pressure would pull instead of push.`, fix: { kind: "studyStage", stage: "mesh" } });
        } else if (inward > 0) {
          findings.push({ check: "pressure-face", severity: "advisory", region: p.smpPath, message: `Pressure face "${p.smpPath}" has mixed orientation: ${inward} of ${total} facets point into the solid.`, fix: { kind: "studyStage", stage: "mesh" } });
        }
      }
    }
  }

  // Mixed units (advisory): wave speed sqrt(E/rho) per material.
  const unitProbes = materials.filter(m => typeof m.values.YOUNG_MODULUS === "number" && typeof m.values.DENSITY === "number" && m.values.YOUNG_MODULUS > 0 && m.values.DENSITY > 0);
  if (unitProbes.length > 0) {
    checked.push("units");
    for (const m of unitProbes) {
      const speed = Math.sqrt((m.values.YOUNG_MODULUS as number) / (m.values.DENSITY as number));
      if (unitSystemOf(speed) === "unknown") {
        findings.push({ check: "units", severity: "advisory", region: m.smpPath, key: "YOUNG_MODULUS", message: `Material "${m.smpPath}": sqrt(E/ρ) = ${speed.toExponential(2)} matches neither m-N-s (≈5e3 m/s for steel) nor mm-tonne-N-s (≈5e6 mm/s); Young's modulus and density are probably in different unit systems.`, fix: { kind: "studyStage", stage: "case" } });
      }
    }
    if (geometry && geometry.nodes.size > 0) {
      const xs = [0, 1, 2].map(i => { let lo = Infinity, hi = -Infinity; for (const p of geometry!.nodes.values()) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return hi - lo; });
      const extent = Math.max(...xs);
      const systems = new Set(unitProbes.map(m => unitSystemOf(Math.sqrt((m.values.YOUNG_MODULUS as number) / (m.values.DENSITY as number)))));
      if (systems.size === 1) {
        const system = [...systems][0];
        if (system === "m-N-s" && extent > 100) findings.push({ check: "units", severity: "advisory", message: `Materials look like SI (m-N-s) but the mesh extent is ${extent.toPrecision(3)}: a model that large in metres is unusual; the mesh may be in millimetres.` });
        if (system === "mm-N-s" && extent < 0.1 && extent > 0) findings.push({ check: "units", severity: "advisory", message: `Materials look like mm-tonne-N-s but the mesh extent is ${extent.toPrecision(3)}: the mesh may be in metres.` });
      }
    }
  }

  const status = findings.some(f => f.severity === "blocking") ? "blocked" : incomplete.length ? "incomplete" : "ready";
  return {
    version: 1, status, findings, incomplete, checked,
    ...(geometry ? { mesh: { nodes: geometry.nodes.size, elements: geometry.elements.length, conditions: geometry.conditions.length, regions: geometry.regions.size } } : {}),
    assumptions: [
      "Read-only: the recorded case settings and mesh are inspected; nothing is solved, written or changed.",
      "A floating body means rigid-body modes survive the prescribed displacements (rigid-mode projection; internal mechanisms are not detected).",
      "A pressure facet is reversed when its node-order normal points into the single adjacent solid element, so a positive pressure would not compress; facets shared by two elements or none are not classified.",
      "The unit check compares sqrt(E/ρ) with typical m-N-s and mm-tonne-N-s ranges; it is advisory and cannot prove the units right.",
      "An unreadable or mesh that is not MDPA makes the geometry checks incomplete, never ready.",
    ],
  };
}

export interface PlanPreflight { status: PreflightReport["status"]; blocking: string[]; advisory: string[]; incomplete: string[] }

/** The lines a run plan preview shows ahead of its tasks. */
export function preflightLines(preflight: PlanPreflight | undefined): string[] {
  if (!preflight) return [];
  const count = (label: string, rows: string[]) => rows.slice(0, 5).map(r => `${label}: ${r}`)
    .concat(rows.length > 5 ? [`${label}: ${rows.length - 5} more (app__study_preflight lists all).`] : []);
  return [...count("Blocking", preflight.blocking), ...count("Warning", preflight.advisory), ...count("Not checked", preflight.incomplete)];
}

export function preflightTool(run: (args: Record<string, unknown>) => Promise<unknown>): AppTool {
  return {
    name: "app__study_preflight",
    description:
      "Read-only pre-solve sanity check of a study's recorded case settings against its attached MDPA mesh (a VTK or STL mesh has only its element shapes checked): blocking findings for a region missing from the mesh or empty, a material missing for a part (or non-positive Young's modulus/density), a floating or under-constrained body (rigid-mode projection of the displacement supports), and a reversed pressure face (winding normal pointing into the solid); advisory findings for a suspected mixed-unit system. Each finding names the region or key. A check that cannot run (no mesh, unreadable or mesh that is not MDPA, mesh too large) is listed as incomplete and the status is never ready. Never solves, writes or changes the study.",
    inputSchema: { type: "object", additionalProperties: false, required: ["studyId"], properties: { studyId: { type: "string" } } },
    invoke: run,
  };
}
