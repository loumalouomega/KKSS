/**
 * Live sketches of one open document, as cad's provider.ts wires them: cad's
 * `LiveSketches` over KKSS's kernel worker and edits sidecar. A sketch is solved
 * again when a variable or a model edge that it uses has changed.
 */
import * as fs from "node:fs/promises";
import { applySuppression, effectiveVariables, findConfiguration } from "../../../cad/src/configurations";
import type { LocatedReference } from "../../../cad/src/edgeReferenceHost";
import type { EditOp } from "../../../cad/src/editOps";
import { replayTail } from "../../../cad/src/editsSidecar";
import { evaluateVariables, type ParamVariable } from "../../../cad/src/editVariables";
import { resolvePlaneRefs } from "../../../cad/src/planeRefs";
import type { SketchConstraint } from "../../../cad/src/sketchConstraints";
import { LiveSketches, type LiveSketchDeps } from "../../../cad/src/sketchHost";
import type { OcctSourceFormat } from "./cadConfigState";
import type { DocumentRulesDeps } from "./cadDesignRules";

export interface DocumentSketchesDeps extends Pick<DocumentRulesDeps, "brep" | "state" | "read" | "post">, Pick<LiveSketchDeps, "rebind"> {
  path: string;
  constraints: () => SketchConstraint[];
  kernel: {
    solveSketch: LiveSketchDeps["solve"];
    locateEdgeReferences: (runtimePath: string, bytes: Uint8Array, format: OcctSourceFormat, ops: EditOp[]) => Promise<LocatedReference[]>;
  };
  runtimePath: string;
  /** Takes the solved sketches into the document. `seen` counts the changes of the window so far. */
  store: (ops: EditOp[], constraints: SketchConstraint[], seen: number) => void;
  /** Posts the Sketch panel's state, which names what could not follow. */
  postState: () => void;
}

export function documentSketches(deps: DocumentSketchesDeps): LiveSketches {
  const sketches: LiveSketches = new LiveSketches({
    state: () => {
      const now = deps.state();
      return { ops: now.ops, constraints: deps.constraints(), values: evaluateVariables(effectiveVariables(now.variables, now.config).variables).values, bakedThrough: now.bakedThrough };
    },
    replayed: (ops) => {
      const now = deps.state();
      return resolvePlaneRefs(replayTail(applySuppression(ops, findConfiguration(now.config, now.config.activeConfiguration)), now.bakedThrough), now.planes).ops;
    },
    solve: (input) => deps.kernel.solveSketch(input),
    locate: deps.brep ? async (ops) => {
      const src = await deps.read();
      return deps.kernel.locateEdgeReferences(deps.runtimePath, src.bytes, src.format as OcctSourceFormat, ops);
    } : undefined,
    stamp: async () => {
      const file = await fs.stat(deps.path);
      return `${file.mtimeMs} ${file.size} `;
    },
    store: (ops, constraints) => deps.store(ops, constraints, sketches.changes),
    rebind: deps.rebind,
    report: (lines) => {
      deps.postState();
      if (lines.length > 0) deps.post({ type: "status", text: lines.join(" ") });
    },
  });
  return sketches;
}

/** What the kernel replays when some variables have other values: the sketches have followed. Throws where one cannot. */
export async function replayedWith(sketches: LiveSketches, variables: ParamVariable[], overrides: Record<string, number>): Promise<{ ops: EditOp[]; issues: string[] }> {
  return sketches.replayedFor(evaluateVariables(variables.map((v) => (Object.prototype.hasOwnProperty.call(overrides, v.name) ? { ...v, expr: String(overrides[v.name]) } : v))).values);
}
