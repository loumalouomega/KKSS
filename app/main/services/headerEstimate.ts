/**
 * Header-count pre-open estimate (roadmap item 34): for mesh formats whose
 * header declares point/cell counts, estimate the renderer's memory before
 * opening, so a dense binary file that is small on disk (compressed VTU,
 * a big Gmsh mesh) can still warn. Pure: the caller reads a head of the
 * file and shows the dialog. Anything unparseable returns null and never
 * blocks an open — the estimate is a heuristic guard, not a gate.
 *
 * Byte model (stated, deliberately coarse): ~96 bytes per point (positions
 * plus the usual nodal field arrays) and ~64 bytes per cell (connectivity,
 * offsets, types, cell data). The budget is a quarter of machine memory,
 * capped at 2 GiB — the order at which a single renderer gets into trouble.
 */

export interface HeaderCounts {
  points: number;
  cells: number;
}

const LEGACY_VTK = new Set(["vtk"]);
const XML_VTK = new Set(["vtu", "vtp", "vtr", "vts", "vtm"]);

function sumMatches(head: string, pattern: RegExp): number {
  let total = 0;
  for (const m of head.matchAll(pattern)) total += Number(m[1]);
  return total;
}

/** Gmsh $Nodes/$Elements section counts: 2.2 puts the count alone on the
 *  next line; 4.1 puts `numEntityTypes numNodes min max` there. */
function gmshSectionCount(head: string, section: string, version41: boolean): number | null {
  const at = head.indexOf(`$${section}`);
  if (at < 0) return null;
  const line = head.slice(at + section.length + 1).split(/\r?\n/).find((l) => l.trim().length > 0);
  if (!line) return null;
  const tokens = line.trim().split(/\s+/).map(Number);
  const value = version41 ? tokens[1] : tokens[0];
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/** Point/cell counts declared in a file head, or null when the format (or
 *  the head) does not declare parseable counts. `ext` is the router's
 *  longest-suffix extension, lower-case, without the dot. */
export function parseHeaderCounts(head: string, ext: string): HeaderCounts | null {
  if (LEGACY_VTK.has(ext)) {
    const points = /POINTS\s+(\d+)\s+\w+/.exec(head)?.[1];
    const cells = /CELLS\s+(\d+)\s+\d+/.exec(head)?.[1];
    if (points === undefined || cells === undefined) return null;
    return { points: Number(points), cells: Number(cells) };
  }
  if (XML_VTK.has(ext)) {
    const points = sumMatches(head, /NumberOfPoints="(\d+)"/g);
    const cells = sumMatches(head, /NumberOfCells="(\d+)"/g);
    return points > 0 && cells > 0 ? { points, cells } : null;
  }
  if (ext === "msh") {
    const version41 = /\$MeshFormat\s*\r?\n4\.1/.test(head);
    const points = gmshSectionCount(head, "Nodes", version41);
    const cells = gmshSectionCount(head, "Elements", version41);
    return points !== null && cells !== null && points > 0 ? { points, cells } : null;
  }
  return null;
}

/** Rough in-renderer bytes for the declared counts (see the module note). */
export function estimateHeaderBytes(counts: HeaderCounts): number {
  return counts.points * 96 + counts.cells * 64;
}

/** Prompt threshold: a quarter of machine memory, capped at 2 GiB. An
 *  unmeasurable total falls back to the cap. */
export function headerBudgetBytes(totalMemBytes: number): number {
  const cap = 2 * 1024 * 1024 * 1024;
  if (!Number.isFinite(totalMemBytes) || totalMemBytes <= 0) return cap;
  return Math.min(cap, Math.floor(totalMemBytes / 4));
}
