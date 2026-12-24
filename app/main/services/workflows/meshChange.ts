/**
 * "Check this run": how much each saved quantity changed between meshes, from
 * earlier runs of the same study with the same case settings. Pure. A quantity
 * a run did not save stays missing, and nothing is solved.
 */
import type { Quantity } from "./contracts";
import { richardson } from "./refinement";

export interface MeshLevel { runId: string; meshRevision: string; elements: number; quantities: readonly Quantity[] }

export interface MeshChangeRow {
  quantity: string;
  levels: { runId: string; elements: number; value: number }[];
  /** Change of the finest value from the next coarser one. */
  changePercent: number | null;
  extrapolated?: number;
  uncertaintyPercent?: number;
}

export type MeshChange =
  | { id: "mesh-change"; status: "compared"; rows: MeshChangeRow[]; note: string }
  | { id: "mesh-change"; status: "could-not-check"; reason: string };

const name = (q: Quantity) => `${q.reduction} ${q.field} ${q.component} on ${q.region} (t=${q.time}, ${q.unit})`;

/** `levels` holds the checked run first, then the other comparable runs, newest first. */
export function meshChange(levels: readonly MeshLevel[], dimension: number): MeshChange {
  const skipped = (reason: string): MeshChange => ({ id: "mesh-change", status: "could-not-check", reason });
  // One run per mesh, coarsest first.
  const meshes = [...new Map([...levels].reverse().map(l => [l.meshRevision, l])).values()].sort((a, b) => a.elements - b.elements);
  if (meshes.length < 2) return skipped("No other run of this study used a different mesh with the same settings.");
  const rows: MeshChangeRow[] = [];
  for (const key of new Set(levels[0]!.quantities.map(name))) {
    const found = meshes.flatMap(m => {
      const value = m.quantities.find(q => name(q) === key)?.value;
      return typeof value === "number" && Number.isFinite(value) ? [{ runId: m.runId, elements: m.elements, value }] : [];
    });
    if (found.length < 2) continue;
    const [fine, coarse] = [found.at(-1)!, found.at(-2)!];
    const row: MeshChangeRow = { quantity: key, levels: found, changePercent: fine.value === 0 ? null : 100 * (fine.value - coarse.value) / Math.abs(fine.value) };
    if (found.length >= 3) {
      const three = found.slice(-3).reverse();
      const estimate = richardson(three.map(l => l.elements ** (-1 / dimension)), three.map(l => l.value));
      if (estimate) {
        row.extrapolated = estimate.extrapolatedValue;
        if (estimate.gciPercent !== null) row.uncertaintyPercent = estimate.gciPercent;
      }
    }
    rows.push(row);
  }
  if (!rows.length) return skipped("The runs saved no quantity in common. Evaluate the same quantity on each run first.");
  return { id: "mesh-change", status: "compared", rows, note: "Element size is taken from the element count, which assumes the meshes were refined evenly over the same geometry. A small change does not show the result is correct." };
}
