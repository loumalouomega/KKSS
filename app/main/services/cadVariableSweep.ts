import { evaluateVariables, resolveEditOps, type ParamVariable } from "../../../cad/src/editVariables";
import { probedModel, variableRangeOf, type RangePart, type VariableRange } from "../../../cad/src/variableRange";
import type { EditOp } from "../../../cad/src/editOps";
import type { FileRoute } from "../../../cad/src/fileRouter";
import type { HostToWebview, WebviewToHost } from "../../../cad/src/protocol";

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

/** Effects of the Variables-panel range search (`variableRangeRequest`). */
export interface VariableRangeDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  variables: () => ParamVariable[];
  tailOps: () => EditOp[];
  parts: () => RangePart[];
  loadBRep: (bytes: Uint8Array, format: string, ops: EditOp[]) => Promise<Parameters<typeof probedModel>[0]>;
}

/**
 * How far one variable can move before the model stops being the same kind of
 * model. Rebuilds in memory; nothing is persisted. Mirrors `provider.ts`.
 */
export async function runVariableRange(
  deps: VariableRangeDeps,
  args: { route: FileRoute | undefined; variable: string },
): Promise<{ current: number; lower: VariableRange["lower"]; upper: VariableRange["upper"] }> {
  if (!args.route || args.route.strategy !== "occt") throw new Error("Finding a variable's range needs a B-rep source.");
  const src = await deps.readOcctSource([]);
  const vars = deps.variables();
  const ops = deps.tailOps();
  const current = evaluateVariables(vars).values[args.variable];
  if (!Number.isFinite(current)) throw new Error(`Unknown variable '${args.variable}'.`);
  const { lower, upper } = await variableRangeOf(current, deps.parts(), async (value) => {
    const overridden = vars.map((v) => (v.name === args.variable ? { ...v, expr: String(value) } : v));
    const resolved = resolveEditOps(ops, evaluateVariables(overridden).values);
    return probedModel(await deps.loadBRep(src.bytes, src.format, resolved.ops), resolved.issues);
  });
  return { current, lower, upper };
}

/** Both Variables-panel requests: the sweep and the range search. */
export async function answerVariablesRequest(
  msg: Extract<WebviewToHost, { type: "variableSweepRequest" | "variableRangeRequest" }>,
  deps: Omit<VariableSweepDeps, "isCancelled"> & VariableRangeDeps & {
    route: FileRoute | undefined;
    cancelled: Set<string>;
    post: (message: HostToWebview) => void;
  },
): Promise<void> {
  const { requestId } = msg;
  if (msg.type === "variableRangeRequest") {
    try {
      const range = await runVariableRange(deps, { route: deps.route, variable: msg.variable });
      deps.post({ type: "variableRangeResult", requestId, ...range });
    } catch (err) {
      deps.post({ type: "variableRangeError", requestId, message: (err as Error).message });
    }
    return;
  }
  try {
    const result = await runVariableSweep(
      { ...deps, isCancelled: () => deps.cancelled.has(requestId) },
      { route: deps.route, points: msg.points },
    );
    deps.post({ type: "variableSweepResult", requestId, axisName: msg.axisName, ...result });
  } catch (err) {
    deps.post({ type: "variableSweepError", requestId, message: (err as Error).message });
  } finally {
    deps.cancelled.delete(requestId);
  }
}
