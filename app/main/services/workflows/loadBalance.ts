/**
 * "Check this run", first check: in a static solve the support reactions
 * balance the applied load.
 *
 * Pure. The applied load comes from the run's recorded case settings and its
 * mesh; the reactions are summed from the result by the caller. An input the
 * run does not hold is never guessed or replaced by zero.
 */
import type { MdpaGeometry } from "./preflight";
import type { Json } from "./contracts";

export type Vec3 = [number, number, number];
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const TOLERANCE = 0.01;

/** Ids held by a SubModelPart and its children. */
function idsOf(geometry: MdpaGeometry, path: string, key: "nodes" | "conditions" | "elements"): Set<number> {
  const ids = new Set<number>();
  for (const [name, region] of geometry.regions) if (name === path || name.startsWith(`${path}/`)) for (const id of region[key]) ids.add(id);
  return ids;
}

const sub = (a: number[], b: number[]) => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const cross = (a: number[], b: number[]): Vec3 => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];

/** Area vector (along the winding normal) and area of a facet. */
function facetArea(points: number[][]): { vector: Vec3; area: number } {
  const vector: Vec3 = [0, 0, 0];
  let area = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    const c = cross(sub(points[i]!, points[0]!), sub(points[i + 1]!, points[0]!));
    for (let k = 0; k < 3; k++) vector[k] += c[k]! / 2;
    area += Math.hypot(...c) / 2;
  }
  return { vector, area };
}

