import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { handleSketchHostMessage, type SketchHostDeps } from "../app/main/services/cadSketchHost";
import { remapSketchConstraints, sameIndices, type SketchConstraint } from "../cad/src/sketchConstraints";
import type { EditOp } from "../cad/src/editOps";

const line = (y: number): EditOp => ({ op: "addLine", start: [0, y, 0], end: [10, y, 0] }) as EditOp;
const fixed = (op: number): SketchConstraint => ({ kind: "fixed", at: { op, at: "start" } });

/** The host as cadHost.ts sets it up: an undone edit is gone from the ops, and its constraint is still kept for redo. */
function host(ops: EditOp[], kept: SketchConstraint[]) {
  const written: SketchConstraint[][] = [];
  const solved: SketchConstraint[][] = [];
  const state = { ops, kept };
  const deps = {
    isOcct: false,
    edits: () => state.ops, setEdits: (next: EditOp[]) => { state.ops = next; },
    variables: () => [], setVariables: () => {},
    constraints: () => remapSketchConstraints(state.kept, sameIndices(state.ops.length)),
    setConstraints: (next: SketchConstraint[]) => { state.kept = next; },
    configState: () => ({ configurations: [], activeConfiguration: null }),
    writeEdits: async (_ops: EditOp[], _variables: unknown, constraints: SketchConstraint[]) => { written.push(constraints); },
    postEdits: () => {}, loadModel: () => {}, postSketchState: () => {}, post: () => {}, rememberReport: () => {}, clearReport: () => {},
    solveSketch: async (input: { ops: readonly EditOp[]; constraints: readonly SketchConstraint[] }) => {
      solved.push([...input.constraints]);
      return { supported: true, ops: [...input.ops], report: { status: 0, conflicts: [], redundant: [] }, skipped: [] };
    },
    isCurrent: () => true,
  } as unknown as SketchHostDeps;
  return { deps, state, written, solved };
}

describe("sketch constraints of an undone edit", () => {
  it("are neither solved nor written, and do not take hold of the next edit", async () => {
    const h = host([line(0)], [fixed(0), fixed(1)]);
    await handleSketchHostMessage(h.deps, { type: "sketchSolveRequest" });
    expect(h.solved).toEqual([[fixed(0)]]);
    expect(h.written).toEqual([[fixed(0)]]);
    expect(h.state.kept).toEqual([fixed(0)]);
  });

  it("follow their curves when the history moves or drops an edit", () => {
    // Deleting the first of three lines: the constraint on it goes, the one on the third follows.
    expect(remapSketchConstraints([fixed(0), fixed(2)], [-1, 0, 1])).toEqual([fixed(1)]);
    const source = readFileSync(new URL("../app/main/cadHost.ts", import.meta.url), "utf8");
    expect(source).toContain("remapSketchConstraints(this.currentSketchConstraints, msg.indexMap)");
    // Only the field itself, its reader, the remap and assignments may name the raw list.
    const raw = source.split("\n").filter((l) => /this\.currentSketchConstraints(?! =)/.test(l));
    expect(raw).toHaveLength(2);
  });
});
