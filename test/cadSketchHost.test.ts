import * as os from "node:os";
import { describe, expect, it, vi } from "vitest";
vi.mock("electron", () => ({ dialog: {}, BrowserWindow: class {}, app: { getPath: () => "" } }));
vi.mock("../cad/src/runtimePackage", () => ({ importRuntimePackage: (name: string) => import(`../cad/node_modules/${name}`) }));
import type { EditOp, Vec3 } from "../cad/src/editOps";
import type { HostToWebview, WebviewToHost } from "../cad/src/protocol";
import type { FaceCurve, FaceOutline } from "../cad/src/sketchFromFace";
import { solveSketch } from "../cad/src/sketchSolver";
import { documentSketches, replayedWith, type DocumentSketchesDeps } from "../app/main/services/cadLiveSketches";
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
    rememberReport: () => {}, clearReport: () => {}, planes: () => [{ id: "plane-1", name: "Low", point: [0, 0, 2], normal: [0, 0, 1] }],
    edgesForReference: async () => ({ curves: [plate.wires[0]![1]!, { edge: "edge-7", kind: "line", start: at(0, 0), end: [0, 0, 0] }], of: "m" }),
    solveSketch, faceOutline: async () => plate, isCurrent: () => doc.current,
    ...over,
  } as unknown as SketchHostDeps;
  const send = (m: WebviewToHost) => handleSketchHostMessage(deps, m as never);
  return { doc, said, posts, send, ask: () => send({ type: "sketchFromFaceRequest", face: "face-4", dimensions: true }) };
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

describe("Use edge in KKSS", () => {
  it("draws an edge into the plane that was picked, and names one that stands upright on it", async () => {
    const { doc, said, posts, send } = session();
    await send({ type: "sketchUseEdgeRequest", edges: ["edge-1", "edge-7"], planeId: "plane-1" });
    expect(doc.ops).toMatchObject([{ op: "addLine", start: [40, 0, 2], end: [40, 20, 2], guide: true, edgeRef: { edge: "edge-1", origin: [0, 0, 2], of: "m" } }]);
    expect(said).toEqual(["saved", "sketchFromFaceResult", "edits", "load", "status"]);
    expect(posts.at(-1)).toMatchObject({ text: "The sketch follows edge-1. edge-7 stands upright on the sketch plane, where it is only a point." });
    // Without a plane it is that of the sketch, which has the edge already.
    await send({ type: "sketchUseEdgeRequest", edges: ["edge-1"] });
    expect([doc.ops.length, said.slice(5).filter((x) => x === "saved")]).toEqual([1, []]);
    expect(posts.at(-1)).toMatchObject({ text: expect.stringMatching(/^The sketch has edge-1 already\./) });
  });
});

describe("live sketches in KKSS", () => {
  const edgeRef = { edge: "edge-1", origin: at(0, 0), normal: [0, 0, 1], at: [at(40, 0), at(40, 20)], of: "m" };
  const ops = [
    { op: "addBox", center: [20, 10, 2.5], size: [40, 20, 5], exprs: { "size[0]": "L", "center[0]": "L/2" } },
    { op: "addLine", start: at(40, 0), end: at(40, 20), guide: true, edgeRef },
    { op: "addCircleProfile", center: at(30, 10), normal: [0, 0, 1], radius: 3 },
  ] as EditOp[];
  const open = (L: number, more: Partial<DocumentSketchesDeps> = {}) => {
    const doc = { ops, L }, said: unknown[] = [], variables = () => [{ name: "L", expr: String(doc.L) }] as never;
    const sketches = documentSketches({
      brep: true, path: os.tmpdir(), runtimePath: "/runtime",
      state: () => ({ ops: doc.ops, variables: variables(), config: { configurations: [], activeConfiguration: null } as never, bakedThrough: 0, planes: [], parts: [] }),
      constraints: () => [{ kind: "pointLineDistance", point: { op: 2, at: "center" }, line: { op: 1 }, value: 10 }],
      read: async () => ({ bytes: new Uint8Array(), format: "step" }),
      kernel: { solveSketch, locateEdgeReferences: async (_path, _bytes, _format, list) => {
        const x = (list[0] as { size: Vec3 }).size[0];
        return [{ index: 1, edge: "edge-1", of: "m", curve: { edge: "edge-1", kind: "line", start: at(x, 0), end: at(x, 20) } }];
      } },
      store: (next, _constraints, seen) => { doc.ops = next; said.push(`stored after ${seen}`); },
      rebind: async (from, to) => { said.push(["ids", from === ops, to === doc.ops]); },
      postState: () => said.push("state"), post: (m) => said.push(m),
      ...more,
    });
    return { doc, said, sketches, variables };
  };
  const x = (list: EditOp[]) => (list[2] as { center: Vec3 }).center[0];

  it("moves the sketch with the edge before the model is shown, and the stored ids after it", async () => {
    const { doc, said, sketches } = open(60);
    doc.ops = [{ ...ops[0], center: [30, 10, 2.5], size: [60, 20, 5] } as EditOp, ...ops.slice(1)];
    sketches.changes = 3;
    await sketches.load(() => said.push("shown"), ops);
    await Promise.resolve();
    expect(x(doc.ops)).toBeCloseTo(50, 9);
    expect(said).toEqual(["stored after 3", "shown", ["ids", true, true]]);
  });

  it("gives a sweep the sketch of each value, and leaves the document alone", async () => {
    const { doc, said, sketches, variables } = open(40);
    expect(x((await replayedWith(sketches, variables(), { L: 90 })).ops)).toBeCloseTo(80, 9);
    expect([doc.ops, said]).toEqual([ops, []]);
  });

  it("says when the kernel has no edges to offer", async () => {
    const { said, sketches } = open(40, { brep: false });
    await sketches.settle();
    expect(said).toEqual(["state", { type: "status", text: expect.stringMatching(/^The model edges that sketches follow could not be looked up/) }]);
  });
});