/** Total applied force of a static structural case, or the reason it cannot be formed. */
export function appliedForce(settings: Json, geometry: MdpaGeometry): { force: Vec3; sources: string[] } {
  if (!record(settings) || settings.problemtypeId !== "structural") throw new Error("Only structural runs have this check.");
  const problem = record(settings.values) && record(settings.values.problem) ? settings.values.problem : {};
  if (problem.solverType !== "static") throw new Error("Reactions balance the load alone only in a static solve.");
  const element = String(problem.elementBase ?? "");
  if (element && !/SmallDisplacement|Linear/.test(element)) throw new Error(`Element "${element}" allows large displacements, so the loaded area and direction move.`);
  const conditions = new Map(geometry.conditions.map(c => [c.id, c.nodes]));
  const force: Vec3 = [0, 0, 0];
  const sources: string[] = [];
  const add = (v: number[]) => { for (let k = 0; k < 3; k++) force[k] += v[k]!; };
  const number = (v: unknown, what: string): number => {
    if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${what} is not a plain number.`);
    return v;
  };
  for (const a of (Array.isArray(settings.assignments) ? settings.assignments as unknown[] : []).filter(record)) {
    const id = String(a.conditionId), path = String(a.smpPath), values = record(a.values) ? a.values : {};
    if (id === "parts" || id === "displacement") continue;
    if (id !== "surfacePressure" && id !== "surfaceLoad" && id !== "pointLoad") throw new Error(`The total force of "${id}" on ${path} cannot be worked out from the mesh.`);
    const amount = number(id === "surfacePressure" ? values.value : values.modulus, `${id} on ${path}`);
    if (amount === 0) continue;
    let direction: number[] = [0, 0, 0];
    if (id !== "surfacePressure") {
      const d = Array.isArray(values.direction) ? values.direction.map(x => number(x, `${id} on ${path}: direction`)) : [];
      const length = Math.hypot(...d);
      if (d.length !== 3 || !length) throw new Error(`${id} on ${path} has no direction.`);
      direction = d.map(x => x / length);
    }
    if (id === "pointLoad") {
      const count = idsOf(geometry, path, "nodes").size;
      if (!count) throw new Error(`${path} holds no nodes.`);
      add(direction.map(x => x * amount * count));
    } else if (id === "surfaceLoad" && values.loadMode === "total") {
      // The number is already the total force; the generator spreads it over the area.
      add(direction.map(x => x * amount));
    } else {
      const ids = idsOf(geometry, path, "conditions");
      if (!ids.size) throw new Error(`${path} holds no conditions, so its area is unknown.`);
      for (const condition of ids) {
        const points = conditions.get(condition)?.map(n => geometry.nodes.get(n)).filter((p): p is Vec3 => !!p);
        if (!points || points.length < 3 || points.length > 4) throw new Error(`${path} holds a condition that is not a 3 or 4 node face of this mesh.`);
        const { vector, area } = facetArea(points);
        // Positive pressure pushes against the face normal.
        add(id === "surfacePressure" ? vector.map(x => -amount * x) : direction.map(x => x * amount * area));
      }
    }
    sources.push(`${id} on ${path}`);
  }
  if (!sources.length) throw new Error("The case applies no load this check can total.");
  return { force, sources };
}

/**
 * Heat put into a stationary thermal case, W (W/m in 2D): volume sources on
 * Parts and fluxes on faces, as the case asks for them.
 */
export function appliedHeat(settings: Json, geometry: MdpaGeometry): { power: number; sources: string[] } {
  if (!record(settings) || settings.problemtypeId !== "convectionDiffusion") throw new Error("Only thermal runs have this check.");
  const problem = record(settings.values) && record(settings.values.problem) ? settings.values.problem : {};
  if (problem.solverType !== "stationary") throw new Error("Heat in equals heat out only in a stationary solve.");
  if (problem.computeReactions !== true) throw new Error("Turn on Compute reactions and add REACTION_FLUX to the output variables, then solve again.");
  const elements = new Map(geometry.elements.map(e => [e.id, e.nodes]));
  const conditions = new Map(geometry.conditions.map(c => [c.id, c.nodes]));
  const points = (nodes: number[] | undefined) => nodes?.map(n => geometry.nodes.get(n)).filter((p): p is Vec3 => !!p) ?? [];
  let power = 0;
  const sources: string[] = [];
  for (const a of (Array.isArray(settings.assignments) ? settings.assignments as unknown[] : []).filter(record)) {
    const id = String(a.conditionId), path = String(a.smpPath), values = record(a.values) ? a.values : {};
    if (id === "parts" || id === "temperature" || id === "initialTemperature") continue;
    if (id !== "heatFlux" && id !== "faceHeatFlux") throw new Error(`The heat through "${id}" on ${path} cannot be worked out from the case.`);
    const amount = values.value;
    if (typeof amount !== "number" || !Number.isFinite(amount)) throw new Error(`${id} on ${path} is not a plain number.`);
    if (amount === 0) continue;
    const flat = [...geometry.nodes.values()].every(p => p[2] === 0);
    let measure = 0;
    for (const item of idsOf(geometry, path, id === "heatFlux" ? "elements" : "conditions")) {
      const p = points((id === "heatFlux" ? elements : conditions).get(item));
      if (id === "faceHeatFlux") {
        if (flat && p.length === 2) measure += Math.hypot(...sub(p[1]!, p[0]!));
        else if (!flat && (p.length === 3 || p.length === 4)) measure += facetArea(p).area;
        else throw new Error(`${path} holds a condition whose size cannot be measured.`);
      } else if (flat && p.length === 3) measure += facetArea(p).area;
      else if (!flat && p.length === 4) {
        const c = cross(sub(p[1]!, p[0]!), sub(p[2]!, p[0]!)), d = sub(p[3]!, p[0]!);
        measure += Math.abs(c[0] * d[0]! + c[1] * d[1]! + c[2] * d[2]!) / 6;
      } else throw new Error(`${path} holds an element whose size cannot be measured.`);
    }
    if (!measure) throw new Error(`${path} holds nothing to apply ${id} to.`);
    power += amount * measure;
    sources.push(`${id} on ${path}`);
  }
  if (!sources.length) throw new Error("The case applies no heat this check can total.");
  return { power, sources };
}

export interface LoadBalance {
  status: "balanced" | "unbalanced";
  applied: Vec3;
  reactions: Vec3;
  imbalancePercent: number;
  tolerancePercent: number;
}

export function balance(applied: Vec3, reactions: Vec3): LoadBalance {
  const residual = Math.hypot(...applied.map((v, k) => v + reactions[k]!));
  const scale = Math.max(Math.hypot(...applied), Math.hypot(...reactions), 1e-30);
  return { status: residual <= TOLERANCE * scale ? "balanced" : "unbalanced", applied, reactions, imbalancePercent: 100 * residual / scale, tolerancePercent: 100 * TOLERANCE };
}
