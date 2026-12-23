import { evaluateVariables, resolveEditOps, type ParamVariable } from "../../../cad/src/editVariables";
import type { EditOp } from "../../../cad/src/editOps";
import type { FileRoute } from "../../../cad/src/fileRouter";

/** Effects of the Variables-panel sweep (cad 4.9.x `variableSweepRequest`), injected so the loop is testable. */
export interface VariableSweepDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  variables: () => ParamVariable[];
  tailOps: () => EditOp[];
  computeVolume: (bytes: Uint8Array, format: string, ops: EditOp[]) => Promise<number | null>;
  isCancelled: () => boolean;
}

export interface VariableSweepRow {
  index: number;
  overrides: Record<string, number>;
  volume?: number | null;
  mass?: number | null;
  bbox?: { x: number; y: number; z: number } | null;
  error?: string;
}

/** cad's provider caps a sweep at 32 evaluation points. */
export const MAX_SWEEP_POINTS = 32;

/**
 * One parse, then each point replays the unbaked tail with the overridden
 * variables and reports the solid's volume. Nothing is persisted. A failing
 * point is an error row, never an aborted sweep; cancellation keeps the rows
 * already computed. Mirrors `provider.ts`'s handler message for message.
 */
export async function runVariableSweep(
  deps: VariableSweepDeps,
  args: { route: FileRoute | undefined; points: ReadonlyArray<{ index: number; overrides: Record<string, number> }> },
): Promise<{ cancelled: boolean; rows: VariableSweepRow[] }> {
  if (!args.route || args.route.strategy !== "occt") throw new Error("Parametric variable sweeps require a B-rep source.");
  const src = await deps.readOcctSource([]);
  const baseVars = deps.variables();
  const baseOps = deps.tailOps();
  const rows: VariableSweepRow[] = [];
  let cancelled = false;
  for (const pt of args.points.slice(0, MAX_SWEEP_POINTS)) {
    if (deps.isCancelled()) {
      cancelled = true;
      break;
    }
    const row: VariableSweepRow = { index: pt.index, overrides: pt.overrides };
    try {
      const overridden = baseVars.map((v) =>
        Object.prototype.hasOwnProperty.call(pt.overrides, v.name) ? { ...v, expr: String(pt.overrides[v.name]) } : v
      );
      const { values } = evaluateVariables(overridden);
      row.volume = await deps.computeVolume(src.bytes, src.format, resolveEditOps(baseOps, values).ops);
      row.bbox = null;
    } catch (err) {
      row.error = (err as Error).message;
    }
    rows.push(row);
  }
  return { cancelled, rows };
}
