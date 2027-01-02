/**
 * CAD sketch-panel host handlers (cad 4.5–4.7), extracted from cadHost.ts so
 * the provider port stays under the module-size ceiling. Ported message for
 * message from cad/src/provider.ts:
 *   sketchSolveRequest      PlaneGCS solve with evaluated document variables
 *                           and optional drag; a clean solve writes numbers back.
 *   sketchCreateRequest     click-to-place ops + inferred constraints, solve,
 *                           persist together and replay.
 *   sketchFromFaceRequest   a flat face as curves, constraints and variables,
 *                           persisted together.
 *   sketchUseEdgeRequest    model edges as guide curves that follow the model.
 *   sketchUnderlayRequest   session-only reference-image picker payload.
 *   sketchDimensionRequest  document variable + expr-bound driving constraint,
 *                           persisted with the solved ops only on a clean solve.
 *   sketchTrimExtendRequest trim/extend one line/arc against cutter curves.
 * Every source, sidecar and replay effect is injected; cadHost owns the
 * session fields, epoch and sidecar IO.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { showOpenDialog } from "./dialogs";
import type { ConstructionPlane, HostToWebview, WebviewToHost } from "../../../cad/src/protocol";
import { planeOfSketch } from "../../../cad/src/edgeReference";
import type { EditOp, Vec3 } from "../../../cad/src/editOps";
import { evaluateVariables, type ParamVariable } from "../../../cad/src/editVariables";
import { effectiveVariables, type ConfigurationState } from "../../../cad/src/configurations";
import { describeSketchConstraint, MAX_SKETCH_CONSTRAINTS, type SketchConstraint } from "../../../cad/src/sketchConstraints";
import { createSketchEntities, validateSketchCreateRequest } from "../../../cad/src/sketchCreate";
import type { FaceOutline } from "../../../cad/src/sketchFromFace";
import { addReferences, describeFaceSketch, planFaceSketch, type FaceCurve } from "../../../cad/src/sketchFromFace";
import { prepareSketchDimension } from "../../../cad/src/sketchDimension";
import { trimSketchOp, extendSketchOp } from "../../../cad/src/sketchTrimExtend";
import { withValues } from "../../../cad/src/sketchFollow";
import type { SketchSolveResult } from "../../../cad/src/sketchSolver";
import { runSketchSolve } from "./cadPanels";

export type SketchHostMessage = Extract<
  WebviewToHost,
  {
    type:
      | "sketchSolveRequest"
      | "sketchCreateRequest"
      | "sketchFromFaceRequest"
      | "sketchUseEdgeRequest"
      | "sketchUnderlayRequest"
      | "sketchDimensionRequest"
      | "sketchTrimExtendRequest";
  }
>;

export interface SketchHostDeps {
  isOcct: boolean;
  edits: () => EditOp[];
  setEdits: (ops: EditOp[]) => void;
  variables: () => ParamVariable[];
  setVariables: (variables: ParamVariable[]) => void;
  constraints: () => SketchConstraint[];
  setConstraints: (constraints: SketchConstraint[]) => void;
  configState: () => ConfigurationState;
  writeEdits: (ops: EditOp[], variables: ParamVariable[], constraints: SketchConstraint[]) => Promise<void>;
  postEdits: () => void;
  /** With `previousOps` the stored ids follow from that list. */
  loadModel: (previousOps?: EditOp[]) => void;
  postSketchState: (message?: string) => void;
  post: (message: HostToWebview) => void;
  rememberReport: (result: SketchSolveResult) => void;
  clearReport: () => void;
  solveSketch: (input: {
    ops: readonly EditOp[];
    constraints: readonly SketchConstraint[];
    values?: Record<string, number>;
    drag?: Extract<SketchHostMessage, { type: "sketchSolveRequest" }>["drag"];
  }) => Promise<SketchSolveResult>;
  /** The edges of a flat face of the model as shown. */
  faceOutline: (face: string) => Promise<FaceOutline>;
  /** These edges of the model before the sketch at the end of the list, and the mark of that model. */
  edgesForReference: (edges: string[]) => Promise<{ curves: FaceCurve[]; of: string }>;
  planes: () => ConstructionPlane[];
  isCurrent: () => boolean;
}

