/**
 * What a SubModelPart holds, before a load or support is put on it.
 *
 * Pure. "Direct" is what the part lists itself; "total" adds every child, each
 * entity counted once. A face load needs conditions, so a node-only part is
 * refused for it with the reason.
 */
import type { MdpaGeometry } from "./preflight";

export interface EntityCounts { nodes: number; elements: number; conditions: number }
export interface RegionSummary {
  path: string;
  direct: EntityCounts;
  total: EntityCounts;
  children: string[];
  /** Elements in one child and conditions in another, or both kinds here. */
  mixed: boolean;
  faceLoad: { eligible: boolean; reason: string };
  nodalLoad: { eligible: boolean; reason: string };
}

export function summarizeRegion(geometry: MdpaGeometry, path: string): RegionSummary {
  const own = geometry.regions.get(path);
  if (!own) throw new Error(`The mesh has no SubModelPart "${path}". Parts: ${[...geometry.regions.keys()].slice(0, 20).join(", ") || "none"}.`);
  const nodes = new Set<number>(), elements = new Set<number>(), conditions = new Set<number>();
  const children: string[] = [];
  for (const [name, region] of geometry.regions) {
    if (name !== path && !name.startsWith(`${path}/`)) continue;
    if (name !== path && !name.slice(path.length + 1).includes("/")) children.push(name);
    for (const id of region.nodes) nodes.add(id);
    for (const id of region.elements) elements.add(id);
    for (const id of region.conditions) conditions.add(id);
  }
  const total = { nodes: nodes.size, elements: elements.size, conditions: conditions.size };
  return {
    path,
    direct: { nodes: own.nodes.size, elements: own.elements.size, conditions: own.conditions.size },
    total, children,
    mixed: total.elements > 0 && total.conditions > 0,
    faceLoad: total.conditions > 0
      ? { eligible: true, reason: `A pressure or traction acts on its ${total.conditions} condition(s).` }
      : { eligible: false, reason: total.nodes > 0
        ? "It holds nodes but no conditions, so there is no face to integrate a pressure or traction over. Pick a surface part, or use a nodal load."
        : "It is empty." },
    nodalLoad: total.nodes > 0
      ? { eligible: true, reason: `A nodal load or support acts on its ${total.nodes} node(s).` }
      : { eligible: false, reason: "It lists no nodes." },
  };
}
