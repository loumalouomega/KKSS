import { describe, expect, it, vi } from "vitest";
vi.mock("electron", () => ({ dialog: {}, BrowserWindow: class {}, app: { getPath: () => "" } }));
vi.mock("../cad/src/runtimePackage", () => ({ importRuntimePackage: (name: string) => import(`../cad/node_modules/${name}`) }));
import type { EditOp, Vec3 } from "../cad/src/editOps";
import type { HostToWebview } from "../cad/src/protocol";
import type { FaceCurve, FaceOutline } from "../cad/src/sketchFromFace";
import { solveSketch } from "../cad/src/sketchSolver";
import { handleSketchHostMessage, type SketchHostDeps } from "../app/main/services/cadSketchHost";

const at = (x: number, y: number): Vec3 => [x, y, 5];
const corners = [at(0, 0), at(40, 0), at(40, 20), at(0, 20)];
/** A plate of 40 × 20 with a hole, as the kernel reads its top. */
const plate: FaceOutline = {
  face: "face-4", origin: at(0, 0), normal: [0, 0, 1],
  wires: [
    corners.map((start, i): FaceCurve => ({ edge: `edge-${i}`, kind: "line", start, end: corners[(i + 1) % 4] })),
    [{ edge: "edge-9", kind: "circle", center: at(12, 10), radius: 3, start: at(15, 10), end: at(15, 10), mid: at(9, 10) }],
  ],
};

function session(over: Partial<SketchHostDeps> = {}) {
  const doc = { ops: [] as EditOp[], variables: [], constraints: [], current: true };
  const said: string[] = [], posts: HostToWebview[] = [];
  const deps = {
    isOcct: true,
    edits: () => doc.ops, setEdits: (ops: EditOp[]) => { doc.ops = ops; },
    variables: () => doc.variables, setVariables: (v: never) => { doc.variables = v; },
    constraints: () => doc.constraints, setConstraints: (c: never) => { doc.constraints = c; },
    configState: () => ({ configurations: [], activeConfiguration: null }),
    writeEdits: async () => { said.push("saved"); },
    postEdits: () => said.push("edits"),
    loadModel: () => said.push("load"),
    postSketchState: (message?: string) => said.push(`panel: ${message}`),
    post: (m: HostToWebview) => { posts.push(m); said.push(m.type); },
    rememberReport: () => {}, clearReport: () => {},
    solveSketch, faceOutline: async () => plate, isCurrent: () => doc.current,
    ...over,
  } as unknown as SketchHostDeps;
  return { doc, said, posts, ask: () => handleSketchHostMessage(deps, { type: "sketchFromFaceRequest", face: "face-4", dimensions: true }) };
}

describe("From face in KKSS", () => {
  it("saves the curves with their constraints and dimensions, and selects them before the model is rebuilt", async () => {
    const { doc, said, posts, ask } = session();
    await ask();
    expect(doc.ops.map((o) => o.op)).toEqual(["addLine", "addLine", "addLine", "addLine", "addCircleProfile"]);
    expect(doc.constraints.length).toBeGreaterThan(8);
    expect(doc.variables.length).toBeGreaterThan(3);
    expect(said).toEqual(["saved", "sketchFromFaceResult", "edits", "load", "status"]);
    expect(posts).toMatchObject([{ ops: [0, 1, 2, 3, 4] }, { text: expect.stringMatching(/^Sketch from face-4: 5 curves in 2 loops \(1 inside\)/) }]);
  });

  it("changes nothing when the model was edited meanwhile, and says so", async () => {
    const s = session({ faceOutline: async () => { s.doc.ops = [{ op: "addSphere", center: [0, 0, 0], radius: 1 }]; return plate; } });
    await s.ask();
    expect(s.doc.ops).toHaveLength(1);
    expect(s.said).toEqual(["panel: The model changed meanwhile. Press From face again.", "status"]);
  });

  it("says nothing to a document that was closed meanwhile, and refuses a mesh", async () => {
    const s = session({ faceOutline: async () => { s.doc.current = false; return plate; } });
    await s.ask();
    expect([s.doc.ops, s.said]).toEqual([[], []]);
    const mesh = session({ isOcct: false });
    await mesh.ask();
    expect(mesh.said[0]).toBe("panel: Only a model of exact surfaces has flat faces to redraw.");
  });
});