/** Handle one sketch-panel request; returns false for any other message type. */
export async function handleSketchHostMessage(deps: SketchHostDeps, msg: SketchHostMessage): Promise<boolean> {
  if (msg.type === "sketchSolveRequest") {
    const epochCurrent = deps.isCurrent();
    const isCurrent = () => epochCurrent && deps.isCurrent();
    try {
      const { values: sketchValues } = evaluateVariables(effectiveVariables(deps.variables(), deps.configState()).variables);
      const constraints = deps.constraints();
      await runSketchSolve({
        solveSketch: () => deps.solveSketch({
          ops: deps.edits(),
          constraints,
          values: sketchValues,
          ...(msg.drag ? { drag: msg.drag } : {}),
        }),
        rememberReport: (result) => deps.rememberReport(result),
        persistCleanSolve: async (result) => {
          const previous = deps.edits(), solved = withValues(constraints, sketchValues);
          deps.setEdits(result.ops);
          deps.setConstraints(solved);
          await deps.writeEdits(result.ops, deps.variables(), solved);
          deps.postEdits();
          if (deps.isOcct) deps.loadModel(previous);
        },
        describeConstraint: (index) => describeSketchConstraint(constraints[index]),
        isCurrent,
        postSketchState: (message) => deps.postSketchState(message),
        post: (message) => deps.post(message),
      });
    } catch (err) {
      if (isCurrent()) deps.postSketchState(`Solve failed: ${(err as Error).message}`);
    }
    return true;
  }

  if (msg.type === "sketchCreateRequest") {
    try {
      if (!deps.isOcct) {
        deps.postSketchState("Click-to-place sketch creation is B-rep only.");
        return true;
      }
      const request = validateSketchCreateRequest(msg.request);
      if (!request) {
        deps.postSketchState("Sketch creation request was malformed.");
        return true;
      }
      const created = createSketchEntities(deps.edits(), deps.constraints(), request);
      if (!created.ok) {
        deps.postSketchState(`Sketch creation refused — ${created.reason}`);
        deps.post({ type: "status", text: `Sketch creation refused — ${created.reason}` });
        return true;
      }
      const { values: sketchValues } = evaluateVariables(effectiveVariables(deps.variables(), deps.configState()).variables);
      let nextOps = created.ops;
      let solvedClean = false;
      let solveReason = "";
      try {
        const solved = await deps.solveSketch({ ops: created.ops, constraints: created.constraints, values: sketchValues });
        deps.rememberReport(solved);
        solvedClean = solved.supported && (solved.report.status === 0 || solved.report.status === 1) && solved.report.conflicts.length === 0;
        if (solvedClean) nextOps = solved.ops;
        else solveReason = solved.reason ?? (solved.report.conflicts.length > 0 ? "conflicting constraint(s)" : "solver did not converge");
      } catch (err) {
        solveReason = (err as Error).message;
      }
      deps.setEdits(nextOps);
      deps.setConstraints(created.constraints);
      await deps.writeEdits(nextOps, deps.variables(), created.constraints);
      deps.postEdits();
      if (deps.isOcct) deps.loadModel();
      const inferredText = created.inferred.length > 0 ? `; inferred ${created.inferred.join(", ")}` : "";
      deps.post({
        type: "status",
        text: `Added ${created.addedOps} sketch op(s)${inferredText}${solvedClean ? " — solved" : ` — constraints saved (${solveReason || "not solved"})`}.`,
      });
    } catch (err) {
      deps.postSketchState(`Sketch creation failed: ${(err as Error).message}`);
      deps.post({ type: "status", text: `Sketch creation failed: ${(err as Error).message}` });
    }
    return true;
  }

  if (msg.type === "sketchFromFaceRequest") {
    try {
      if (!deps.isOcct) throw new Error("Only a model of exact surfaces has flat faces to redraw.");
      const before = deps.edits();
      const outline = await deps.faceOutline(msg.face);
      const plan = await planFaceSketch({ ops: before, constraints: deps.constraints(), variables: deps.variables() }, outline, { dimensions: msg.dimensions === true }, (input) => deps.solveSketch(input));
      if (!deps.isCurrent()) return true;
      if (deps.edits() !== before) throw new Error("The model changed meanwhile. Press From face again.");
      deps.setEdits(plan.ops);
      deps.setVariables(plan.variables);
      deps.setConstraints(plan.constraints);
      deps.clearReport();
      await deps.writeEdits(plan.ops, plan.variables, plan.constraints);
      // Before the geometry: the webview selects these curves once they are there.
      deps.post({ type: "sketchFromFaceResult", ops: plan.loops.flatMap((l) => l.ops) });
      deps.postEdits();
      deps.loadModel();
      deps.post({ type: "status", text: `Sketch from ${msg.face}: ${describeFaceSketch(plan)}.` });
    } catch (err) {
      if (!deps.isCurrent()) return true;
      deps.postSketchState((err as Error).message);
      deps.post({ type: "status", text: (err as Error).message });
    }
    return true;
  }

  if (msg.type === "sketchUseEdgeRequest") {
    try {
      if (!deps.isOcct) throw new Error("Only a model of exact surfaces has edges that a sketch can follow.");
      const before = deps.edits(), picked = deps.planes().find((p) => p.id === msg.planeId);
      const plane = picked ? { origin: picked.point as Vec3, normal: picked.normal as Vec3 } : planeOfSketch(before) ?? { origin: [0, 0, 0] as Vec3, normal: [0, 0, 1] as Vec3 };
      const found = await deps.edgesForReference(msg.edges.slice(0, 200).map(String));
      if (!deps.isCurrent()) return true;
      if (deps.edits() !== before) throw new Error("The model changed meanwhile. Press Use edge again.");
      const plan = addReferences(before, found.curves, plane, found.of);
      if (plan.added > 0) {
        deps.setEdits(plan.ops);
        await deps.writeEdits(plan.ops, deps.variables(), deps.constraints());
        deps.post({ type: "sketchFromFaceResult", ops: plan.references.map((r) => r.op) });
        deps.postEdits();
        deps.loadModel();
      } else deps.postSketchState(plan.refused.join(". ") || undefined);
      const used = plan.references.map((r) => r.edge).join(", ");
      deps.post({ type: "status", text: [...(used ? [plan.added > 0 ? `The sketch follows ${used}.` : `The sketch has ${used} already.`] : []), ...plan.refused.map((r) => `${r}.`)].join(" ") });
    } catch (err) {
      if (!deps.isCurrent()) return true;
      deps.postSketchState((err as Error).message);
      deps.post({ type: "status", text: (err as Error).message });
    }
    return true;
  }

  if (msg.type === "sketchUnderlayRequest") {
    try {
      const picked = await showOpenDialog({
        canSelectMany: false,
        openLabel: "Choose image",
        title: "Choose a reference image for the sketch underlay",
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "svg"] }],
      });
      if (!picked || picked.length === 0) {
        deps.post({ type: "sketchUnderlayError", requestId: msg.requestId, message: "No reference image chosen." });
        return true;
      }
      const pickedPath = picked[0];
      const ext = path.extname(pickedPath).slice(1).toLowerCase();
      const mime =
        ext === "png" ? "image/png"
        : ext === "jpg" || ext === "jpeg" ? "image/jpeg"
        : ext === "webp" ? "image/webp"
        : ext === "svg" ? "image/svg+xml"
        : "";
      if (!mime) {
        deps.post({ type: "sketchUnderlayError", requestId: msg.requestId, message: `Unsupported reference image type .${ext || "?"} — use PNG, JPEG, WebP or SVG.` });
        return true;
      }
      const bytes = await fs.readFile(pickedPath);
      if (bytes.byteLength > 10 * 1024 * 1024) {
        deps.post({ type: "sketchUnderlayError", requestId: msg.requestId, message: `Reference image is ${(bytes.byteLength / (1024 * 1024)).toFixed(1)} MB; the cap is 10 MB.` });
        return true;
      }
      deps.post({
        type: "sketchUnderlayResult",
        requestId: msg.requestId,
        name: path.basename(pickedPath),
        mime,
        dataBase64: Buffer.from(bytes).toString("base64"),
      });
    } catch (err) {
      deps.post({ type: "sketchUnderlayError", requestId: msg.requestId, message: (err as Error).message });
    }
    return true;
  }

  if (msg.type === "sketchDimensionRequest") {
    try {
      const prepared = prepareSketchDimension(msg.request, deps.variables());
      if (!prepared.ok) {
        deps.postSketchState(`Dimension refused — ${prepared.reason}`);
        deps.post({ type: "status", text: `Sketch dimension refused — ${prepared.reason}` });
        return true;
      }
      const currentConstraints = deps.constraints();
      if (currentConstraints.length >= MAX_SKETCH_CONSTRAINTS) {
        deps.postSketchState(`Dimension refused — the sketch already has the maximum ${MAX_SKETCH_CONSTRAINTS} constraints.`);
        return true;
      }
      const nextConstraints = [...currentConstraints, prepared.constraint];
      const result = await deps.solveSketch({ ops: deps.edits(), constraints: nextConstraints, values: prepared.values });
      deps.rememberReport(result);
      const newIndex = nextConstraints.length - 1;
      const clean =
        result.supported &&
        (result.report.status === 0 || result.report.status === 1) &&
        result.report.conflicts.length === 0 &&
        !result.skipped.some((s) => s.index === newIndex);
      if (clean) {
        const previous = deps.edits();
        deps.setEdits(result.ops);
        deps.setVariables(prepared.variables);
        deps.setConstraints(nextConstraints);
        await deps.writeEdits(result.ops, prepared.variables, nextConstraints);
        deps.postEdits();
        if (deps.isOcct) deps.loadModel(previous);
        deps.post({
          type: "status",
          text: `Sketch dimension ${prepared.variableName} = ${prepared.numericValue} — ${result.report.fullyConstrained ? "fully constrained" : "under-constrained"}; variable + constraint saved.`,
        });
      } else {
        deps.postSketchState(
          result.report.conflicts.length > 0
            ? `Dimension conflicted — conflicting constraint(s): ${result.report.conflicts.map((i) => `${i} (${describeSketchConstraint(nextConstraints[i])})`).join(", ")}. Nothing was saved.`
            : `Dimension could not be solved${result.reason ? ` — ${result.reason}` : ""}. Nothing was saved.`
        );
        deps.post({ type: "status", text: `Sketch dimension NOT applied — nothing was saved.` });
      }
    } catch (err) {
      deps.postSketchState(`Dimension failed: ${(err as Error).message}`);
    }
    return true;
  }

  if (msg.type === "sketchTrimExtendRequest") {
    try {
      const result = msg.action === "trim"
        ? trimSketchOp(deps.edits(), msg.targetOp, msg.cutterOps, undefined, msg.end)
        : extendSketchOp(deps.edits(), msg.targetOp, msg.cutterOps, { end: msg.end });
      if (!result.ok) {
        deps.postSketchState(result.reason);
        deps.post({ type: "status", text: `Sketch ${msg.action} refused — ${result.reason}` });
      } else {
        // The constraints of an undone op go: the new list has no redo.
        const previous = deps.edits();
        deps.setConstraints(deps.constraints());
        deps.setEdits(result.ops);
        deps.clearReport();
        await deps.writeEdits(result.ops, deps.variables(), deps.constraints());
        deps.postEdits();
        if (deps.isOcct) deps.loadModel(previous);
        deps.post({ type: "status", text: result.message });
      }
    } catch (err) {
      deps.postSketchState(`Trim/extend failed: ${(err as Error).message}`);
    }
    return true;
  }

  return false;
}
